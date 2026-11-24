import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import { describe, it } from "node:test";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import worker from "../src/index.ts";
import { PLATFORM_BUSY_MESSAGE } from "../src/platform.ts";

const ORIGIN = "https://muse-mcp.example";
const RESOURCE = `${ORIGIN}/mcp`;
const SUPABASE_URL = "https://als-outage.test";
const REDIRECT_URI = "http://127.0.0.1:9876/callback";
const USER = "11111111-1111-4111-8111-111111111111";
const keys = await signingKeys();

describe("oauth sign-in without enterWith", () => {
  it("returns JSON tokens for authorization_code and refresh_token when enterWith throws", async () => {
    const accessToken = await signAccessToken("2m");
    const refreshedAccess = await signAccessToken("1h");
    const env = workerEnv();
    const restoreFetch = installFetch(keys.jwk, {
      allowed: true,
      refreshedAccess,
    });
    try {
      const session = await authorizeGrant(env, accessToken);
      const restoreEnterWith = stubEnterWith();
      try {
        const issued = await worker.fetch(tokenRequest({
          grant_type: "authorization_code",
          code: session.code,
          redirect_uri: REDIRECT_URI,
          client_id: session.clientId,
          code_verifier: session.verifier,
          resource: RESOURCE,
        }), env, context());
        const issuedText = await issued.text();
        assert.equal(issued.status, 200, issuedText);
        const issuedBody = JSON.parse(issuedText) as { access_token?: string; refresh_token?: string; error?: string };
        assert.equal(issued.headers.get("content-type")?.includes("application/json"), true);
        assert.equal(typeof issuedBody.access_token, "string");
        assert.equal(typeof issuedBody.refresh_token, "string");

        const refreshed = await worker.fetch(tokenRequest({
          grant_type: "refresh_token",
          refresh_token: issuedBody.refresh_token ?? "",
          client_id: session.clientId,
          resource: RESOURCE,
        }), env, context());
        const refreshedText = await refreshed.text();
        assert.equal(refreshed.status, 200, refreshedText);
        const refreshedBody = JSON.parse(refreshedText) as { access_token?: string; refresh_token?: string; error?: string };
        assert.equal(typeof refreshedBody.access_token, "string");
        assert.equal(typeof refreshedBody.refresh_token, "string");
      } finally {
        restoreEnterWith();
      }
    } finally {
      restoreFetch();
    }
  });

  it("returns 503 when the platform cap is reached inside the request", async () => {
    const accessToken = await signAccessToken("1h");
    const env = workerEnv();
    const restoreFetch = installFetch(keys.jwk, { allowed: false, refreshedAccess: accessToken });
    const restoreEnterWith = stubEnterWith();
    try {
      const registered = await registerClient(env);
      const consented = await consent(env, registered.clientId);
      const callback = await worker.fetch(callbackRequest(consented, accessToken), env, context());
      const body = await callback.text();
      assert.equal(callback.status, 503, body);
      assert.equal(body, PLATFORM_BUSY_MESSAGE);
    } finally {
      restoreEnterWith();
      restoreFetch();
    }
  });
});

function stubEnterWith(): () => void {
  const proto = AsyncLocalStorage.prototype as { enterWith?: (store: unknown) => void };
  const original = proto.enterWith;
  proto.enterWith = function enterWith() {
    throw new Error("asyncLocalStorage.enterWith() is not implemented");
  };
  return () => {
    proto.enterWith = original;
  };
}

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

function installFetch(
  jwk: Record<string, unknown>,
  options: { allowed: boolean; refreshedAccess: string },
): () => void {
  const original = globalThis.fetch;
  globalThis.fetch = function (this: unknown, input: RequestInfo | URL, init?: RequestInit) {
    if (this !== globalThis) {
      throw new TypeError("Illegal invocation: function called with incorrect this reference");
    }
    const url = input instanceof Request ? input.url : String(input instanceof URL ? input : input);
    if (url.startsWith(`${SUPABASE_URL}/auth/v1/.well-known/jwks.json`)) {
      return Promise.resolve(json({ keys: [jwk] }));
    }
    if (url.startsWith(`${SUPABASE_URL}/auth/v1/token`)) {
      assert.equal(init?.method, "POST");
      return Promise.resolve(json({ access_token: options.refreshedAccess, refresh_token: "next-refresh-token" }));
    }
    if (url.startsWith(`${SUPABASE_URL}/rest/v1/rpc/consume_platform_quota`)) {
      return Promise.resolve(json({ allowed: options.allowed }));
    }
    throw new Error(`unexpected fetch ${url}`);
  } as typeof fetch;
  return () => {
    globalThis.fetch = original;
  };
}

