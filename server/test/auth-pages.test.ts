import assert from "node:assert/strict";
import { describe, it } from "node:test";
import vm from "node:vm";
import { OAuthAuthorizationServer } from "@cloudflare/workers-oauth-provider";
import { handleAuthorize, handleCallback } from "../src/auth-pages.ts";
import { runWithPlatformToken } from "../src/platform.ts";
import { handleLogin, SIGN_IN_LINK_REJECTED } from "../src/login-page.ts";

const SUPABASE_URL = "https://example.supabase.co";
const ANON_KEY = "test-anon-key-value";
const ORIGIN = "https://muse-mcp.mya-chhadia.workers.dev";
const CONFIRM = "Check your email to confirm, then sign in";

const env = {
  SUPABASE_URL,
  SUPABASE_ANON_KEY: ANON_KEY,
} as Parameters<typeof handleLogin>[1];

describe("login page", () => {
  it("keeps the nonce, supabase connect source, and password off the worker", async () => {
    const state = `oauth-</script><img src=x onerror=alert(1)>&"'`;
    const response = await loginResponse(state);
    const html = await response.text();
    const csp = response.headers.get("content-security-policy") ?? "";
    const nonce = csp.match(/'nonce-([0-9a-f]+)'/)?.[1];
    assert.ok(nonce);
    assert.match(csp, /default-src 'none'/);
    assert.match(csp, /style-src 'unsafe-inline'/);
    assert.equal(csp.includes("form-action"), false);
    assert.match(csp, new RegExp(`script-src 'nonce-${nonce}'`));
    assert.match(csp, /base-uri 'none'/);
    assert.match(csp, /frame-ancestors 'none'/);
    assert.equal(csp.split("connect-src ")[1]?.split(";")[0], new URL(SUPABASE_URL).origin);
    assert.match(html, new RegExp(`<script nonce="${nonce}">`));
    assert.equal(html.match(/<script/g)?.length, 2);
    assert.equal(html.includes("<img"), false);
    assert.equal(html.includes("innerHTML"), false);
    assert.equal(html.includes("Supabase refused that sign-in."), false);
    assert.match(html, /<button type="button" class="ghost" id="toggle" aria-pressed="false">Create account<\/button>/);
    assert.match(html, /<form id="signin" method="post" action="\/login">/);
    assert.equal(/<input\b[^>]*\bid="email"[^>]*>/.exec(html)?.[0].includes("name="), false);
    assert.equal(/<input\b[^>]*\bid="password"[^>]*>/.exec(html)?.[0].includes("name="), false);
    const privacyNote = "Muse stores only what your own bot sends it: your brands and styles, a short taste summary, items, saves, dismissals and reasons, closet, and purchase notes. They're tied to your account and nobody else can see them. Muse doesn't keep photos (only links to retailer images), never sees your password, and has no shared catalog. Your AI chats stay in your own agent.";
    assert.equal(html.includes(`<p class="privacy">${privacyNote}</p>`), true);
    assert.equal(html.indexOf(privacyNote) > html.indexOf("</form>"), true);

    const config = readConfig(html);
    assert.equal(config.state, state);
    assert.equal(config.tokenUrl, `${SUPABASE_URL}/auth/v1/token?grant_type=password`);
    assert.equal(config.signupUrl, `${SUPABASE_URL}/auth/v1/signup`);
    assert.equal(config.anonKey, ANON_KEY);

    const posted = await handleLogin(new Request(`${ORIGIN}/login?state=${encodeURIComponent(state)}`, {
      method: "POST",
      body: "password=super-secret-password",
    }), env);
    const text = await posted.text();
    assert.equal(posted.status, 400);
    assert.match(text, /does not accept passwords/);
    assert.equal(text.includes("super-secret-password"), false);
  });

  it("still requires oauth state and a configured supabase project", async () => {
    const missing = await handleLogin(new Request(`${ORIGIN}/login`), env);
    assert.equal(missing.status, 400);
    assert.match(await missing.text(), /Missing sign-in state/);
    const unconfigured = await handleLogin(new Request(`${ORIGIN}/login?state=abc`), {
      ...env,
      SUPABASE_URL: "",
    });
    assert.equal(unconfigured.status, 500);
  });

  it("signs in through supabase and posts only the session to the callback", async () => {
    const state = "state-sign-in";
    const html = await loginHtml(state);
    const session = tokens();
    const page = runPage(html, [{ status: 200, body: session }]);
    page.email.value = "person@example.com";
    page.password.value = "correct-horse";
    await page.submit();
    assert.equal(page.prevented, true);
    assert.equal(page.calls.length, 1);
    assert.equal(page.calls[0].url, `${SUPABASE_URL}/auth/v1/token?grant_type=password`);
    assert.equal(page.calls[0].init.headers.apikey, ANON_KEY);
    assert.equal(page.calls[0].init.headers["content-type"], "application/json");
    assert.deepEqual(JSON.parse(String(page.calls[0].init.body)), {
      email: "person@example.com",
      password: "correct-horse",
    });
    assert.equal(String(page.calls[0].init.body).includes("state"), false);
    assertCallback(page, state, session);
    assert.equal(page.error.textContent, "");
    await page.submit();
    assert.equal(page.calls.length, 1);
    assert.equal(page.submitted.length, 1);
    assert.equal(page.submitButton.disabled, true);
  });

  it("shows supabase error_description, msg, or error as text", async () => {
    const html = await loginHtml("state-errors");
    const cases = [
      { body: { error: "invalid_grant", error_description: "Invalid login credentials", msg: "ignored" }, expected: "Invalid login credentials" },
      { body: { error: "invalid_grant", error_description: "Email not confirmed" }, expected: "Email not confirmed" },
      { body: { error: { code: "weak_password" }, msg: "Password should be at least 6 characters" }, expected: "Password should be at least 6 characters" },
      { body: { error: "Email not confirmed" }, expected: "Email not confirmed" },
      { body: { error: "   ", message: "not this field" }, expected: "Supabase refused that request." },
      { body: { error_description: "  <img src=x onerror=alert(1)>  " }, expected: "<img src=x onerror=alert(1)>" },
    ];
    for (const item of cases) {
      const page = runPage(html, [{ status: 400, body: item.body }]);
      page.email.value = "person@example.com";
      page.password.value = "wrong-password";
      await page.submit();
      assert.equal(page.error.textContent, item.expected);
      assert.equal(page.notice.textContent, "");
      assert.equal(page.submitted.length, 0);
      assert.equal(page.calls[0].url.includes(ORIGIN), false);
    }
  });

  it("continues to the callback when signup returns a session", async () => {
    const state = "state-signup-session";
    const html = await loginHtml(state);
    const session = {
      access_token: tokens().access_token,
      refresh_token: tokens().refresh_token,
      user: { id: "user-1" },
    };
    const page = runPage(html, [{ status: 200, body: session }]);
    page.email.value = "new@example.com";
    page.password.value = "a-good-password";
    page.toggle();
    assert.equal(page.title.textContent, "Create account");
    assert.equal(page.submitButton.textContent, "Create account");
    assert.equal(page.toggleButton.textContent, "Sign in");
    assert.equal(page.toggleButton.attributes["aria-pressed"], "true");
    assert.equal(page.password.autocomplete, "new-password");
    await page.submit();
    assert.equal(page.calls.length, 1);
    assert.equal(page.calls[0].url, `${SUPABASE_URL}/auth/v1/signup`);
    assert.equal(page.calls[0].init.headers.apikey, ANON_KEY);
    assert.equal(page.calls[0].init.headers["content-type"], "application/json");
    assert.deepEqual(JSON.parse(String(page.calls[0].init.body)), {
      email: "new@example.com",
      password: "a-good-password",
    });
    assertCallback(page, state, session);
    assert.equal(page.notice.textContent, "");
  });

  it("stays on the page when signup returns a user and no session", async () => {
    const state = "state-signup-confirm";
    const html = await loginHtml(state);
    const responses = [
      { status: 200, body: { id: "user-2", email: "new@example.com", confirmation_sent_at: "2026-11-20T00:00:00Z" } },
      { status: 200, body: { user: { id: "user-3" }, session: null } },
    ];
    for (const response of responses) {
      const page = runPage(html, [response, { status: 200, body: tokens() }]);
      page.email.value = "new@example.com";
      page.password.value = "a-good-password";
      page.toggle();
      await page.submit();
      assert.equal(page.notice.textContent, CONFIRM);
      assert.equal(page.error.textContent, "");
      assert.equal(page.submitted.length, 0);
      assert.equal(page.title.textContent, "Sign in");
      assert.equal(page.calls.length, 1);
      assert.equal(page.calls[0].url, `${SUPABASE_URL}/auth/v1/signup`);
      await page.submit();
      assert.equal(page.calls[1].url, `${SUPABASE_URL}/auth/v1/token?grant_type=password`);
      assertCallback(page, state, tokens());
    }
  });

  it("does not treat a signup error payload as a confirmation", async () => {
    const html = await loginHtml("state-signup-error");
    const page = runPage(html, [{
      status: 422,
      body: { id: "not-a-user", error: "weak_password", msg: "Password should be at least 6 characters" },
    }]);
    page.toggle();
    page.email.value = "new@example.com";
    page.password.value = "short";
    await page.submit();
    assert.equal(page.error.textContent, "Password should be at least 6 characters");
    assert.equal(page.notice.textContent, "");
    assert.equal(page.submitted.length, 0);
    assert.equal(page.title.textContent, "Create account");
  });

  it("follows a session nested under session and can toggle back to sign-in", async () => {
    const state = "state-nested";
    const html = await loginHtml(state);
    const session = tokens();
    const page = runPage(html, [{ status: 200, body: { user: { id: "user-4" }, session } }]);
    page.toggle();
    page.toggle();
    assert.equal(page.title.textContent, "Sign in");
    page.toggle();
    page.email.value = "new@example.com";
    page.password.value = "a-good-password";
    await page.submit();
    assert.equal(page.calls[0].url, `${SUPABASE_URL}/auth/v1/signup`);
    assertCallback(page, state, session);
  });

  it("refuses the form when the upstream cookie is missing or does not match the state", async () => {
    const state = "state-missing-cookie";
    const missing = await loginResponse(state, null);
    assert.equal(missing.status, 400);
    const missingHtml = await missing.text();
    assert.equal(missingHtml.includes("<form"), false);
    assert.match(missingHtml, new RegExp(escapeRegExp(SIGN_IN_LINK_REJECTED)));
    assert.equal(missing.headers.get("set-cookie"), null);

    const hash = await sha256Hex(state);
    const wrong = await loginResponse(state, `__Host-oauth-upstream-${hash.slice(0, 16)}=not-the-binding`);
    assert.equal(wrong.status, 400);
    assert.equal((await wrong.text()).includes("<form"), false);
    assert.equal(wrong.headers.get("set-cookie"), null);
  });

  it("renders the form when the upstream cookie matches the state", async () => {
    const response = await loginResponse("state-bound");
    assert.equal(response.status, 200);
    const html = await response.text();
    assert.match(html, /<form id="signin" method="post" action="\/login">/);
    assert.match(html, /Finish signing in within 10 minutes\./);
    assert.match(html, /Your password is sent only to Supabase\. Muse does not store it, place orders, or take payment\./);
    assert.equal(response.headers.get("set-cookie"), null);
  });
});

