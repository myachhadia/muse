import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { describe, it } from "node:test";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { createSupabaseDb, formatAmount } from "../src/supabase-db.ts";
import { AuthTokenError, isAllowedSupabaseUrl, refreshSupabaseSession, verifySupabaseAccessToken } from "../src/supabase-auth.ts";

const USER = "11111111-1111-4111-8111-111111111111";
const SECRET = "test-only-hs256-secret-not-a-real-key";

describe("supabase url and price formatting", () => {
  it("allows https and loopback http only", () => {
    assert.equal(isAllowedSupabaseUrl("https://example.supabase.co"), true);
    assert.equal(isAllowedSupabaseUrl("http://127.0.0.1:5499"), true);
    assert.equal(isAllowedSupabaseUrl("http://shop.example"), false);
    assert.equal(isAllowedSupabaseUrl("https://user:pass@example.supabase.co"), false);
  });

  it("formats numeric prices without inventing a fraction from a float", () => {
    assert.equal(formatAmount("48.00"), "48.00");
    assert.equal(formatAmount("48.5"), "48.50");
    assert.throws(() => formatAmount("48.501"));
  });
});

describe("supabase access tokens", () => {
  it("accepts an authenticated HS256 token and rejects other roles", async () => {
    const token = await signHs256({ role: "authenticated", sub: USER });
    const verified = await verifySupabaseAccessToken(token, {
      supabaseUrl: "https://example.supabase.co",
      jwtSecret: SECRET,
    });
    assert.equal(verified.userId, USER);
    await assert.rejects(
      async () => verifySupabaseAccessToken(await signHs256({ role: "service_role", sub: USER }), {
        supabaseUrl: "https://example.supabase.co",
        jwtSecret: SECRET,
      }),
      AuthTokenError,
    );
    await assert.rejects(
      () => verifySupabaseAccessToken(token, { supabaseUrl: "https://example.supabase.co", jwtSecret: "wrong-secret-value" }),
      (error: unknown) => !(error instanceof AuthTokenError) || error.message !== "rejected_role",
    );
  });

  it("verifies an ES256 token from a local JWKS and refreshes only when it is close to expiry", async () => {
    const { publicKey, privateKey } = await generateKeyPair("ES256");
    const jwk = await exportJWK(publicKey);
    jwk.kid = "test";
    jwk.alg = "ES256";
    jwk.use = "sig";
    const server = createServer((request, response) => {
      if (request.url === "/auth/v1/.well-known/jwks.json") {
        response.writeHead(200, { "content-type": "application/json" });
        response.end(JSON.stringify({ keys: [jwk] }));
        return;
      }
      response.writeHead(404);
      response.end();
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("no port");
    const supabaseUrl = `http://127.0.0.1:${address.port}`;
    try {
      const token = await new SignJWT({ role: "authenticated" })
        .setProtectedHeader({ alg: "ES256", kid: "test" })
        .setSubject(USER)
        .setIssuer(`${supabaseUrl}/auth/v1`)
        .setAudience("authenticated")
        .setExpirationTime("1h")
        .sign(privateKey);
      const verified = await verifySupabaseAccessToken(token, { supabaseUrl });
      assert.equal(verified.userId, USER);
      let called = false;
      const props = {
        userId: USER,
        supabaseAccessToken: token,
        supabaseRefreshToken: "refresh-token",
        supabaseAccessTokenExpiresAt: verified.expiresAt,
      };
      const same = await refreshSupabaseSession({
        supabaseUrl,
        anonKey: "local-anon",
        props,
        fetchImpl: async () => {
          called = true;
          return new Response("no", { status: 500 });
        },
      });
      assert.equal(same, props);
      assert.equal(called, false);
    } finally {
      server.close();
    }
  });

  it("refreshes with a json body instead of form encoding", async () => {
    const current = await signHs256({ role: "authenticated", sub: USER });
    const next = await signHs256({ role: "authenticated", sub: USER });
    const now = Math.floor(Date.now() / 1000);
    let seen: { url: string; contentType: string | null; body: string } | undefined;
    const refreshed = await refreshSupabaseSession({
      supabaseUrl: "https://example.supabase.co",
      anonKey: "local-anon",
      jwtSecret: SECRET,
      now,
      props: {
        userId: USER,
        supabaseAccessToken: current,
        supabaseRefreshToken: "refresh-token-value",
        supabaseAccessTokenExpiresAt: now,
      },
      fetchImpl: async (input, init) => {
        const headers = new Headers(init?.headers);
        seen = {
          url: String(input),
          contentType: headers.get("content-type"),
          body: typeof init?.body === "string" ? init.body : String(init?.body ?? ""),
        };
        return new Response(JSON.stringify({
          access_token: next,
          refresh_token: "next-refresh-token",
        }), { status: 200, headers: { "content-type": "application/json" } });
      },
    });
    assert.ok(seen);
    assert.equal(seen.url, "https://example.supabase.co/auth/v1/token?grant_type=refresh_token");
    assert.equal(seen.contentType, "application/json");
    assert.notEqual(seen.contentType, "application/x-www-form-urlencoded");
    assert.equal(seen.body.includes("grant_type="), false);
    assert.deepEqual(JSON.parse(seen.body), { refresh_token: "refresh-token-value" });
    assert.equal(refreshed.userId, USER);
    assert.equal(refreshed.supabaseAccessToken, next);
    assert.equal(refreshed.supabaseRefreshToken, "next-refresh-token");
  });
});

describe("postgrest client", () => {
  it("sends the user token, omits an unknown price, and does not send a user id", async () => {
    const seen: { url: string; method: string; body: string | undefined; authorization: string | null; apikey: string | null }[] = [];
    const db = createSupabaseDb({
      supabaseUrl: "https://example.supabase.co",
      anonKey: "anon-key",
      accessToken: "user-access-token",
      fetchImpl: async (input, init) => {
        const body = typeof init?.body === "string" ? init.body : undefined;
        seen.push({
          url: String(input),
          method: init?.method ?? "GET",
          body,
          authorization: new Headers(init?.headers).get("authorization"),
          apikey: new Headers(init?.headers).get("apikey"),
        });
        const row = {
          id: "33333333-3333-4333-8333-333333333333",
          source: "user",
          external_id: null,
          url: "https://shop.example/tee",
          title: "Tee",
          price_amount: null,
          price_currency: null,
          image_url: null,
          brand_name: null,
          created_at: "2026-11-20T00:00:00.000Z",
        };
        return new Response(JSON.stringify([row]), { status: 201, headers: { "content-type": "application/json" } });
      },
    });
    const item = await db.insertItem({
      url: "https://shop.example/tee",
      title: "Tee",
      price: null,
      image_url: null,
      brand_name: null,
    });
    assert.equal(item.price, null);
    assert.equal(seen[0]?.authorization, "Bearer user-access-token");
    assert.equal(seen[0]?.apikey, "anon-key");
    const body = JSON.parse(seen[0]?.body ?? "{}") as Record<string, unknown>;
    assert.equal(body.user_id, undefined);
    assert.equal(body.source, "user");
    assert.equal(body.price_amount, null);
    assert.equal(body.external_id, null);
  });

  it("retries a recommendation without image_urls when that column is missing", async () => {
    const bodies: string[] = [];
    let calls = 0;
    const db = createSupabaseDb({
      supabaseUrl: "https://example.supabase.co",
      anonKey: "anon-key",
      accessToken: "user-access-token",
      fetchImpl: async (_input, init) => {
        calls += 1;
        const body = typeof init?.body === "string" ? init.body : "";
        bodies.push(body);
        if (calls === 1) {
          return new Response(JSON.stringify({ code: "PGRST204", message: "column image_urls does not exist" }), { status: 400 });
        }
        return new Response(JSON.stringify([{
          id: "33333333-3333-4333-8333-333333333333",
          source: "bot",
          external_id: null,
          url: "https://shop.example/tee",
          title: "Tee",
          price_amount: null,
          price_currency: null,
          image_url: "https://cdn.example/front.jpg",
          brand_name: "Vuori",
          category: "Tops",
          why_picked: "Color.",
          recommendation_source: "nightly",
          expires_at: null,
          created_at: "2026-11-20T00:00:00.000Z",
        }]), { status: 201 });
      },
    });
    const item = await db.insertRecommendation({
      url: "https://shop.example/tee",
      title: "Tee",
      price: null,
      image_url: "https://cdn.example/front.jpg",
      image_urls: ["https://cdn.example/front.jpg", "https://cdn.example/side.jpg"],
      brand_name: "Vuori",
      category: "Tops",
      why_picked: "Color.",
      recommendation_source: "nightly",
      expires_at: null,
    });
    assert.equal(calls, 2);
    assert.match(bodies[0] ?? "", /image_urls/);
    assert.equal(JSON.parse(bodies[1] ?? "{}").image_urls, undefined);
    assert.equal(item.image_url, "https://cdn.example/front.jpg");
    assert.deepEqual(item.image_urls, []);
  });

  it("writes and reads a confirmed availability snapshot", async () => {
    const bodies: string[] = [];
    const urls: string[] = [];
    const row = {
      id: "33333333-3333-4333-8333-333333333334",
      source: "bot",
      external_id: null,
      url: "https://shop.example/tee",
      title: "Tee",
      price_amount: null,
      price_currency: null,
      image_url: "https://cdn.example/front.jpg",
      image_urls: ["https://cdn.example/front.jpg"],
      brand_name: "Vuori",
      category: "Tops",
      subcategory: null,
      why_picked: "Color.",
      recommendation_source: "nightly",
      expires_at: null,
      available_size: "M",
      available_color: "Cobalt",
      availability_confirmed_at: "2026-11-25T01:30:00.000Z",
      created_at: "2026-11-20T00:00:00.000Z",
    };
    const db = createSupabaseDb({
      supabaseUrl: "https://example.supabase.co",
      anonKey: "anon-key",
      accessToken: "user-access-token",
      fetchImpl: async (input, init) => {
        urls.push(String(input));
        if (typeof init?.body === "string") bodies.push(init.body);
        return new Response(JSON.stringify([row]), { status: init?.body ? 201 : 200 });
      },
    });
    const item = await db.insertRecommendation({
      url: "https://shop.example/tee",
      title: "Tee",
      price: null,
      image_url: "https://cdn.example/front.jpg",
      image_urls: ["https://cdn.example/front.jpg"],
      brand_name: "Vuori",
      category: "Tops",
      subcategory: null,
      why_picked: "Color.",
      recommendation_source: "nightly",
      expires_at: null,
      available_size: "M",
      available_color: "Cobalt",
      availability_confirmed_at: "2026-11-25T01:30:00.000Z",
    });
    const sent = JSON.parse(bodies[0] ?? "{}") as Record<string, unknown>;
    assert.equal(sent.available_size, "M");
    assert.equal(sent.available_color, "Cobalt");
    assert.equal(sent.availability_confirmed_at, "2026-11-25T01:30:00.000Z");
    assert.equal(item.available_size, "M");
    assert.equal(item.available_color, "Cobalt");
    assert.equal(item.availability_confirmed_at, "2026-11-25T01:30:00.000Z");
    const read = await db.findItemById(row.id);
    assert.equal(read?.available_size, "M");
    assert.equal(read?.available_color, "Cobalt");
    assert.equal(read?.availability_confirmed_at, "2026-11-25T01:30:00.000Z");
    assert.match(urls.at(-1) ?? "", /available_size/);
    assert.match(urls.at(-1) ?? "", /availability_confirmed_at/);
  });

  it("retries a recommendation without availability columns when those columns are missing", async () => {
    const bodies: string[] = [];
    const db = createSupabaseDb({
      supabaseUrl: "https://example.supabase.co",
      anonKey: "anon-key",
      accessToken: "user-access-token",
      fetchImpl: async (_input, init) => {
        const body = typeof init?.body === "string" ? init.body : "";
        bodies.push(body);
        const parsed = body ? JSON.parse(body) as Record<string, unknown> : {};
        const missing = ["available_size", "available_color", "availability_confirmed_at"].find((column) => column in parsed);
        if (missing) {
          return new Response(JSON.stringify({
            code: "PGRST204",
            message: `Could not find the '${missing}' column of 'items' in the schema cache`,
          }), { status: 400 });
        }
        return new Response(JSON.stringify([{
          id: "33333333-3333-4333-8333-333333333334",
          source: "bot",
          external_id: null,
          url: "https://shop.example/tee",
          title: "Tee",
          price_amount: null,
          price_currency: null,
          image_url: "https://cdn.example/front.jpg",
          image_urls: ["https://cdn.example/front.jpg"],
          brand_name: "Vuori",
          category: "Tops",
          subcategory: "Tees",
          why_picked: "Color.",
          recommendation_source: "nightly",
          expires_at: null,
          created_at: "2026-11-20T00:00:00.000Z",
        }]), { status: 201 });
      },
    });
    const item = await db.insertRecommendation({
      url: "https://shop.example/tee",
      title: "Tee",
      price: null,
      image_url: "https://cdn.example/front.jpg",
      image_urls: ["https://cdn.example/front.jpg"],
      brand_name: "Vuori",
      category: "Tops",
      subcategory: "Tees",
      why_picked: "Color.",
      recommendation_source: "nightly",
      expires_at: null,
      available_size: "M",
      available_color: "Cobalt",
      availability_confirmed_at: "2026-11-25T01:30:00.000Z",
    });
    const first = JSON.parse(bodies[0] ?? "{}") as Record<string, unknown>;
    assert.equal(first.available_size, "M");
    assert.equal(first.available_color, "Cobalt");
    assert.equal(first.availability_confirmed_at, "2026-11-25T01:30:00.000Z");
    assert.deepEqual(first.image_urls, ["https://cdn.example/front.jpg"]);
    const saved = JSON.parse(bodies.at(-1) ?? "{}") as Record<string, unknown>;
    assert.equal(saved.available_size, undefined);
    assert.equal(saved.available_color, undefined);
    assert.equal(saved.availability_confirmed_at, undefined);
    assert.deepEqual(saved.image_urls, ["https://cdn.example/front.jpg"]);
    assert.equal(saved.subcategory, "Tees");
    assert.equal(bodies.length, 2);
    assert.equal(item.available_size, null);
    assert.equal(item.available_color, null);
    assert.equal(item.availability_confirmed_at, null);
    assert.deepEqual(item.image_urls, ["https://cdn.example/front.jpg"]);
    assert.equal(item.subcategory, "Tees");
  });

  it("retries an item read without availability columns when those columns are missing", async () => {
    const urls: string[] = [];
    const row = {
      id: "33333333-3333-4333-8333-333333333334",
      source: "bot",
      external_id: null,
      url: "https://shop.example/tee",
      title: "Tee",
      price_amount: null,
      price_currency: null,
      image_url: "https://cdn.example/front.jpg",
      image_urls: ["https://cdn.example/front.jpg"],
      brand_name: null,
      category: "Tops",
      subcategory: "Tees",
      why_picked: "Color.",
      recommendation_source: "nightly",
      expires_at: null,
      created_at: "2026-11-20T00:00:00.000Z",
    };
    const db = createSupabaseDb({
      supabaseUrl: "https://example.supabase.co",
      anonKey: "anon-key",
      accessToken: "user-access-token",
      fetchImpl: async (input) => {
        const url = String(input);
        urls.push(url);
        if (url.includes("available_size")) {
          return new Response(JSON.stringify({
            code: "42703",
            message: 'column "available_size" of relation "items" does not exist',
          }), { status: 400 });
        }
        if (url.includes("/dismissals")) {
          return new Response("[]", { status: 200, headers: { "content-range": "*/0" } });
        }
        return new Response(JSON.stringify(url.includes("/items?") ? [row] : []), {
          status: 200,
          headers: { "content-range": "0-0/1", "content-type": "application/json" },
        });
      },
    });
    const item = await db.findItemById(row.id);
    assert.equal(item?.available_size, null);
    assert.equal(item?.available_color, null);
    assert.equal(item?.availability_confirmed_at, null);
    assert.deepEqual(item?.image_urls, ["https://cdn.example/front.jpg"]);
    assert.equal(item?.subcategory, "Tees");
    assert.match(urls[0] ?? "", /available_size/);
    assert.doesNotMatch(urls[1] ?? "", /available_size|available_color|availability_confirmed_at/);
    assert.match(urls[1] ?? "", /image_urls/);
    assert.match(urls[1] ?? "", /subcategory/);

    const page = await db.listActiveItems(10);
    const itemUrls = urls.filter((url) => url.includes("/items?"));
    const active = itemUrls.filter((url) => url.includes("order=created_at.desc"));
    assert.match(active[0] ?? "", /available_size/);
    assert.doesNotMatch(active[1] ?? "", /available_size|available_color|availability_confirmed_at/);
    assert.match(active[1] ?? "", /image_urls/);
    assert.equal(page.items[0]?.available_size, null);
    assert.deepEqual(page.items[0]?.image_urls, ["https://cdn.example/front.jpg"]);
    assert.equal(page.items[0]?.subcategory, "Tees");
  });

  it("pages the item list until every row is loaded", async () => {
    const urls: string[] = [];
    const db = createSupabaseDb({
      supabaseUrl: "https://example.supabase.co",
      anonKey: "anon-key",
      accessToken: "user-access-token",
      fetchImpl: async (input) => {
        const url = String(input);
        urls.push(url);
        const offset = Number(new URL(url).searchParams.get("offset") ?? "0");
        const row = (id: string, title: string) => ({
          id,
          source: "bot",
          external_id: null,
          url: `https://shop.example/${id}`,
          title,
          price_amount: null,
          price_currency: null,
          image_url: null,
          brand_name: null,
          category: "Dresses",
          subcategory: null,
          why_picked: "The cut.",
          recommendation_source: "nightly",
          expires_at: null,
          created_at: "2026-11-20T00:00:00.000Z",
        });
        if (offset === 0) {
          return new Response(JSON.stringify([row("33333333-3333-4333-8333-333333333331", "First")]), {
            status: 200,
            headers: { "content-range": "0-0/2" },
          });
        }
        return new Response(JSON.stringify([row("33333333-3333-4333-8333-333333333332", "Second")]), {
          status: 200,
          headers: { "content-range": "1-1/2" },
        });
      },
    });
    const items = await db.listItems();
    assert.equal(items.length, 2);
    assert.deepEqual(items.map((item) => item.title), ["First", "Second"]);
    assert.equal(urls.length, 2);
    assert.match(urls[0] ?? "", /limit=1000/);
    assert.match(urls[1] ?? "", /offset=1/);
  });
});

async function signHs256(claims: { role: string; sub: string }): Promise<string> {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const payload = Buffer.from(JSON.stringify({
    ...claims,
    iss: "https://example.supabase.co/auth/v1",
    aud: "authenticated",
    exp: Math.floor(Date.now() / 1000) + 3600,
  })).toString("base64url");
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${header}.${payload}`));
  return `${header}.${payload}.${Buffer.from(signature).toString("base64url")}`;
}
