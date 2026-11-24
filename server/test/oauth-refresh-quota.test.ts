import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import worker from "../src/index.ts";
import { PLATFORM_BUSY_MESSAGE } from "../src/platform.ts";

const ORIGIN = "https://muse-mcp.example";
const RESOURCE = `${ORIGIN}/mcp`;
const SUPABASE_URL = "https://refresh-quota.test";
const REDIRECT_URI = "http://127.0.0.1:9876/callback";
const USER = "11111111-1111-4111-8111-111111111111";
const keys = await signingKeys();

describe("refresh grant quota", () => {
  it("refreshes an expired Supabase access token before the quota call", async () => {
    const expiredAccess = await signAccessToken("2m");
    const freshAccess = await signAccessToken("1h");
    const quotaBearers: string[] = [];
    let expired = false;
    const env = workerEnv();
    const restoreFetch = installFetch({
      onRefresh: () => json({ access_token: freshAccess, refresh_token: "next-refresh-token" }),
      onQuota: (bearer) => {
        quotaBearers.push(bearer);
        if (expired && bearer === expiredAccess) return new Response("jwt expired", { status: 401 });
        return json({ allowed: true });
      },
    });
    try {
      const issued = await issueGrant(env, expiredAccess);
      expired = true;
      const refreshed = await worker.fetch(tokenRequest({
        grant_type: "refresh_token",
        refresh_token: issued.refreshToken,
        client_id: issued.clientId,
        resource: RESOURCE,
      }), env, context());
      const text = await refreshed.text();
      assert.equal(refreshed.status, 200, text);
      const body = JSON.parse(text) as { access_token?: string; refresh_token?: string };
      assert.equal(typeof body.access_token, "string");
      assert.equal(typeof body.refresh_token, "string");
      assert.ok(quotaBearers.includes(freshAccess), quotaBearers.join(","));
    } finally {
      restoreFetch();
    }
  });

  it("returns invalid_grant when the Supabase refresh fails", async () => {
    const accessToken = await signAccessToken("2m");
    const env = workerEnv();
    const restoreFetch = installFetch({
      onRefresh: () => new Response(JSON.stringify({ error: "invalid_grant" }), { status: 401 }),
      onQuota: () => json({ allowed: true }),
    });
    try {
      const issued = await issueGrant(env, accessToken);
      const refreshed = await worker.fetch(tokenRequest({
        grant_type: "refresh_token",
        refresh_token: issued.refreshToken,
        client_id: issued.clientId,
        resource: RESOURCE,
      }), env, context());
      const text = await refreshed.text();
      assert.equal(refreshed.status, 400, text);
      const body = JSON.parse(text) as { error?: string };
      assert.equal(body.error, "invalid_grant");
    } finally {
      restoreFetch();
    }
  });

  it("returns 503 when the platform cap is reached on refresh", async () => {
    const accessToken = await signAccessToken("1h");
    const env = workerEnv();
    let refreshing = false;
    const restoreFetch = installFetch({
      onRefresh: () => json({ access_token: accessToken, refresh_token: "next-refresh-token" }),
      onQuota: () => refreshing ? json({ allowed: false }) : json({ allowed: true }),
    });
    try {
      const issued = await issueGrant(env, accessToken);
      refreshing = true;
      const refreshed = await worker.fetch(tokenRequest({
        grant_type: "refresh_token",
        refresh_token: issued.refreshToken,
        client_id: issued.clientId,
        resource: RESOURCE,
      }), env, context());
      const text = await refreshed.text();
      assert.equal(refreshed.status, 503, text);
      assert.equal(text, PLATFORM_BUSY_MESSAGE);
    } finally {
      restoreFetch();
    }
  });

  it("returns 503 when the quota RPC returns 500", async () => {
    const accessToken = await signAccessToken("1h");
    const env = workerEnv();
    let refreshing = false;
    const restoreFetch = installFetch({
      onRefresh: () => json({ access_token: accessToken, refresh_token: "next-refresh-token" }),
      onQuota: () => refreshing ? new Response("upstream down", { status: 500 }) : json({ allowed: true }),
    });
    try {
      const issued = await issueGrant(env, accessToken);
      refreshing = true;
      const refreshed = await worker.fetch(tokenRequest({
        grant_type: "refresh_token",
        refresh_token: issued.refreshToken,
        client_id: issued.clientId,
        resource: RESOURCE,
      }), env, context());
      const text = await refreshed.text();
      assert.equal(refreshed.status, 503, text);
      assert.equal(text, PLATFORM_BUSY_MESSAGE);
    } finally {
      restoreFetch();
    }
  });
});

function workerEnv(): Env {
  return {
    ISSUER: ORIGIN,
    MCP_SERVER_URL: RESOURCE,
    SUPABASE_URL,
    SUPABASE_ANON_KEY: "anon-public-key",
    DAILY_CAPS_ENABLED: "true",
    OAUTH_KV: memoryKv(),
  } as Env;
}

function installFetch(handlers: {
  onRefresh: () => Response;
  onQuota: (bearer: string) => Response;
}): () => void {
  const original = globalThis.fetch;
  globalThis.fetch = function (this: unknown, input: RequestInfo | URL, init?: RequestInit) {
    if (this !== globalThis) {
      throw new TypeError("Illegal invocation: function called with incorrect this reference");
    }
    const url = input instanceof Request ? input.url : String(input instanceof URL ? input : input);
    if (url.startsWith(`${SUPABASE_URL}/auth/v1/.well-known/jwks.json`)) return Promise.resolve(json({ keys: [keys.jwk] }));
    if (url.startsWith(`${SUPABASE_URL}/auth/v1/token`)) {
      assert.equal(init?.method, "POST");
      return Promise.resolve(handlers.onRefresh());
    }
    if (url.startsWith(`${SUPABASE_URL}/rest/v1/rpc/consume_platform_quota`)) {
      const bearer = new Headers(init?.headers).get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
      return Promise.resolve(handlers.onQuota(bearer));
    }
    throw new Error(`unexpected fetch ${url}`);
  } as typeof fetch;
  return () => {
    globalThis.fetch = original;
  };
}

