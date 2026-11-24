import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { consumePlatformQuota, guardKvWrites, PLATFORM_BUSY_MESSAGE, PlatformBusyError, rememberPlatformToken, runWithPlatformToken } from "../src/platform.ts";

const env = {
  SUPABASE_URL: "https://project.supabase.co",
  SUPABASE_ANON_KEY: "anon-public-key",
  DAILY_CAPS_ENABLED: "true",
};

describe("site-wide ceiling", () => {
  it("sends the user token and stops when the site is at the ceiling", async () => {
    const calls: string[] = [];
    const original = globalThis.fetch;
    globalThis.fetch = (async (url: RequestInfo | URL, init?: RequestInit) => {
      calls.push(`${init?.method ?? "GET"} ${String(url)}`);
      const headers = new Headers(init?.headers);
      assert.equal(headers.get("authorization"), `Bearer ${"a".repeat(24)}`);
      assert.equal(headers.get("apikey"), "anon-public-key");
      const body = JSON.parse(String(init?.body));
      assert.deepEqual(body, { p_requests: 1, p_kv_writes: 0 });
      return new Response(JSON.stringify({ allowed: false, worker_requests: 70000, kv_writes: 12 }), { status: 200 });
    }) as typeof fetch;
    try {
      const allowed = await consumePlatformQuota(env, "a".repeat(24), { requests: 1, kvWrites: 0 });
      assert.equal(allowed, false);
      assert.deepEqual(calls, ["POST https://project.supabase.co/rest/v1/rpc/consume_platform_quota"]);
    } finally {
      globalThis.fetch = original;
    }
  });

  it("throws when a token is remembered outside the request store", () => {
    assert.throws(() => rememberPlatformToken("d".repeat(24)), /platform token store is missing/);
  });

  it("counts a KV put and refuses the write when the site is busy", async () => {
    const writes: string[] = [];
    const kv = {
      async get() {
        return null;
      },
      async put(key: string) {
        writes.push(key);
      },
      async delete() {},
      async list() {
        return { keys: [], list_complete: true };
      },
    };
    let rpc = 0;
    const original = globalThis.fetch;
    globalThis.fetch = (async () => {
      rpc += 1;
      return new Response(JSON.stringify({ allowed: rpc === 1, worker_requests: 1, kv_writes: rpc === 1 ? 1 : 700 }), { status: 200 });
    }) as typeof fetch;
    try {
      const guarded = guardKvWrites({ ...env, OAUTH_KV: kv as unknown as KVNamespace });
      await runWithPlatformToken(async () => {
        rememberPlatformToken("b".repeat(24));
        await guarded.OAUTH_KV.put("grant", "one");
        await assert.rejects(() => guarded.OAUTH_KV.put("token", "two"), (error: unknown) => error instanceof PlatformBusyError && error.message === PLATFORM_BUSY_MESSAGE);
      });
      assert.deepEqual(writes, ["grant"]);
    } finally {
      globalThis.fetch = original;
    }
  });

  it("calls KV methods with the real namespace as this", async () => {
    const store = new Map<string, string>();
    const kv = {
      async get(key: string) {
        assertThis(kv, this);
        return store.get(key) ?? null;
      },
      async getWithMetadata(key: string) {
        assertThis(kv, this);
        return { value: store.get(key) ?? null, metadata: null };
      },
      async list(options?: { prefix?: string }) {
        assertThis(kv, this);
        const keys = [...store.keys()]
          .filter((name) => !options?.prefix || name.startsWith(options.prefix))
          .map((name) => ({ name }));
        return { keys, list_complete: true };
      },
      async put(key: string, value: string) {
        assertThis(kv, this);
        store.set(key, value);
      },
      async delete(key: string) {
        assertThis(kv, this);
        store.delete(key);
      },
    };
    const guarded = guardKvWrites({ ...env, DAILY_CAPS_ENABLED: "false", OAUTH_KV: kv as unknown as KVNamespace });
    const api = guarded.OAUTH_KV;
    assert.equal(await api.get("client:1"), null);
    assert.deepEqual(await api.getWithMetadata("client:1"), { value: null, metadata: null });
    await api.put("client:1", "row");
    assert.equal(await api.get("client:1"), "row");
    assert.deepEqual((await api.list({ prefix: "client:" })).keys.map((entry) => entry.name), ["client:1"]);
    await api.delete("client:1");
    assert.equal(await api.get("client:1"), null);

    const original = globalThis.fetch;
    globalThis.fetch = (async () => new Response(JSON.stringify({ allowed: false }), { status: 200 })) as typeof fetch;
    try {
      const capped = guardKvWrites({ ...env, OAUTH_KV: kv as unknown as KVNamespace });
      await runWithPlatformToken(async () => {
        rememberPlatformToken("c".repeat(24));
        await assert.rejects(() => capped.OAUTH_KV.put("client:2", "no"), (error: unknown) => error instanceof PlatformBusyError);
      });
      assert.equal(store.has("client:2"), false);
    } finally {
      globalThis.fetch = original;
    }
  });
});

function assertThis(kv: object, self: unknown): void {
  if (self !== kv) throw new TypeError("Illegal invocation: function called with incorrect this reference");
}