describe("oauth sign-in handoff", () => {
  it("lets Allow set the upstream cookie on a document instead of a redirect", async () => {
    const { approved, html, state } = await allowSignIn();
    assert.equal(approved.status, 200);
    assert.equal(approved.headers.get("location"), null);
    assert.match(html, /http-equiv="refresh"/);
    assert.match(html, /location\.replace\(/);
    assert.match(html, /Continue to sign in/);
    const hash = await sha256Hex(state);
    const upstream = approved.headers.getSetCookie().find((line) => line.startsWith(`__Host-oauth-upstream-${hash.slice(0, 16)}=${hash}`));
    assert.ok(upstream);
    assert.match(upstream, /Path=\//);
    assert.match(upstream, /Secure/);
    assert.match(upstream, /HttpOnly/);
    assert.match(upstream, /SameSite=Lax/);
    assert.match(upstream, /Max-Age=600/);
  });

  it("rejects a callback with no upstream cookie", async () => {
    const { env: oauthEnv, oauth, state } = await allowSignIn();
    const response = await handleCallback(callbackRequest(state), oauthEnv, oauth);
    assert.equal(response.status, 400);
    assert.equal(await response.text(), "This sign-in was already used or expired. If Grok Bot shows Muse as connected, you're done; otherwise close this tab and start again from the Muse connect card.");
    assert.equal(response.headers.get("location"), null);
  });

  it("redirects a verified callback to the stored client redirect_uri", async () => {
    const { env: oauthEnv, oauth, state, cookie } = await allowSignIn();
    const accessToken = await signAccessToken();
    const response = await runWithPlatformToken(() => handleCallback(
      callbackRequest(state, cookie, { access_token: accessToken, refresh_token: "r".repeat(16) }),
      { ...oauthEnv, SUPABASE_JWT_SECRET: JWT_SECRET },
      oauth,
    ));
    assert.equal(response.status, 302);
    const location = response.headers.get("location");
    assert.ok(location);
    const redirected = new URL(location);
    assert.equal(`${redirected.origin}${redirected.pathname}`, REDIRECT_URI);
    assert.equal(redirected.searchParams.get("state"), "client-state");
    assert.ok(redirected.searchParams.get("code"));
  });

  it("clears the upstream cookie when a bound callback presents a fake token", async () => {
    const { env: oauthEnv, oauth, state, cookie } = await allowSignIn();
    const response = await handleCallback(callbackRequest(state, cookie), oauthEnv, oauth);
    assert.equal(response.status, 400);
    assert.equal(await response.text(), "That sign-in could not be verified.");
    const hash = await sha256Hex(state);
    const cleared = response.headers.getSetCookie().find((line) => line.startsWith(`__Host-oauth-upstream-${hash.slice(0, 16)}=`));
    assert.ok(cleared);
    assert.match(cleared, /Max-Age=0/);
  });

  it("rejects a replay after the upstream transaction was consumed", async () => {
    const { env: oauthEnv, oauth, state, cookie } = await allowSignIn();
    const first = await handleCallback(callbackRequest(state, cookie), oauthEnv, oauth);
    assert.equal(first.status, 400);
    const replay = await handleCallback(callbackRequest(state, cookie), oauthEnv, oauth);
    assert.equal(replay.status, 400);
    const text = await replay.text();
    assert.match(text, /expired or was already used/);
    assert.match(text, /10 minutes/);
    assert.equal(text === SIGN_IN_LINK_REJECTED, false);
  });

  it("tells a mismatched upstream cookie apart from an expired sign-in", async () => {
    const { env: oauthEnv, oauth, state } = await allowSignIn();
    const hash = await sha256Hex(state);
    const response = await handleCallback(
      callbackRequest(state, `__Host-oauth-upstream-${hash.slice(0, 16)}=${"ab".repeat(32)}`),
      oauthEnv,
      oauth,
    );
    assert.equal(response.status, 400);
    const text = await response.text();
    assert.match(text, /different browser session/);
    assert.equal(text.includes("10 minutes"), false);
  });
});

function tokens(): { access_token: string; refresh_token: string } {
  return { access_token: "a".repeat(24), refresh_token: "r".repeat(16) };
}

async function loginHtml(state: string): Promise<string> {
  const response = await loginResponse(state);
  assert.equal(response.status, 200);
  return response.text();
}

function loginResponse(state: string, cookie?: string | null): Promise<Response> {
  const url = new URL(`${ORIGIN}/login`);
  url.searchParams.set("state", state);
  return bindingCookie(state, cookie).then((value) => {
    const headers = new Headers();
    if (value) headers.set("cookie", value);
    return handleLogin(new Request(url, { headers }), env);
  });
}

function bindingCookie(state: string, cookie?: string | null): Promise<string | null> {
  if (cookie === null) return Promise.resolve(null);
  if (cookie) return Promise.resolve(cookie);
  return sha256Hex(state).then((hash) => `__Host-oauth-upstream-${hash.slice(0, 16)}=${hash}`);
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const REDIRECT_URI = "http://127.0.0.1:9876/callback";

interface MemoryKv {
  get(key: string, options?: { type?: string }): Promise<unknown>;
  put(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
  list(options?: { prefix?: string }): Promise<{ keys: Array<{ name: string }>; list_complete: boolean }>;
}

function memoryKv(): MemoryKv {
  const store = new Map<string, string>();
  return {
    async get(key, options) {
      const value = store.get(key);
      if (value === undefined) return null;
      if (options?.type === "json") return JSON.parse(value) as unknown;
      return value;
    },
    async put(key, value) {
      store.set(key, value);
    },
    async delete(key) {
      store.delete(key);
    },
    async list(options) {
      const keys = [...store.keys()]
        .filter((name) => !options?.prefix || name.startsWith(options.prefix))
        .map((name) => ({ name }));
      return { keys, list_complete: true };
    },
  };
}

async function allowSignIn() {
  const kv = memoryKv();
  const oauthEnv = { ...env, OAUTH_KV: kv };
  const oauth = new OAuthAuthorizationServer({
    issuer: ORIGIN,
    resources: [`${ORIGIN}/mcp`],
    scopesSupported: ["muse:read", "muse:write", "offline_access"],
    allowPrivateUseRedirectUris: true,
  }).getOAuthApi(oauthEnv);
  const client = await oauth.createClient({
    clientName: "muse-test",
    redirectUris: [REDIRECT_URI],
    tokenEndpointAuthMethod: "none",
    grantTypes: ["authorization_code", "refresh_token"],
    responseTypes: ["code"],
  });
  const authorize = new URL("/authorize", ORIGIN);
  authorize.searchParams.set("response_type", "code");
  authorize.searchParams.set("client_id", client.clientId);
  authorize.searchParams.set("redirect_uri", REDIRECT_URI);
  authorize.searchParams.set("code_challenge", "a".repeat(43));
  authorize.searchParams.set("code_challenge_method", "S256");
  authorize.searchParams.set("resource", `${ORIGIN}/mcp`);
  authorize.searchParams.set("state", "client-state");
  authorize.searchParams.set("scope", "muse:read muse:write");
  const consent = await handleAuthorize(new Request(authorize), oauthEnv, oauth);
  assert.equal(consent.status, 200);
  const handle = /name="handle" value="([^"]+)"/.exec(await consent.text())?.[1];
  assert.ok(handle);
  const approved = await handleAuthorize(new Request(`${ORIGIN}/authorize`, {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      cookie: cookieHeader(consent),
    },
    body: new URLSearchParams({ handle, decision: "approve", scope: "muse:write" }),
  }), oauthEnv, oauth);
  const html = await approved.text();
  const href = /<a href="([^"]+)">Continue to sign in<\/a>/.exec(html)?.[1]?.replaceAll("&amp;", "&");
  assert.ok(href);
  const state = new URL(href).searchParams.get("state");
  assert.ok(state);
  return { env: oauthEnv, oauth, approved, html, state, cookie: cookieHeader(approved) };
}

