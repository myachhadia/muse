import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { OAuthAuthorizationServer } from "@cloudflare/workers-oauth-provider";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import worker from "../src/index.ts";

const ORIGIN = "https://muse-mcp.example";
const RESOURCE = `${ORIGIN}/mcp`;
const SUPABASE_URL = "https://oauth-binding.test";
const REDIRECT_URI = "http://127.0.0.1:9876/callback";
const USER = "11111111-1111-4111-8111-111111111111";

describe("oauth token fetch binding", () => {
  it("runs authorize, callback, and /oauth/token with a fetch that rejects the wrong this", async () => {
    const { publicKey, privateKey } = await generateKeyPair("ES256");
    const jwk = await exportJWK(publicKey);
    jwk.kid = "oauth-binding";
    jwk.alg = "ES256";
    jwk.use = "sig";
    const accessToken = await new SignJWT({ role: "authenticated" })
      .setProtectedHeader({ alg: "ES256", kid: "oauth-binding" })
      .setSubject(USER)
      .setIssuer(`${SUPABASE_URL}/auth/v1`)
      .setAudience("authenticated")
      .setExpirationTime("2m")
      .sign(privateKey);
    const refreshedAccess = await new SignJWT({ role: "authenticated" })
      .setProtectedHeader({ alg: "ES256", kid: "oauth-binding" })
      .setSubject(USER)
      .setIssuer(`${SUPABASE_URL}/auth/v1`)
      .setAudience("authenticated")
      .setExpirationTime("1h")
      .sign(privateKey);

    const kv = memoryKv();
    const env = {
      ISSUER: ORIGIN,
      MCP_SERVER_URL: RESOURCE,
      SUPABASE_URL,
      SUPABASE_ANON_KEY: "anon-public-key",
      DAILY_CAPS_ENABLED: "true",
      OAUTH_KV: kv,
    } as Env;
    const seen: string[] = [];
    const original = globalThis.fetch;
    globalThis.fetch = function (this: unknown, input: RequestInfo | URL, init?: RequestInit) {
      if (this !== globalThis) {
        throw new TypeError("Illegal invocation: function called with incorrect this reference");
      }
      const url = input instanceof Request ? input.url : String(input instanceof URL ? input : input);
      seen.push(url);
      if (url.startsWith(`${SUPABASE_URL}/auth/v1/.well-known/jwks.json`)) {
        return Promise.resolve(json({ keys: [jwk] }));
      }
      if (url.startsWith(`${SUPABASE_URL}/auth/v1/token`)) {
        assert.equal(init?.method, "POST");
        return Promise.resolve(json({ access_token: refreshedAccess, refresh_token: "next-refresh-token" }));
      }
      if (url.startsWith(`${SUPABASE_URL}/rest/v1/rpc/consume_platform_quota`)) {
        return Promise.resolve(json({ allowed: true }));
      }
      throw new Error(`unexpected fetch ${url}`);
    } as typeof fetch;

    try {
      const client = await new OAuthAuthorizationServer({
        issuer: ORIGIN,
        resources: [RESOURCE],
        scopesSupported: ["muse:read", "muse:write", "offline_access"],
        allowPrivateUseRedirectUris: true,
      }).getOAuthApi(env).createClient({
        clientName: "muse-test",
        redirectUris: [REDIRECT_URI],
        tokenEndpointAuthMethod: "none",
        grantTypes: ["authorization_code", "refresh_token"],
        responseTypes: ["code"],
      });
      const verifier = "a".repeat(48);
      const challenge = Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))).toString("base64url");
      const authorize = new URL("/authorize", ORIGIN);
      authorize.searchParams.set("response_type", "code");
      authorize.searchParams.set("client_id", client.clientId);
      authorize.searchParams.set("redirect_uri", REDIRECT_URI);
      authorize.searchParams.set("code_challenge", challenge);
      authorize.searchParams.set("code_challenge_method", "S256");
      authorize.searchParams.set("resource", RESOURCE);
      authorize.searchParams.set("state", "client-state");
      authorize.searchParams.set("scope", "muse:read muse:write");

      const consent = await worker.fetch(new Request(authorize), env, context());
      assert.equal(consent.status, 200, await textOf(consent));
      const handle = /name="handle" value="([^"]+)"/.exec(await consent.text())?.[1];
      assert.ok(handle);
      const approved = await worker.fetch(new Request(`${ORIGIN}/authorize`, {
        method: "POST",
        headers: {
          "content-type": "application/x-www-form-urlencoded",
          cookie: cookieHeader(consent),
        },
        body: new URLSearchParams({ handle, decision: "approve", scope: "muse:write" }),
      }), env, context());
      assert.equal(approved.status, 200, await textOf(approved));
      const loginHref = /<a href="([^"]+)">Continue to sign in<\/a>/.exec(await approved.text())?.[1]?.replaceAll("&amp;", "&");
      assert.ok(loginHref);
      const upstream = new URL(loginHref, ORIGIN).searchParams.get("state");
      assert.ok(upstream);

      const callback = await worker.fetch(new Request(`${ORIGIN}/callback?state=${encodeURIComponent(upstream)}`, {
        method: "POST",
        headers: {
          "content-type": "application/x-www-form-urlencoded",
          cookie: cookieHeader(approved),
        },
        body: new URLSearchParams({ access_token: accessToken, refresh_token: "r".repeat(16) }),
      }), env, context());
      assert.equal(callback.status, 302, await textOf(callback));
      const code = new URL(callback.headers.get("location") ?? "").searchParams.get("code");
      assert.ok(code);
      assert.ok(seen.some((url) => url.includes("/.well-known/jwks.json")));

      const issued = await worker.fetch(new Request(`${ORIGIN}/oauth/token`, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          grant_type: "authorization_code",
          code,
          redirect_uri: REDIRECT_URI,
          client_id: client.clientId,
          code_verifier: verifier,
          resource: RESOURCE,
        }),
      }), env, context());
      const issuedBody = await issued.json() as { access_token?: string; refresh_token?: string; error?: string };
      assert.equal(issued.status, 200, JSON.stringify(issuedBody));
      assert.ok(issuedBody.access_token);
      assert.ok(issuedBody.refresh_token);
      assert.ok(seen.some((url) => url.includes("consume_platform_quota")));

      const refreshed = await worker.fetch(new Request(`${ORIGIN}/oauth/token`, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          grant_type: "refresh_token",
          refresh_token: issuedBody.refresh_token,
          client_id: client.clientId,
          resource: RESOURCE,
        }),
      }), env, context());
      const refreshedBody = await refreshed.json() as { access_token?: string; error?: string };
      assert.equal(refreshed.status, 200, JSON.stringify(refreshedBody));
      assert.ok(refreshedBody.access_token);
      assert.ok(seen.some((url) => url.includes("/auth/v1/token")));
    } finally {
      globalThis.fetch = original;
    }
  });

  it("returns 400 JSON when a CIMD client metadata fetch fails", async () => {
    const globalCloudflare = globalThis as { Cloudflare?: { compatibilityFlags?: { global_fetch_strictly_public?: boolean } } };
    const previous = globalCloudflare.Cloudflare;
    globalCloudflare.Cloudflare = { compatibilityFlags: { global_fetch_strictly_public: true } };
    const original = globalThis.fetch;
    globalThis.fetch = (async () => {
      throw new Error("metadata down");
    }) as typeof fetch;
    try {
      const authorize = new URL("/authorize", ORIGIN);
      authorize.searchParams.set("response_type", "code");
      authorize.searchParams.set("client_id", "https://client.example/oauth/client.json");
      authorize.searchParams.set("redirect_uri", REDIRECT_URI);
      authorize.searchParams.set("code_challenge", "a".repeat(43));
      authorize.searchParams.set("code_challenge_method", "S256");
      authorize.searchParams.set("resource", RESOURCE);
      authorize.searchParams.set("state", "cimd-state");
      const response = await worker.fetch(new Request(authorize), {
        ISSUER: ORIGIN,
        MCP_SERVER_URL: RESOURCE,
        OAUTH_KV: memoryKv(),
      } as Env, context());
      const body = await response.json() as { error?: string; error_description?: string };
      assert.equal(response.status, 400, JSON.stringify(body));
      assert.match(response.headers.get("content-type") ?? "", /application\/json/);
      assert.equal(body.error, "invalid_client");
      assert.equal(body.error_description, "Client not found");
    } finally {
      globalThis.fetch = original;
      globalCloudflare.Cloudflare = previous;
    }
  });
});

function context(): ExecutionContext {
  return { waitUntil() {}, passThroughOnException() {} } as ExecutionContext;
}

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
}

async function textOf(response: Response): Promise<string> {
  return response.clone().text();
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
