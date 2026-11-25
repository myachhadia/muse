import {
  AuthorizationError,
  CimdFetchError,
  type ConsentDescription,
  type OAuthHelpers,
} from "@cloudflare/workers-oauth-provider";
import { html } from "hono/html";
import { z } from "zod";
import { newestGrantId, storedAgent } from "./agent-identity.ts";
import { agentTypeFromClient } from "./agent-signals.ts";
import { recordAgentSignalQuietly } from "./agent-signal-store.ts";
import { recordToolEventQuietly } from "./telemetry.ts";
import { rememberPlatformToken } from "./platform.ts";
import { assertSupabaseConfigured, verifySupabaseAccessToken, type AuthProps } from "./supabase-auth.ts";

const callbackSchema = z.object({
  access_token: z.string().min(20),
  refresh_token: z.string().min(10),
});

export async function handleAuthorize(request: Request, _env: Env, oauth: OAuthHelpers): Promise<Response> {
  if (request.method === "GET") {
    try {
      const authRequest = await oauth.parseAuthRequest(request);
      const details = await oauth.describeConsent(authRequest);
      const consent = await oauth.beginConsent(authRequest);
      consent.headers.set("content-type", "text/html; charset=utf-8");
      consent.headers.set("cache-control", "no-store");
      consent.headers.set("referrer-policy", "no-referrer");
      const body = await consentPage(details, consent.handle);
      return new Response(body, { headers: consent.headers });
    } catch (error) {
      if (error instanceof CimdFetchError) return cimdClientError();
      throw error;
    }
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
  // Some in-app webviews drop Set-Cookie on a 302. A document sets the cookie, then navigates.
  return continueToLogin(login.toString(), upstream.headers);
}

export { handleLogin } from "./login-page.ts";

export async function handleCallback(request: Request, env: Env, oauth: OAuthHelpers): Promise<Response> {
  if (request.method !== "POST") return methodNotAllowed();
  assertSupabaseConfigured(env);
  let resumed: Awaited<ReturnType<OAuthHelpers["finishUpstream"]>>;
  try {
    resumed = await oauth.finishUpstream(request);
  } catch (error) {
    if (error instanceof AuthorizationError) return upstreamFailure(error);
    throw error;
  }
  const form = await request.formData();
  const parsed = callbackSchema.safeParse({
    access_token: form.get("access_token"),
    refresh_token: form.get("refresh_token"),
  });
  if (!parsed.success) return unverified(resumed.headers);
  let verified: { userId: string; expiresAt: number };
  try {
    verified = await verifySupabaseAccessToken(parsed.data.access_token, {
      supabaseUrl: env.SUPABASE_URL,
      jwtSecret: env.SUPABASE_JWT_SECRET,
    });
  } catch (error) {
    if (error instanceof AuthorizationError) throw error;
    console.error(JSON.stringify({ message: "supabase token rejected", error: error instanceof Error ? error.message : "error" }));
    return unverified(resumed.headers);
  }
  const props: AuthProps = {
    userId: verified.userId,
    supabaseAccessToken: parsed.data.access_token,
    supabaseRefreshToken: parsed.data.refresh_token,
    supabaseAccessTokenExpiresAt: verified.expiresAt,
  };
  const granted = resumed.request.scope.filter((scope) => scope === "muse:read" || scope === "muse:write");
  rememberPlatformToken(parsed.data.access_token);
  const { redirectTo } = await oauth.completeAuthorization({
    request: resumed.request,
    userId: verified.userId,
    metadata: {},
    scope: granted.length > 0 ? granted : ["muse:read"],
    props,
  });
  await noteGrantCreated(env, oauth, {
    userId: verified.userId,
    accessToken: parsed.data.access_token,
    clientId: resumed.request.clientId,
  });
  resumed.headers.set("location", redirectTo);
  resumed.headers.set("cache-control", "no-store");
  return new Response(null, { status: 302, headers: resumed.headers });
}

async function noteGrantCreated(
  env: Env,
  oauth: OAuthHelpers,
  input: { userId: string; accessToken: string; clientId: string },
): Promise<void> {
  try {
    const client = await oauth.lookupClient(input.clientId);
    const stamp = storedAgent({ clientId: input.clientId, name: client?.clientName });
    if (!stamp) return;
    const grantId = await newestGrantId(
      (userId, options) => oauth.listUserGrants(userId, options),
      input.userId,
      input.clientId,
    );
    if (!grantId) return;
    await recordAgentSignalQuietly(env, input.accessToken, {
      grantId,
      clientId: stamp.clientId,
      agentName: stamp.name,
      agentType: agentTypeFromClient(stamp.clientId, client?.clientName),
      kind: "grant_created",
      detail: {},
    });
    await recordToolEventQuietly(env, input.accessToken, {
      grantId,
      tool: "oauth_granted",
      outcome: "ok",
      durationMs: 0,
      kind: "setup",
      once: true,
    });
  } catch {
    console.error(JSON.stringify({ message: "agent signal failed" }));
  }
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

function continueToLogin(loginUrl: string, headers: Headers): Response {
  const nonce = crypto.randomUUID().replace(/-/g, "");
  headers.set("content-type", "text/html; charset=utf-8");
  headers.set("cache-control", "no-store");
  headers.set("referrer-policy", "no-referrer");
  headers.set("content-security-policy", [
    "default-src 'none'",
    `script-src 'nonce-${nonce}'`,
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join("; "));
  const href = escapeHtml(loginUrl);
  const body = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta http-equiv="refresh" content="0;url=${href}" />
  <title>Continue to Muse</title>
</head>
<body>
  <p><a href="${href}">Continue to sign in</a></p>
  <script nonce="${nonce}">location.replace(${scriptString(loginUrl)})</script>
</body>
</html>`;
  return new Response(body, { status: 200, headers });
}

function upstreamFailure(error: AuthorizationError): Response {
  return new Response(upstreamFailureMessage(error.description), {
    status: 400,
    headers: { "cache-control": "no-store" },
  });
}

function upstreamFailureMessage(description: string): string {
  if (description === "This authorization expired or was already used; start again") {
    return "This sign-in expired or was already used. Sign-in links last 10 minutes. Close this tab and start again from the Muse connect card.";
  }
  if (description === "This authorization belongs to a different browser session; start again") {
    return "This sign-in belongs to a different browser session. Close this tab and start again from the Muse connect card.";
  }
  if (description === "This authorization was not started in this browser; start again") {
    return "This sign-in was already used or expired. If Grok Bot shows Muse as connected, you're done; otherwise close this tab and start again from the Muse connect card.";
  }
  return description;
}

function unverified(cleared: Headers): Response {
  const headers = new Headers(cleared);
  headers.set("cache-control", "no-store");
  return new Response("That sign-in could not be verified.", { status: 400, headers });
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => {
    const map: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
    return map[char] ?? char;
  });
}

function scriptString(value: string): string {
  return JSON.stringify(value).replace(/[<>&\u2028\u2029]/g, (char) => {
    const map: Record<string, string> = { "<": "\\u003c", ">": "\\u003e", "&": "\\u0026", "\u2028": "\\u2028", "\u2029": "\\u2029" };
    return map[char] ?? char;
  });
}

function cimdClientError(): Response {
  return Response.json(
    { error: "invalid_client", error_description: "Client not found" },
    { status: 400, headers: { "cache-control": "no-store" } },
  );
}

function methodNotAllowed(): Response {
  return new Response("Method not allowed", { status: 405, headers: { "cache-control": "no-store" } });
}
