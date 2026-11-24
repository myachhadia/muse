import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { AuthTokenError } from "../src/supabase-auth.ts";
import {
  createSupabaseScanRepository,
  handleScanRequest,
  SCAN_MESSAGES,
  type ScanDeps,
  type ScanEnv,
  type ScanRepository,
  type ScanRequestRow,
  type ScanWebhookRow,
} from "../src/scan-api.ts";
import { decryptWebhookKey, encryptWebhookKey } from "../src/webhook-crypto.ts";

const SENDER = "sender-key-value";
const WEBHOOK = "https://api2.cursor.sh/automations/webhook/abc";
const ORIGIN = "https://muse-app.mya-chhadia.workers.dev";
const USER = "11111111-1111-4111-8111-111111111111";

function secret(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

const SECRET = secret();

function env(extra: Partial<ScanEnv> = {}): ScanEnv {
  return {
    SUPABASE_URL: "https://project.supabase.co",
    SUPABASE_ANON_KEY: "anon-public-key",
    DAILY_CAPS_ENABLED: "true",
    WEBHOOK_ENC_KEY: SECRET,
    SCAN_COOLDOWN_SECONDS: "600",
    WEBHOOK_HOSTS: "api2.cursor.sh",
    ...extra,
  };
}

const verify: NonNullable<ScanDeps["verify"]> = async (token) => {
  if (token !== "good-token") throw new AuthTokenError("rejected");
  return { userId: USER, expiresAt: 9_999_999_999 };
};

function memory() {
  let request: ScanRequestRow | null = null;
  let webhook: ScanWebhookRow | null = null;
  let allowed = true;
  let reserves = 0;
  const repo: ScanRepository = {
    async readRequest() {
      return request ? { ...request, stores: request.stores.slice() } : null;
    },
    async writeRequest(row) {
      request = { ...row, stores: row.stores.slice() };
    },
    async readWebhook() {
      return webhook ? { ...webhook } : null;
    },
    async writeWebhook(row) {
      webhook = { ...row };
    },
    async deleteWebhook() {
      webhook = null;
    },
    async reserveScanCall() {
      reserves += 1;
      return allowed;
    },
  };
  return {
    repo,
    reserves: () => reserves,
    request: () => request,
    webhook: () => webhook,
    allow(value: boolean) {
      allowed = value;
    },
  };
}

function call(
  store: ReturnType<typeof memory>,
  path: string,
  init: RequestInit = {},
  options: { fetch?: typeof fetch; now?: () => Date; environment?: ScanEnv; headers?: HeadersInit } = {},
) {
  const headers = new Headers(options.headers);
  if (!headers.has("authorization") && init.headers == null) headers.set("authorization", "Bearer good-token");
  if (init.headers) new Headers(init.headers).forEach((value, key) => headers.set(key, value));
  if (!headers.has("origin")) headers.set("origin", ORIGIN);
  return handleScanRequest(new Request(`https://muse-mcp.example${path}`, { ...init, headers }), options.environment ?? env(), {
    verify,
    repository: () => store.repo,
    fetch: options.fetch,
    now: options.now,
  });
}

describe("scan webhook endpoint", () => {
  it("rejects a missing or bad token and a foreign origin", async () => {
    const store = memory();
    const missing = await handleScanRequest(new Request("https://muse-mcp.example/scan", { method: "POST" }), env(), {
      verify,
      repository: () => store.repo,
    });
    assert.equal(missing.status, 401);
    const bad = await call(store, "/scan", { method: "POST", headers: { authorization: "Bearer no", origin: ORIGIN } });
    assert.equal(bad.status, 401);
    const foreign = await call(store, "/scan", {
      method: "POST",
      headers: { authorization: "Bearer good-token", origin: "https://evil.example" },
    });
    assert.equal(foreign.status, 403);
    assert.equal(store.request(), null);
  });

  it("saves a webhook without returning the key or the ciphertext", async () => {
    const store = memory();
    const rejected = await call(store, "/scan-webhook", {
      method: "PUT",
      body: JSON.stringify({ webhook_url: "http://api2.cursor.sh/automations/webhook/abc", key: SENDER }),
    });
    assert.equal(rejected.status, 400);
    const wrongHost = await call(store, "/scan-webhook", {
      method: "PUT",
      body: JSON.stringify({ webhook_url: "https://example.com/hook", key: SENDER }),
    });
    assert.equal(wrongHost.status, 400);
    assert.equal(store.webhook(), null);

    const saved = await call(store, "/scan-webhook", {
      method: "PUT",
      body: JSON.stringify({ webhook_url: WEBHOOK, key: SENDER }),
    });
    const savedText = await saved.text();
    assert.equal(saved.status, 200);
    assert.equal(savedText.includes(SENDER), false);
    assert.equal(savedText.includes("key_ciphertext"), false);
    assert.equal(savedText.includes("key_iv"), false);
    assert.deepEqual(JSON.parse(savedText), { connected: true, webhook_url: WEBHOOK });
    const stored = store.webhook();
    assert.ok(stored);
    assert.equal(stored.key_ciphertext.includes(SENDER), false);
    assert.equal(await decryptWebhookKey(stored, SECRET), SENDER);

    const status = await call(store, "/scan-webhook", { method: "GET" });
    const statusText = await status.text();
    assert.equal(statusText.includes(SENDER), false);
    assert.equal(statusText.includes(stored.key_ciphertext), false);
    assert.deepEqual(JSON.parse(statusText), { connected: true, webhook_url: WEBHOOK });

    const removed = await call(store, "/scan-webhook", { method: "DELETE" });
    assert.deepEqual(await removed.json(), { connected: false, webhook_url: null });
    assert.equal(store.webhook(), null);
  });

  it("round-trips the sender key and rejects a different secret", async () => {
    const encrypted = await encryptWebhookKey(SENDER, SECRET);
    assert.equal(encrypted.key_ciphertext.includes(SENDER), false);
    assert.equal(await decryptWebhookKey(encrypted, SECRET), SENDER);
    const again = await encryptWebhookKey(SENDER, SECRET);
    assert.notEqual(again.key_iv, encrypted.key_iv);
    const other = secret();
    await assert.rejects(() => decryptWebhookKey(encrypted, other));
  });

  it("records a pending scan when no webhook is connected", async () => {
    const store = memory();
    const calls: string[] = [];
    const response = await call(
      store,
      "/scan",
      { method: "POST", body: JSON.stringify({ count: 3, category: "Dresses", max_price: 80, stores: ["Vuori"], note: "A blue knit" }) },
      {
        fetch: async (url) => {
          calls.push(String(url));
          return new Response("", { status: 200 });
        },
        now: () => new Date("2026-11-23T05:00:00.000Z"),
      },
    );
    const body = await response.json();
    assert.equal(body.status, "pending");
    assert.equal(body.message, SCAN_MESSAGES.pending);
    assert.equal(calls.length, 0);
    assert.equal(store.request()?.requested_at, "2026-11-23T05:00:00.000Z");
    assert.equal(store.request()?.count, 3);
    assert.equal(store.request()?.note, "A blue knit");
    assert.equal(JSON.stringify(body).includes(SENDER), false);
  });

  it("wakes the bot once, then cools down, and falls back to pending when the webhook fails", async () => {
    const store = memory();
    await store.repo.writeWebhook({
      webhook_url: WEBHOOK,
      ...(await encryptWebhookKey(SENDER, SECRET)),
    });
    let status = 200;
    const outbound: { authorization: string; body: string }[] = [];
    const fetchImpl: typeof fetch = async (_url, init) => {
      const headers = new Headers(init?.headers);
      outbound.push({ authorization: headers.get("authorization") ?? "", body: String(init?.body ?? "") });
      if (status === 0) throw new Error("down");
      return new Response("ignored", { status });
    };
    let clock = Date.parse("2026-11-23T05:00:00.000Z");
    const now = () => new Date(clock);
    const woken = await call(store, "/scan", { method: "POST", body: JSON.stringify({ count: 5 }) }, { fetch: fetchImpl, now });
    const wokenBody = await woken.json();
    assert.equal(wokenBody.status, "woken");
    assert.equal(wokenBody.message, SCAN_MESSAGES.woken);
    assert.equal(JSON.stringify(wokenBody).includes(SENDER), false);
    assert.equal(outbound[0]?.authorization, `Bearer ${SENDER}`);
    assert.equal(JSON.parse(outbound[0]?.body ?? "{}").source, "muse");
    assert.equal(JSON.parse(outbound[0]?.body ?? "{}").action, "scan_for_more");

    clock += 60_000;
    const cooled = await call(store, "/scan", { method: "POST", body: "{}" }, { fetch: fetchImpl, now });
    const cooledBody = await cooled.json();
    assert.equal(cooledBody.status, "cooldown");
    assert.equal(cooledBody.message, SCAN_MESSAGES.cooldownWorking);
    assert.equal(outbound.length, 1);

    clock += 11 * 60_000;
    status = 500;
    const failed = await call(store, "/scan", { method: "POST", body: "{}" }, { fetch: fetchImpl, now });
    const failedBody = await failed.json();
    assert.equal(failedBody.status, "pending");
    assert.equal(failedBody.message, SCAN_MESSAGES.webhookFailed);
    assert.equal(store.request()?.fulfilled_at, null);
    assert.equal(outbound.length, 2);

    clock += 11 * 60_000;
    status = 0;
    const thrown = await call(store, "/scan", { method: "POST", body: "{}" }, { fetch: fetchImpl, now });
    const thrownBody = await thrown.json();
    assert.equal(thrownBody.status, "pending");
    assert.equal(thrownBody.message, SCAN_MESSAGES.unreachable);
    assert.equal(store.request()?.fulfilled_at, null);
  });

  it("maps each webhook status and a timeout to a scan message without logging the url or key", async () => {
    const cases: Array<{ status?: number; errorName?: string; message: string }> = [
      { status: 400, message: SCAN_MESSAGES.routineOff },
      { status: 401, message: SCAN_MESSAGES.senderKey },
      { status: 403, message: SCAN_MESSAGES.allowlist },
      { status: 502, message: SCAN_MESSAGES.webhookFailed },
      { errorName: "AbortError", message: SCAN_MESSAGES.unreachable },
      { errorName: "TypeError", message: SCAN_MESSAGES.unreachable },
    ];
    const logs: string[] = [];
    const original = console.log;
    console.log = (...args: unknown[]) => {
      logs.push(args.map((part) => String(part)).join(" "));
    };
    try {
      for (const item of cases) {
        const store = memory();
        await store.repo.writeWebhook({
          webhook_url: WEBHOOK,
          ...(await encryptWebhookKey(SENDER, SECRET)),
        });
        const fetchImpl: typeof fetch = async () => {
          if (item.errorName) {
            const error = new Error("failed");
            error.name = item.errorName;
            throw error;
          }
          return new Response("secret-body", { status: item.status });
        };
        const response = await call(store, "/scan", { method: "POST", body: JSON.stringify({ count: 2 }) }, { fetch: fetchImpl });
        const body = await response.json();
        assert.equal(body.status, "pending");
        assert.equal(body.message, item.message);
        assert.equal(store.request()?.fulfilled_at, null);
        assert.equal(store.request()?.count, 2);
      }
    } finally {
      console.log = original;
    }
    const joined = logs.join("\n");
    assert.match(joined, /"status":400/);
    assert.match(joined, /"status":401/);
    assert.match(joined, /"status":403/);
    assert.match(joined, /"status":502/);
    assert.match(joined, /"error":"AbortError"/);
    assert.match(joined, /"error":"TypeError"/);
    assert.equal(joined.includes(WEBHOOK), false);
    assert.equal(joined.includes(SENDER), false);
    assert.equal(joined.includes("secret-body"), false);
  });

  it("treats a manual redirect as a failure and does not follow it or log the url or key", async () => {
    const logs: string[] = [];
    const original = console.log;
    console.log = (...args: unknown[]) => {
      logs.push(args.map((part) => String(part)).join(" "));
    };
    const calls: Array<{ redirect?: RequestRedirect }> = [];
    try {
      const store = memory();
      await store.repo.writeWebhook({
        webhook_url: WEBHOOK,
        ...(await encryptWebhookKey(SENDER, SECRET)),
      });
      const fetchImpl: typeof fetch = async (_url, init) => {
        calls.push({ redirect: init?.redirect });
        return new Response(null, { status: 302, headers: { location: "https://evil.example/steal" } });
      };
      const response = await call(store, "/scan", { method: "POST", body: JSON.stringify({ count: 1 }) }, { fetch: fetchImpl });
      const body = await response.json();
      assert.equal(calls.length, 1);
      assert.equal(calls[0]?.redirect, "manual");
      assert.equal(body.status, "pending");
      assert.equal(body.message, SCAN_MESSAGES.redirected);
      assert.equal(store.request()?.fulfilled_at, null);

      const opaque = memory();
      await opaque.repo.writeWebhook({
        webhook_url: WEBHOOK,
        ...(await encryptWebhookKey(SENDER, SECRET)),
      });
      const opaqueFetch: typeof fetch = async () => ({
        ok: false,
        status: 0,
        type: "opaqueredirect",
        body: null,
      }) as unknown as Response;
      const hidden = await call(opaque, "/scan", { method: "POST", body: "{}" }, { fetch: opaqueFetch });
      assert.equal((await hidden.json()).message, SCAN_MESSAGES.redirected);
    } finally {
      console.log = original;
    }
    const joined = logs.join("\n");
    assert.match(joined, /"status":302/);
    assert.match(joined, /"status":0/);
    assert.equal(joined.includes("location"), false);
    assert.equal(joined.includes(WEBHOOK), false);
    assert.equal(joined.includes("api2.cursor.sh"), false);
    assert.equal(joined.includes("/automations/webhook/abc"), false);
    assert.equal(joined.includes(SENDER), false);
    assert.equal(joined.includes("Bearer"), false);
    assert.equal(joined.includes("evil.example"), false);
  });

  it("logs a connection error name and a redacted message", async () => {
    const logs: string[] = [];
    const original = console.log;
    console.log = (...args: unknown[]) => {
      logs.push(args.map((part) => String(part)).join(" "));
    };
    try {
      const store = memory();
      await store.repo.writeWebhook({
        webhook_url: WEBHOOK,
        ...(await encryptWebhookKey(SENDER, SECRET)),
      });
      const fetchImpl: typeof fetch = async () => {
        const error = new TypeError(`connect ${WEBHOOK} failed for Bearer ${SENDER} path abc`);
        throw error;
      };
      const response = await call(store, "/scan", { method: "POST", body: "{}" }, { fetch: fetchImpl });
      assert.equal((await response.json()).message, SCAN_MESSAGES.unreachable);
    } finally {
      console.log = original;
    }
    const joined = logs.join("\n");
    assert.match(joined, /"error":"TypeError"/);
    assert.match(joined, /"detail":"connect failed for path"/);
    assert.equal(joined.includes(WEBHOOK), false);
    assert.equal(joined.includes("api2.cursor.sh"), false);
    assert.equal(joined.includes("/automations/webhook/abc"), false);
    assert.equal(joined.includes("abc"), false);
    assert.equal(joined.includes(SENDER), false);
    assert.equal(joined.includes("Bearer"), false);
  });

  it("stores the sender key without a leading Bearer prefix", async () => {
    const seen: string[] = [];
    const fetchImpl: typeof fetch = async (_url, init) => {
      seen.push(typeof init?.body === "string" ? init.body : "");
      return new Response("", { status: 201 });
    };
    const response = await handleScanRequest(
      new Request("https://muse-mcp.example/scan-webhook", {
        method: "PUT",
        headers: { authorization: "Bearer good-token", origin: ORIGIN, "content-type": "application/json" },
        body: JSON.stringify({ webhook_url: WEBHOOK, key: `Bearer ${SENDER}` }),
      }),
      env(),
      { verify, fetch: fetchImpl },
    );
    assert.equal(response.status, 200);
    const stored = seen.find((body) => body.includes("key_ciphertext"));
    assert.ok(stored);
    const parsed = JSON.parse(stored) as { key_iv: string; key_ciphertext: string };
    assert.equal(await decryptWebhookKey(parsed, SECRET), SENDER);
    assert.equal(stored.includes(`Bearer ${SENDER}`), false);
  });

  it("keeps the plain cooldown after a scan that did not wake", async () => {
    const store = memory();
    await store.repo.writeWebhook({
      webhook_url: WEBHOOK,
      ...(await encryptWebhookKey(SENDER, SECRET)),
    });
    const fetchImpl: typeof fetch = async () => new Response("", { status: 502 });
    let clock = Date.parse("2026-11-23T05:00:00.000Z");
    const now = () => new Date(clock);
    const failed = await call(store, "/scan", { method: "POST", body: "{}" }, { fetch: fetchImpl, now });
    assert.equal((await failed.json()).message, SCAN_MESSAGES.webhookFailed);
    clock += 60_000;
    const cooled = await call(store, "/scan", { method: "POST", body: "{}" }, { fetch: fetchImpl, now });
    const body = await cooled.json();
    assert.equal(body.status, "cooldown");
    assert.equal(body.message, SCAN_MESSAGES.cooldown);
  });

  it("stops at the daily cap without writing a scan or calling the webhook", async () => {
    const store = memory();
    store.allow(false);
    const calls: string[] = [];
    const response = await call(
      store,
      "/scan",
      { method: "POST", body: "{}" },
      {
        fetch: async (url) => {
          calls.push(String(url));
          return new Response("", { status: 200 });
        },
      },
    );
    assert.equal((await response.json()).status, "cap");
    assert.equal(store.request(), null);
    assert.equal(calls.length, 0);
    assert.equal(store.reserves(), 1);
  });

  it("does not reserve a cap when caps are off", async () => {
    const store = memory();
    const response = await call(store, "/scan", { method: "POST", body: "{}" }, { environment: env({ DAILY_CAPS_ENABLED: "false" }) });
    assert.equal((await response.json()).status, "pending");
    assert.equal(store.reserves(), 0);
  });

  it("posts ciphertext to Supabase and keeps the key out of that body", async () => {
    const seen: string[] = [];
    const fetchImpl: typeof fetch = async (_url, init) => {
      seen.push(typeof init?.body === "string" ? init.body : "");
      return new Response("", { status: 201 });
    };
    const response = await handleScanRequest(
      new Request("https://muse-mcp.example/scan-webhook", {
        method: "PUT",
        headers: { authorization: "Bearer good-token", origin: ORIGIN, "content-type": "application/json" },
        body: JSON.stringify({ webhook_url: WEBHOOK, key: SENDER }),
      }),
      env(),
      { verify, fetch: fetchImpl },
    );
    const text = await response.text();
    assert.equal(text.includes(SENDER), false);
    const stored = seen.find((body) => body.includes("key_ciphertext"));
    assert.ok(stored);
    assert.equal(stored.includes(SENDER), false);
    const parsed = JSON.parse(stored) as { key_iv: string; key_ciphertext: string };
    assert.equal(await decryptWebhookKey(parsed, SECRET), SENDER);
    const repo = createSupabaseScanRepository({ env: env(), accessToken: "good-token", fetch: fetchImpl });
    assert.equal(typeof repo.readWebhook, "function");
  });

  it("calls the default fetch with globalThis as this", async () => {
    const original = globalThis.fetch;
    let receiver: unknown = "missing";
    globalThis.fetch = function (this: unknown) {
      receiver = this;
      if (this !== globalThis) {
        throw new TypeError("Illegal invocation: function called with incorrect this reference");
      }
      return Promise.resolve(new Response("", { status: 201 }));
    } as typeof fetch;
    try {
      const response = await handleScanRequest(
        new Request("https://muse-mcp.example/scan-webhook", {
          method: "PUT",
          headers: { authorization: "Bearer good-token", origin: ORIGIN, "content-type": "application/json" },
          body: JSON.stringify({ webhook_url: WEBHOOK, key: SENDER }),
        }),
        env(),
        { verify },
      );
      assert.equal(response.status, 200);
      assert.equal(receiver, globalThis);
    } finally {
      globalThis.fetch = original;
    }
  });
});
