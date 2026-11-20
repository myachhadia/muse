import {
  AuthorizationError,
  type ConsentDescription,
  type OAuthHelpers,
} from "@cloudflare/workers-oauth-provider";
import { html } from "hono/html";
import { z } from "zod";
import { assertSupabaseConfigured, verifySupabaseAccessToken, type AuthProps } from "./supabase-auth.ts";

const callbackSchema = z.object({
  access_token: z.string().min(20),
  refresh_token: z.string().min(10),
});

export async function handleAuthorize(request: Request, _env: Env, oauth: OAuthHelpers): Promise<Response> {
  if (request.method === "GET") {
    const authRequest = await oauth.parseAuthRequest(request);
    const details = await oauth.describeConsent(authRequest);
    const consent = await oauth.beginConsent(authRequest);
    consent.headers.set("content-type", "text/html; charset=utf-8");
    consent.headers.set("cache-control", "no-store");
    consent.headers.set("referrer-policy", "no-referrer");
    const body = await consentPage(details, consent.handle);
    return new Response(body, { headers: consent.headers });
  }
  if (request.method !== "POST") return methodNotAllowed();
  const form = await request.formData();
  const handle = String(form.get("handle") ?? "");
  if (form.get("decision") !== "approve") {
    const denied = await oauth.denyConsent(request, handle);
    return new Response(null, { status: 302, headers: denied.headers });
  }
  const scope = new Set(
    form.getAll("scope").map(String).filter((value) => value === "muse:read" || value === "muse:write"),
  );
  scope.add("muse:read");
  const approved = await oauth.approveConsent(request, handle, { scope: [...scope] });
  const upstream = await oauth.beginUpstream(approved.request, { headers: approved.headers, data: {} });
  const login = new URL("/login", request.url);
  login.searchParams.set("state", upstream.state);
  upstream.headers.set("location", login.toString());
  upstream.headers.set("cache-control", "no-store");
  return new Response(null, { status: 302, headers: upstream.headers });
}

export async function handleLogin(request: Request, env: Env): Promise<Response> {
  if (request.method === "POST") {
    await request.body?.cancel();
    return new Response("This server does not accept passwords. Sign in from the page so the password goes only to Supabase.", {
      status: 400,
      headers: { "cache-control": "no-store" },
    });
  }
  if (request.method !== "GET") return methodNotAllowed();
  const state = new URL(request.url).searchParams.get("state");
  if (!state) return new Response("Missing sign-in state.", { status: 400, headers: { "cache-control": "no-store" } });
  try {
    assertSupabaseConfigured(env);
  } catch {
    return new Response("Muse auth is not configured.", { status: 500, headers: { "cache-control": "no-store" } });
  }
  const nonce = crypto.randomUUID().replace(/-/g, "");
  const origin = new URL(env.SUPABASE_URL).origin;
  const headers = new Headers({
    "content-type": "text/html; charset=utf-8",
    "cache-control": "no-store",
    "referrer-policy": "no-referrer",
    "content-security-policy": [
      "default-src 'none'",
      `script-src 'nonce-${nonce}'`,
      "style-src 'unsafe-inline'",
      `connect-src ${origin}`,
      "form-action 'self'",
      "base-uri 'none'",
      "frame-ancestors 'none'",
    ].join("; "),
  });
  return new Response(loginPage(nonce, state, env), { headers });
}

export async function handleCallback(request: Request, env: Env, oauth: OAuthHelpers): Promise<Response> {
  if (request.method !== "POST") return methodNotAllowed();
  assertSupabaseConfigured(env);
  const resumed = await oauth.finishUpstream(request);
  const form = await request.formData();
  const parsed = callbackSchema.safeParse({
    access_token: form.get("access_token"),
    refresh_token: form.get("refresh_token"),
  });
  if (!parsed.success) {
    return new Response("That sign-in could not be verified.", { status: 400, headers: { "cache-control": "no-store" } });
  }
  let verified: { userId: string; expiresAt: number };
  try {
    verified = await verifySupabaseAccessToken(parsed.data.access_token, {
      supabaseUrl: env.SUPABASE_URL,
      jwtSecret: env.SUPABASE_JWT_SECRET,
    });
  } catch (error) {
    if (error instanceof AuthorizationError) throw error;
    console.error(JSON.stringify({ message: "supabase token rejected", error: error instanceof Error ? error.message : "error" }));
    return new Response("That sign-in could not be verified.", { status: 400, headers: { "cache-control": "no-store" } });
  }
  const props: AuthProps = {
    userId: verified.userId,
    supabaseAccessToken: parsed.data.access_token,
    supabaseRefreshToken: parsed.data.refresh_token,
    supabaseAccessTokenExpiresAt: verified.expiresAt,
  };
  const granted = resumed.request.scope.filter((scope) => scope === "muse:read" || scope === "muse:write");
  const { redirectTo } = await oauth.completeAuthorization({
    request: resumed.request,
    userId: verified.userId,
    metadata: {},
    scope: granted.length > 0 ? granted : ["muse:read"],
    props,
  });
  resumed.headers.set("location", redirectTo);
  resumed.headers.set("cache-control", "no-store");
  return new Response(null, { status: 302, headers: resumed.headers });
}