async function issueGrant(env: Env, accessToken: string): Promise<{ clientId: string; refreshToken: string }> {
  const registered = await worker.fetch(new Request(`${ORIGIN}/oauth/register`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      client_name: "muse-test",
      redirect_uris: [REDIRECT_URI],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    }),
  }), env, context());
  const client = await registered.json() as { client_id?: string };
  assert.equal(registered.status, 201, JSON.stringify(client));
  const verifier = "b".repeat(48);
  const challenge = Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))).toString("base64url");
  const authorize = new URL("/authorize", ORIGIN);
  authorize.searchParams.set("response_type", "code");
  authorize.searchParams.set("client_id", client.client_id ?? "");
  authorize.searchParams.set("redirect_uri", REDIRECT_URI);
  authorize.searchParams.set("code_challenge", challenge);
  authorize.searchParams.set("code_challenge_method", "S256");
  authorize.searchParams.set("resource", RESOURCE);
  authorize.searchParams.set("state", "client-state");
  authorize.searchParams.set("scope", "muse:read muse:write");
  const page = await worker.fetch(new Request(authorize), env, context());
  assert.equal(page.status, 200, await page.clone().text());
  const handle = /name="handle" value="([^"]+)"/.exec(await page.text())?.[1] ?? "";
  const approved = await worker.fetch(new Request(`${ORIGIN}/authorize`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", cookie: cookieHeader(page) },
    body: new URLSearchParams({ handle, decision: "approve", scope: "muse:write" }),
  }), env, context());
  assert.equal(approved.status, 200, await approved.clone().text());
  const loginHref = /<a href="([^"]+)">Continue to sign in<\/a>/.exec(await approved.text())?.[1]?.replaceAll("&amp;", "&") ?? "";
  const upstream = new URL(loginHref, ORIGIN).searchParams.get("state") ?? "";
  const callback = await worker.fetch(new Request(`${ORIGIN}/callback?state=${encodeURIComponent(upstream)}`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", cookie: cookieHeader(approved) },
    body: new URLSearchParams({ access_token: accessToken, refresh_token: "r".repeat(16) }),
  }), env, context());
  assert.equal(callback.status, 302, await callback.clone().text());
  const code = new URL(callback.headers.get("location") ?? "").searchParams.get("code") ?? "";
  const issued = await worker.fetch(tokenRequest({
    grant_type: "authorization_code",
    code,
    redirect_uri: REDIRECT_URI,
    client_id: client.client_id ?? "",
    code_verifier: verifier,
    resource: RESOURCE,
  }), env, context());
  const text = await issued.text();
  assert.equal(issued.status, 200, text);
  const body = JSON.parse(text) as { refresh_token?: string };
  assert.equal(typeof body.refresh_token, "string");
  return { clientId: client.client_id ?? "", refreshToken: body.refresh_token ?? "" };
}

function tokenRequest(fields: Record<string, string>): Request {
  return new Request(`${ORIGIN}/oauth/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(fields),
  });
}

async function signingKeys(): Promise<{ privateKey: CryptoKey; jwk: Record<string, unknown> }> {
  const { publicKey, privateKey } = await generateKeyPair("ES256");
  const jwk = await exportJWK(publicKey);
  jwk.kid = "refresh-quota";
  jwk.alg = "ES256";
  jwk.use = "sig";
  return { privateKey, jwk };
}

function signAccessToken(expiresIn: string): Promise<string> {
  return new SignJWT({ role: "authenticated" })
    .setProtectedHeader({ alg: "ES256", kid: "refresh-quota" })
    .setSubject(USER)
    .setIssuer(`${SUPABASE_URL}/auth/v1`)
    .setAudience("authenticated")
    .setExpirationTime(expiresIn)
    .sign(keys.privateKey);
}

function context(): ExecutionContext {
  return { waitUntil() {}, passThroughOnException() {} } as ExecutionContext;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

function cookieHeader(response: Response): string {
  return response.headers.getSetCookie()
    .map((line) => line.split(";")[0]?.trim() ?? "")
    .filter((pair) => pair.slice(pair.indexOf("=") + 1).length > 0)
    .join("; ");
}

function memoryKv(): KVNamespace {
  const store = new Map<string, string>();
  const kv = {
    async get(key: string, options?: { type?: string }) {
      assertKvThis(kv, this);
      const value = store.get(key);
      if (value === undefined) return null;
      if (options?.type === "json") return JSON.parse(value) as unknown;
      return value;
    },
    async getWithMetadata(key: string) {
      assertKvThis(kv, this);
      const value = store.get(key);
      return { value: value === undefined ? null : JSON.parse(value) as unknown, metadata: null };
    },
    async put(key: string, value: string) {
      assertKvThis(kv, this);
      store.set(key, value);
    },
    async delete(key: string) {
      assertKvThis(kv, this);
      store.delete(key);
    },
    async list(options?: { prefix?: string }) {
      assertKvThis(kv, this);
      const keys = [...store.keys()].filter((name) => !options?.prefix || name.startsWith(options.prefix)).map((name) => ({ name }));
      return { keys, list_complete: true };
    },
  };
  return kv as unknown as KVNamespace;
}

function assertKvThis(kv: object, self: unknown): void {
  if (self !== kv) throw new TypeError("Illegal invocation: function called with incorrect this reference");
}
