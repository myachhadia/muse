import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createMemoryDatabase } from "../src/memory-db.ts";
import { callAndRecord, noteEvent, outcomeCode } from "../src/telemetry.ts";

const USER = "11111111-1111-4111-8111-111111111111";

describe("tool telemetry", () => {
  it("records ok and an error code without storing the message", async () => {
    const database = createMemoryDatabase();
    const db = database.forUser(USER);
    const value = await callAndRecord(db, { tool: "get_rules", grantId: "grant-1" }, async () => ({ plan: "free" }));
    assert.deepEqual(value, { plan: "free" });

    const closed = Object.assign(new Error("This agent is not set to read that."), { name: "ReadClosedError" });
    await assert.rejects(
      () => callAndRecord(db, { tool: "list_closet_items", grantId: "grant-1" }, async () => {
        throw closed;
      }),
      /not set to read/,
    );

    const rows = database.toolEvents();
    assert.equal(rows[0]?.tool, "get_rules");
    assert.equal(rows[0]?.outcome, "ok");
    assert.equal(rows[0]?.kind, "tool");
    assert.equal(rows[0]?.grantId, "grant-1");
    assert.equal(typeof rows[0]?.durationMs, "number");
    assert.equal(rows[1]?.tool, "list_closet_items");
    assert.equal(rows[1]?.outcome, "reads_off");
    assert.equal(JSON.stringify(rows).includes("not set to read"), false);
    assert.equal(outcomeCode(closed), "reads_off");
    assert.equal(outcomeCode(new Error("boom")), "internal");
  });

  it("still returns the tool result when the telemetry write throws", async () => {
    const database = createMemoryDatabase();
    const db = database.forUser(USER);
    db.recordToolEvent = async () => {
      throw new Error("telemetry down");
    };
    const value = await callAndRecord(db, { tool: "get_rules", grantId: null }, async () => "kept");
    assert.equal(value, "kept");
    await noteEvent(db, {
      grantId: null,
      tool: "first_get_rules",
      outcome: "ok",
      durationMs: 0,
      kind: "setup",
      once: true,
    });
    assert.equal(database.toolEvents().length, 0);
  });

  it("records a setup step once", async () => {
    const database = createMemoryDatabase();
    const db = database.forUser(USER);
    const step = {
      grantId: null,
      tool: "first_get_rules",
      outcome: "ok",
      durationMs: 0,
      kind: "setup" as const,
      once: true,
    };
    await noteEvent(db, step);
    await noteEvent(db, step);
    const rows = database.toolEvents();
    assert.equal(rows.length, 1);
    assert.equal(rows[0]?.kind, "setup");
    assert.equal(rows[0]?.tool, "first_get_rules");
  });
});