async function authorizeGrant(env: Env, accessToken: string): Promise<{ clientId: string; code: string; verifier: string }> {
  const registered = await registerClient(env);
  const consented = await consent(env, registered.clientId);
  const callback = await worker.fetch(callbackRequest(consented, accessToken), env, context());
  assert.equal(callback.status, 302, await callback.clone().text());
  const code = new URL(callback.headers.get("location") ?? "").searchParams.get("code");
  assert.equal(typeof code, "string");
  return { clientId: registered.clientId, code: code ?? "", verifier: consented.verifier };
}

async function registerClient(env: Env): Promise<{ clientId: string }> {
  const response = await worker.fetch(new Request(`${ORIGIN}/oauth/register`, {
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
  const body = await response.json() as { client_id?: string };
  assert.equal(response.status, 201, JSON.stringify(body));
  assert.equal(typeof body.client_id, "string");
  return { clientId: body.client_id ?? "" };
}

async function consent(env: Env, clientId: string): Promise<{ verifier: string; upstream: string; cookie: string }> {
  const verifier = "a".repeat(48);
  const challenge = Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))).toString("base64url");
  const authorize = new URL("/authorize", ORIGIN);
  authorize.searchParams.set("response_type", "code");
  authorize.searchParams.set("client_id", clientId);
  authorize.searchParams.set("redirect_uri", REDIRECT_URI);
  authorize.searchParams.set("code_challenge", challenge);
  authorize.searchParams.set("code_challenge_method", "S256");
  authorize.searchParams.set("resource", RESOURCE);
  authorize.searchParams.set("state", "client-state");
  authorize.searchParams.set("scope", "muse:read muse:write");
  const page = await worker.fetch(new Request(authorize), env, context());
  assert.equal(page.status, 200, await page.clone().text());
  const handle = /name="handle" value="([^"]+)"/.exec(await page.text())?.[1];
  assert.equal(typeof handle, "string");
  const approved = await worker.fetch(new Request(`${ORIGIN}/authorize`, {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      cookie: cookieHeader(page),
    },
    body: new URLSearchParams({ handle: handle ?? "", decision: "approve", scope: "muse:write" }),
  }), env, context());
  assert.equal(approved.status, 200, await approved.clone().text());
  const loginHref = /<a href="([^"]+)">Continue to sign in<\/a>/.exec(await approved.text())?.[1]?.replaceAll("&amp;", "&");
  assert.equal(typeof loginHref, "string");
  const upstream = new URL(loginHref ?? ORIGIN, ORIGIN).searchParams.get("state");
  assert.equal(typeof upstream, "string");
  return { verifier, upstream: upstream ?? "", cookie: cookieHeader(approved) };
}

function callbackRequest(consented: { upstream: string; cookie: string }, accessToken: string): Request {
  return new Request(`${ORIGIN}/callback?state=${encodeURIComponent(consented.upstream)}`, {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      cookie: consented.cookie,
    },
    body: new URLSearchParams({ access_token: accessToken, refresh_token: "r".repeat(16) }),
  });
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
  jwk.kid = "als-outage";
  jwk.alg = "ES256";
  jwk.use = "sig";
  return { privateKey, jwk };
}

function signAccessToken(expiresIn: string): Promise<string> {
  return new SignJWT({ role: "authenticated" })
    .setProtectedHeader({ alg: "ES256", kid: "als-outage" })
    .setSubject(USER)
    .setIssuer(`${SUPABASE_URL}/auth/v1`)
    .setAudience("authenticated")
    .setExpirationTime(expiresIn)
    .sign(keys.privateKey);
}

function context(): ExecutionContext {
  return { waitUntil() {}, passThroughOnException() {} } as ExecutionContext;
}

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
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
      const keys = [...store.keys()]
        .filter((name) => !options?.prefix || name.startsWith(options.prefix))
        .map((name) => ({ name }));
      return { keys, list_complete: true };
    },
  };
  return kv as unknown as KVNamespace;
}

function assertKvThis(kv: object, self: unknown): void {
  if (self !== kv) throw new TypeError("Illegal invocation: function called with incorrect this reference");
}