async function consentPage(details: ConsentDescription, handle: string): Promise<string> {
  const requested = new Set(details.scope);
  const page = html`<!doctype html>
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>Allow Muse</title>
        <style>
          body { font: 16px/1.45 system-ui, sans-serif; background: #f6f4ef; color: #1c1915; margin: 0; }
          main { max-width: 34rem; margin: 8vh auto; padding: 1.5rem; }
          label { display: block; margin: 0.4rem 0; }
          button { margin-right: 0.5rem; }
        </style>
      </head>
      <body>
        <main>
          <h1>Allow ${details.clientName} to use your Muse account?</h1>
          ${details.clientDomain ? html`<p>Verified client domain: ${details.clientDomain}</p>` : html`<p>The app name was supplied by the client and is not verified.</p>`}
          <p>Access will be sent to <strong>${details.redirectHost}</strong>.</p>
          ${details.redirectIsLoopback ? html`<p>This sends access to an app on your computer. Any local program could be listening.</p>` : ""}
          <p>Muse can read and update your taste, brands, styles, saved items, dismissals, closet, and purchase notes. A purchase note does not place an order or take payment.</p>
          <form method="post">
            <input type="hidden" name="handle" value="${handle}" />
            <input type="hidden" name="scope" value="muse:read" />
            <label><input type="checkbox" checked disabled /> muse:read, required to open your Muse data</label>
            <label><input type="checkbox" name="scope" value="muse:write" ${requested.size === 0 || requested.has("muse:write") ? html`checked` : ""} /> muse:write, so the app can save changes for you</label>
            <p>
              <button type="submit" name="decision" value="approve">Allow</button>
              <button type="submit" name="decision" value="deny">Deny</button>
            </p>
          </form>
        </main>
      </body>
    </html>`;
  return String(await page);
}

function loginPage(nonce: string, state: string, env: Env): string {
  const config = JSON.stringify({
    state,
    tokenUrl: new URL("/auth/v1/token?grant_type=password", env.SUPABASE_URL).toString(),
    anonKey: env.SUPABASE_ANON_KEY,
  }).replace(/[<>&\u2028\u2029]/g, (char) => {
    const map: Record<string, string> = { "<": "\\u003c", ">": "\\u003e", "&": "\\u0026", "\u2028": "\\u2028", "\u2029": "\\u2029" };
    return map[char] ?? char;
  });
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Sign in to Muse</title>
  <style>
    body { font: 16px/1.45 system-ui, sans-serif; background: #f6f4ef; color: #1c1915; margin: 0; }
    main { max-width: 28rem; margin: 8vh auto; padding: 1.5rem; }
    label { display: block; margin: 0.75rem 0; }
    input { width: 100%; box-sizing: border-box; }
  </style>
</head>
<body>
  <main>
    <h1>Sign in</h1>
    <p>Your password is sent only to Supabase. Muse does not store it, place orders, or take payment.</p>
    <form id="signin" method="post" action="/login">
      <label>Email <input id="email" type="email" autocomplete="username" required /></label>
      <label>Password <input id="password" type="password" autocomplete="current-password" required /></label>
      <button type="submit">Continue</button>
      <p id="error" role="alert"></p>
    </form>
    <script type="application/json" id="muse-auth">${config}</script>
    <script nonce="${nonce}">
      const config = JSON.parse(document.getElementById("muse-auth").textContent);
      const form = document.getElementById("signin");
      form.addEventListener("submit", async (event) => {
        event.preventDefault();
        const error = document.getElementById("error");
        error.textContent = "";
        const response = await fetch(config.tokenUrl, {
          method: "POST",
          headers: { "content-type": "application/x-www-form-urlencoded", apikey: config.anonKey },
          body: new URLSearchParams({
            grant_type: "password",
            email: document.getElementById("email").value,
            password: document.getElementById("password").value
          })
        });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok || !payload.access_token || !payload.refresh_token) {
          error.textContent = "Supabase refused that sign-in.";
          return;
        }
        const callback = new URL("/callback", window.location.origin);
        callback.searchParams.set("state", config.state);
        const submit = document.createElement("form");
        submit.method = "post";
        submit.action = callback.toString();
        for (const [name, value] of [["access_token", payload.access_token], ["refresh_token", payload.refresh_token]]) {
          const input = document.createElement("input");
          input.type = "hidden";
          input.name = name;
          input.value = value;
          submit.append(input);
        }
        document.body.append(submit);
        submit.submit();
      });
    </script>
  </main>
</body>
</html>`;
}

function methodNotAllowed(): Response {
  return new Response("Method not allowed", { status: 405, headers: { "cache-control": "no-store" } });
}
