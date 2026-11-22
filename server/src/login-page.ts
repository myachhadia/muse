import { assertSupabaseConfigured } from "./supabase-auth.ts";

const privacyNote =
  "Muse stores only what your own bot sends it: your brands and styles, a short taste summary, items, saves, dismissals and reasons, closet, and purchase notes. They're tied to your account and nobody else can see them. Muse doesn't keep photos (only links to retailer images), never sees your password, and has no shared catalog. Your AI chats stay in your own agent.";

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
  if (!(await upstreamCookieMatches(request, state))) return expiredSignInLink();
  const nonce = crypto.randomUUID().replace(/-/g, "");
  const origin = new URL(env.SUPABASE_URL).origin;
  // form-action must not be set. Chrome applies it to the redirect that follows
  // a form submit, and that target is each OAuth client's registered redirect_uri,
  // which is not known in advance. A directive such as form-action 'self'
  // cancels POST /callback's 302 and leaves this page on screen.
  const headers = new Headers({
    "content-type": "text/html; charset=utf-8",
    "cache-control": "no-store",
    "referrer-policy": "no-referrer",
    "content-security-policy": [
      "default-src 'none'",
      `script-src 'nonce-${nonce}'`,
      "style-src 'unsafe-inline'",
      `connect-src ${origin}`,
      "base-uri 'none'",
      "frame-ancestors 'none'",
    ].join("; "),
  });
  return new Response(loginPage(nonce, state, env), { headers });
}