function cookieHeader(response: Response): string {
  return response.headers.getSetCookie()
    .map((line) => line.split(";")[0]?.trim() ?? "")
    .filter((pair) => pair.slice(pair.indexOf("=") + 1).length > 0)
    .join("; ");
}

function callbackRequest(
  state: string,
  cookie?: string,
  session: { access_token: string; refresh_token: string } = {
    access_token: "a".repeat(24),
    refresh_token: "r".repeat(16),
  },
): Request {
  const url = new URL("/callback", ORIGIN);
  url.searchParams.set("state", state);
  const headers = new Headers({ "content-type": "application/x-www-form-urlencoded" });
  if (cookie) headers.set("cookie", cookie);
  return new Request(url, {
    method: "POST",
    headers,
    body: new URLSearchParams(session),
  });
}

const JWT_SECRET = "test-only-hs256-secret-not-a-real-key";
const USER_ID = "11111111-1111-4111-8111-111111111111";

async function signAccessToken(): Promise<string> {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const payload = Buffer.from(JSON.stringify({
    role: "authenticated",
    sub: USER_ID,
    iss: `${SUPABASE_URL}/auth/v1`,
    aud: "authenticated",
    exp: Math.floor(Date.now() / 1000) + 3600,
  })).toString("base64url");
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(JWT_SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${header}.${payload}`));
  return `${header}.${payload}.${Buffer.from(signature).toString("base64url")}`;
}

function readConfig(html: string): { state: string; tokenUrl: string; signupUrl: string; anonKey: string } {
  const json = html.match(/<script type="application\/json" id="muse-auth">([\s\S]*?)<\/script>/)?.[1];
  assert.ok(json);
  return JSON.parse(json) as { state: string; tokenUrl: string; signupUrl: string; anonKey: string };
}

interface Call {
  url: string;
  init: { method: string; headers: Record<string, string>; body: unknown };
}

function runPage(html: string, responses: Array<{ status: number; body: unknown }>) {
  const elements = new Map<string, FakeElement>();
  for (const id of ["muse-auth", "signin", "email", "password", "error", "notice", "title", "submit", "toggle"]) {
    elements.set(id, fakeElement());
  }
  const configJson = html.match(/<script type="application\/json" id="muse-auth">([\s\S]*?)<\/script>/)?.[1];
  assert.ok(configJson);
  elements.get("muse-auth")!.textContent = configJson;
  const calls: Call[] = [];
  const submitted: FakeElement[] = [];
  let prevented = false;
  const document = {
    getElementById(id: string) {
      return elements.get(id) ?? null;
    },
    createElement() {
      return fakeElement(submitted);
    },
    body: { append() {} },
  };
  Object.defineProperty(document, "innerHTML", { set() { throw new Error("innerHTML is not allowed"); } });
  const script = html.match(/<script nonce="[0-9a-f]+">([\s\S]*?)<\/script>/)?.[1];
  assert.ok(script);
  const queue = [...responses];
  vm.runInNewContext(script, {
    document,
    window: { location: { origin: ORIGIN } },
    fetch(url: string, init: Call["init"]) {
      calls.push({ url: String(url), init });
      const next = queue.shift();
      if (!next) throw new Error("unexpected fetch");
      return Promise.resolve(new Response(JSON.stringify(next.body), {
        status: next.status,
        headers: { "content-type": "application/json" },
      }));
    },
    URL,
    URLSearchParams,
    JSON,
  });
  const form = elements.get("signin")!;
  return {
    calls,
    submitted,
    get prevented() { return prevented; },
    email: elements.get("email")!,
    password: elements.get("password")!,
    error: elements.get("error")!,
    notice: elements.get("notice")!,
    title: elements.get("title")!,
    submitButton: elements.get("submit")!,
    toggleButton: elements.get("toggle")!,
    toggle() {
      elements.get("toggle")!.listeners.click?.[0]();
    },
    async submit() {
      prevented = false;
      await form.listeners.submit?.[0]({ preventDefault() { prevented = true; } });
    },
  };
}

interface FakeElement {
  textContent: string;
  value: string;
  autocomplete: string;
  disabled: boolean;
  type: string;
  name: string;
  method: string;
  action: string;
  children: FakeElement[];
  attributes: Record<string, string>;
  listeners: Record<string, Array<(event: { preventDefault(): void }) => unknown>>;
  setAttribute(name: string, value: string): void;
  append(child: FakeElement): void;
  submit(): void;
}

function fakeElement(submitted?: FakeElement[]): FakeElement {
  const element: FakeElement = {
    textContent: "",
    value: "",
    autocomplete: "",
    disabled: false,
    type: "",
    name: "",
    method: "",
    action: "",
    children: [],
    attributes: {},
    listeners: {},
    setAttribute(name, value) { this.attributes[name] = value; },
    append(child) { this.children.push(child); },
    submit() { submitted?.push(this); },
  };
  const realAdd = (type: string, fn: (event: { preventDefault(): void }) => unknown) => {
    element.listeners[type] = element.listeners[type] ?? [];
    element.listeners[type].push(fn);
  };
  Object.defineProperty(element, "addEventListener", { value: realAdd });
  Object.defineProperty(element, "innerHTML", { set() { throw new Error("innerHTML is not allowed"); } });
  return element;
}

function assertCallback(
  page: { submitted: FakeElement[]; submitButton: FakeElement },
  state: string,
  session: { access_token: string; refresh_token: string },
): void {
  assert.equal(page.submitted.length, 1);
  const form = page.submitted[0];
  const action = new URL(form.action);
  assert.equal(form.method, "post");
  assert.equal(action.origin, ORIGIN);
  assert.equal(action.pathname, "/callback");
  assert.equal(action.searchParams.get("state"), state);
  assert.deepEqual(form.children.map((child) => [child.name, child.value]), [
    ["access_token", session.access_token],
    ["refresh_token", session.refresh_token],
  ]);
  assert.equal(page.submitButton.disabled, true);
  assert.equal(page.submitButton.textContent, "Finishing sign-in\u2026");
}
