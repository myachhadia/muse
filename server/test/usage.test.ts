import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createMemoryDatabase } from "../src/memory-db.ts";
import { AuthTokenError } from "../src/supabase-auth.ts";
import type { ScanEnv } from "../src/scan-api.ts";
import { TOOL_CLASSES } from "../src/limits.ts";
import { getRules, nextUtcMidnight } from "../src/tools.ts";
import { handleUsageRequest } from "../src/usage-api.ts";
import worker from "../src/index.ts";

const USER = "11111111-1111-4111-8111-111111111111";
const ORIGIN = "https://muse-app.mya-chhadia.workers.dev";

function env(): ScanEnv {
  return {
    SUPABASE_URL: "https://project.supabase.co",
    SUPABASE_ANON_KEY: "anon-public-key",
    SCAN_ALLOWED_ORIGINS: ORIGIN,
  };
}

function verify(token: string): Promise<{ userId: string; expiresAt: number }> {
  if (token === "token-a") return Promise.resolve({ userId: USER, expiresAt: 9_999_999_999 });
  return Promise.reject(new AuthTokenError("rejected"));
}

describe("GET /usage", () => {
  it("matches get_rules, does not consume quota, and requires a session", async () => {
    const database = createMemoryDatabase();
    const db = database.forUser(USER);
    await db.consumeClassQuota({ className: "read", amount: 1 });
    await db.saveConnectionSettings("grant-1", { label: "Home" });

    let opened = 0;
    const response = await handleUsageRequest(new Request("https://muse-mcp.example/usage", {
      headers: { authorization: "Bearer token-a", origin: ORIGIN },
    }), env(), {
      verify,
      database: (token) => {
        opened += 1;
        assert.equal(token, "token-a");
        return db;
      },
    });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("access-control-allow-origin"), ORIGIN);
    const usage = await response.json() as {
      plan: string;
      upgrade: null;
      agents: { cap: number; used: number; remaining: number };
      classes: Record<string, { cap: number; used: number; remaining: number }>;
      picks: { today: { cap: number; used: number }; stored: { cap: number; used: number } };
      resets_at: string;
    };
    const rules = await getRules(db);
    assert.equal(usage.plan, rules.plan);
    assert.equal(usage.upgrade, rules.upgrade);
    assert.equal(usage.agents.cap, rules.agents.cap);
    assert.equal(usage.agents.used, rules.agents.used);
    assert.equal(usage.agents.remaining, rules.agents.remaining);
    assert.deepEqual(usage.classes, rules.classes);
    assert.deepEqual(usage.picks.today, rules.picks_today);
    assert.deepEqual(usage.picks.stored, rules.picks_stored);
    assert.equal(usage.resets_at, rules.resets_at);
    assert.equal(usage.resets_at, nextUtcMidnight());
    assert.equal(usage.classes.read.used, 1);
    assert.equal(opened, 1);
    console.log(JSON.stringify(usage, null, 2));

    for (const className of TOOL_CLASSES) {
      const snap = await db.consumeClassQuota({ className, amount: 0 });
      assert.equal(snap.used, className === "read" ? 1 : 0);
    }
    const global = await db.consumeClassQuota({ className: "read", amount: 0 });
    assert.equal(global.global_used, 1);

    const missing = await handleUsageRequest(new Request("https://muse-mcp.example/usage", {
      headers: { origin: ORIGIN },
    }), env(), {
      verify,
      database: () => {
        throw new Error("database should not open");
      },
    });
    assert.equal(missing.status, 401);

    const rejected = await handleUsageRequest(new Request("https://muse-mcp.example/usage", {
      headers: { authorization: "Bearer nope", origin: ORIGIN },
    }), env(), {
      verify,
      database: () => {
        throw new Error("database should not open");
      },
    });
    assert.equal(rejected.status, 401);

    const foreign = await handleUsageRequest(new Request("https://muse-mcp.example/usage", {
      headers: { authorization: "Bearer token-a", origin: "https://evil.example" },
    }), env(), {
      verify,
      database: () => {
        throw new Error("database should not open");
      },
    });
    assert.equal(foreign.status, 403);
  });

  it("answers GET /usage on the worker without a session", async () => {
    const response = await worker.fetch(new Request("https://muse-mcp.example/usage"), {
      ISSUER: "https://muse-mcp.example",
      MCP_SERVER_URL: "https://muse-mcp.example/mcp",
      SUPABASE_URL: "https://project.supabase.co",
      SUPABASE_ANON_KEY: "anon-public-key",
    } as Env, { waitUntil() {}, passThroughOnException() {} } as ExecutionContext);
    assert.equal(response.status, 401);
  });
});