function loginPage(nonce: string, state: string, env: Env): string {
  const config = JSON.stringify({
    state,
    tokenUrl: new URL("/auth/v1/token?grant_type=password", env.SUPABASE_URL).toString(),
    signupUrl: new URL("/auth/v1/signup", env.SUPABASE_URL).toString(),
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
    #error:empty, #notice:empty { display: none; }
    button { margin: 0.75rem 0.5rem 0 0; }
    button.ghost { background: transparent; border: 0; padding: 0; color: inherit; text-decoration: underline; cursor: pointer; }
    .privacy { margin: 1rem 0 0; font-size: 0.85rem; line-height: 1.45; color: #5c564e; }
  </style>
</head>
<body>
  <main>
    <h1 id="title">Sign in</h1>
    <p>Your password is sent only to Supabase. Muse does not store it, place orders, or take payment.</p>
    <p>Finish signing in within 10 minutes.</p>
    <form id="signin" method="post" action="/login">
      <label>Email <input id="email" type="email" autocomplete="username" required /></label>
      <label>Password <input id="password" type="password" autocomplete="current-password" required /></label>
      <p>
        <button type="submit" id="submit">Continue</button>
        <button type="button" class="ghost" id="toggle" aria-pressed="false">Create account</button>
      </p>
      <p id="error" role="alert"></p>
      <p id="notice" role="status"></p>
    </form>
    <p class="privacy">${escapeHtml(privacyNote)}</p>
    <script type="application/json" id="muse-auth">${config}</script>
    <script nonce="${nonce}">
      const config = JSON.parse(document.getElementById("muse-auth").textContent);
      const form = document.getElementById("signin");
      const error = document.getElementById("error");
      const notice = document.getElementById("notice");
      const title = document.getElementById("title");
      const submitButton = document.getElementById("submit");
      const toggle = document.getElementById("toggle");
      const passwordInput = document.getElementById("password");
      let mode = "signin";
      let pending = false;
      let navigating = false;

      function setMode(next) {
        mode = next;
        const signup = mode === "signup";
        title.textContent = signup ? "Create account" : "Sign in";
        submitButton.textContent = signup ? "Create account" : "Continue";
        toggle.textContent = signup ? "Sign in" : "Create account";
        toggle.setAttribute("aria-pressed", signup ? "true" : "false");
        passwordInput.autocomplete = signup ? "new-password" : "current-password";
      }

      function supabaseMessage(payload) {
        if (!payload || typeof payload !== "object") return "Supabase refused that request.";
        const keys = ["error_description", "msg", "error"];
        for (let index = 0; index < keys.length; index += 1) {
          const value = payload[keys[index]];
          if (typeof value === "string" && value.trim()) return value.trim();
        }
        return "Supabase refused that request.";
      }

      function sessionFrom(payload) {
        const sources = [payload, payload && payload.session];
        for (let index = 0; index < sources.length; index += 1) {
          const source = sources[index];
          if (!source || typeof source !== "object") continue;
          if (typeof source.access_token === "string" && source.access_token && typeof source.refresh_token === "string" && source.refresh_token) {
            return { access_token: source.access_token, refresh_token: source.refresh_token };
          }
        }
        return null;
      }

      function hasUser(payload) {
        if (!payload || typeof payload !== "object") return false;
        if (typeof payload.id === "string" && payload.id) return true;
        const user = payload.user;
        return !!user && typeof user === "object" && typeof user.id === "string" && !!user.id;
      }

      function continueToCallback(session) {
        const callback = new URL("/callback", window.location.origin);
        callback.searchParams.set("state", config.state);
        const submit = document.createElement("form");
        submit.method = "post";
        submit.action = callback.toString();
        const fields = [["access_token", session.access_token], ["refresh_token", session.refresh_token]];
        for (let index = 0; index < fields.length; index += 1) {
          const input = document.createElement("input");
          input.type = "hidden";
          input.name = fields[index][0];
          input.value = fields[index][1];
          submit.append(input);
        }
        document.body.append(submit);
        submit.submit();
      }

      toggle.addEventListener("click", () => {
        setMode(mode === "signup" ? "signin" : "signup");
        error.textContent = "";
        notice.textContent = "";
      });

      form.addEventListener("submit", async (event) => {
        event.preventDefault();
        if (pending) return;
        pending = true;
        submitButton.disabled = true;
        error.textContent = "";
        notice.textContent = "";
        const signup = mode === "signup";
        try {
          const response = await fetch(signup ? config.signupUrl : config.tokenUrl, {
            method: "POST",
            headers: {
              "content-type": "application/json",
              apikey: config.anonKey
            },
            body: JSON.stringify({
              email: document.getElementById("email").value,
              password: passwordInput.value
            })
          });
          const payload = await response.json().catch(() => ({}));
          const session = sessionFrom(payload);
          if (response.ok && session) {
            submitButton.textContent = "Finishing sign-in\u2026";
            continueToCallback(session);
            navigating = true;
            return;
          }
          if (response.ok && signup && hasUser(payload)) {
            setMode("signin");
            notice.textContent = "Check your email to confirm, then sign in";
            return;
          }
          error.textContent = supabaseMessage(payload);
        } catch {
          error.textContent = "Could not reach Supabase.";
        } finally {
          if (!navigating) {
            pending = false;
            submitButton.disabled = false;
          }
        }
      });
    </script>
  </main>
</body>
</html>`;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"]/g, (char) => {
    const map: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };
    return map[char] ?? char;
  });
}

function methodNotAllowed(): Response {
  return new Response("Method not allowed", { status: 405, headers: { "cache-control": "no-store" } });
}

export const SIGN_IN_LINK_REJECTED = "This sign-in link expired or was opened in a different browser. Close this tab and start again from the Muse connect card.";
const UPSTREAM_COOKIE_PREFIX = "__Host-oauth-upstream-";

function expiredSignInLink(): Response {
  const page = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Sign in to Muse</title>
</head>
<body>
  <main>
    <p>${SIGN_IN_LINK_REJECTED}</p>
  </main>
</body>
</html>`;
  return new Response(page, {
    status: 400,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "referrer-policy": "no-referrer",
    },
  });
}

async function upstreamCookieMatches(request: Request, state: string): Promise<boolean> {
  const hash = await sha256Hex(state);
  const presented = readCookie(request, `${UPSTREAM_COOKIE_PREFIX}${hash.slice(0, 16)}`);
  return presented !== undefined && timingSafeEqual(presented, hash);
}

function readCookie(request: Request, name: string): string | undefined {
  const header = request.headers.get("cookie");
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const separator = part.indexOf("=");
    if (separator === -1) continue;
    if (part.slice(0, separator).trim() === name) return part.slice(separator + 1).trim();
  }
  return undefined;
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let index = 0; index < a.length; index += 1) difference |= a.charCodeAt(index) ^ b.charCodeAt(index);
  return difference === 0;
}
