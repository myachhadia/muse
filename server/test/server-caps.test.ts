import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";
import { createMemoryDatabase } from "../src/memory-db.ts";
import type { ClassQuotaUse } from "../src/db.ts";
import { TOOL_CLASSES, loadLimits, toolEventDailyCap } from "../src/limits.ts";

const USER = "11111111-1111-4111-8111-111111111111";

describe("server-side caps", () => {
  it("ignores a huge caller limit and stops at the class cap", async () => {
    const db = createMemoryDatabase().forUser(USER);
    const cap = loadLimits().calls.read;
    const bogus = { className: "read", amount: 1, limit: 1_000_000, globalLimit: 1_000_000 } as ClassQuotaUse;
    for (let i = 0; i < cap; i += 1) {
      const snap = await db.consumeClassQuota(bogus);
      assert.equal(snap.allowed, true);
      assert.equal(snap.global_used, i + 1);
    }
    const blocked = await db.consumeClassQuota(bogus);
    assert.equal(blocked.allowed, false);
    assert.equal(blocked.code, "over_daily_limit");
    assert.equal(blocked.used, cap);
    assert.equal(blocked.global_used, cap);
  });

  it("does not let one account push the global counter past its own caps", async () => {
    const db = createMemoryDatabase().forUser(USER);
    const limits = loadLimits();
    let global = 0;
    for (const className of TOOL_CLASSES) {
      for (let i = 0; i < limits.calls[className]; i += 1) {
        const snap = await db.consumeClassQuota({ className, amount: 1 });
        global += 1;
        assert.equal(snap.allowed, true);
        assert.equal(snap.global_used, global);
      }
      const extra = await db.consumeClassQuota({ className, amount: 1 });
      assert.equal(extra.code, "over_daily_limit");
      assert.equal(extra.global_used, global);
    }
    const sum = TOOL_CLASSES.reduce((total, className) => total + limits.calls[className], 0);
    assert.equal(global, sum);
    assert.equal(global < limits.mcp_calls_per_day, true);
  });

  it("drops telemetry rows past the daily cap without throwing", async () => {
    const database = createMemoryDatabase();
    const db = database.forUser(USER);
    const cap = toolEventDailyCap();
    for (let i = 0; i < cap; i += 1) {
      await db.recordToolEvent({
        grantId: null,
        tool: "get_rules",
        outcome: "ok",
        durationMs: 1,
        kind: "tool",
      });
    }
    await db.recordToolEvent({
      grantId: null,
      tool: "first_get_rules",
      outcome: "ok",
      durationMs: 0,
      kind: "setup",
      once: true,
    });
    assert.equal(database.toolEvents().length, cap);
    assert.equal(database.toolEvents().some((row) => row.tool === "first_get_rules"), false);
  });

  it("keeps the SQL caps locked to shared/limits.json and drops caller limits", () => {
    const root = fileURLToPath(new URL("../../", import.meta.url));
    const result = spawnSync(process.execPath, ["scripts/check-limits.mjs"], { cwd: root, encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr || result.stdout);
    const sql = readFileSync(new URL("../../supabase/migrations/20261125220000_server_side_caps.sql", import.meta.url), "utf8");
    assert.match(sql, /drop function if exists public\.consume_class_quota\(text, integer, integer, integer\)/);
    assert.match(sql, /function public\.consume_class_quota\(\s*p_class text,\s*p_amount integer\s*\)/);
    assert.equal(sql.includes("p_limit"), false);
    assert.equal(sql.includes("p_global_limit"), false);
    assert.match(sql, /if v_rows >= public\.muse_tool_event_daily_cap\(\) then\s*return;/);
    assert.equal(toolEventDailyCap(), 561);
  });
});
