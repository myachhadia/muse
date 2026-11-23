import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { consumePlatformQuota, guardKvWrites, PLATFORM_BUSY_MESSAGE, PlatformBusyError, rememberPlatformToken } from "../src/platform.ts";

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
      rememberPlatformToken("b".repeat(24));
      await guarded.OAUTH_KV.put("grant", "one");
      await assert.rejects(() => guarded.OAUTH_KV.put("token", "two"), (error: unknown) => error instanceof PlatformBusyError && error.message === PLATFORM_BUSY_MESSAGE);
      assert.deepEqual(writes, ["grant"]);
    } finally {
      globalThis.fetch = original;
    }
  });
});
