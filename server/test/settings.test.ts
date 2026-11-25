import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createMemoryDatabase } from "../src/memory-db.ts";
import { addRecommendations, getTasteSummary, NotLeadError, updateTasteSummary } from "../src/tools.ts";
import { DEFAULT_SETTINGS, effectiveSettings, emptyAccount, type AccountStored, type AgentSettings } from "../src/settings.ts";

const USER = "11111111-1111-4111-8111-111111111111";
const GRANT_A = "grant-a";
const GRANT_B = "grant-b";
const PHOTO = "https://cdn.example/tee.jpg";

function pick(url: string, category = "Tops") {
  return {
    url,
    title: "Cobalt tee",
    brand: "Vuori",
    category,
    why_picked: "The color.",
    source: "nightly",
    image_url: PHOTO,
    price: { amount: "48.00", currency: "USD" },
  };
}

describe("effective settings", () => {
  it("uses the usual values when the account and the agent are null", () => {
    const settings = effectiveSettings({ account: null, agent: null, pausedAt: null });
    assert.equal(settings.weekly_budget, DEFAULT_SETTINGS.weekly_budget);
    assert.equal(settings.picks_per_run, 6);
    assert.equal(settings.currency, "USD");
    assert.equal(settings.region, "United States");
    assert.equal(settings.focus_categories, null);
    assert.equal(settings.preferred_categories, null);
    assert.equal(settings.paused, false);
    assert.equal(settings.field_source.picks_per_run, "usual");
    assert.equal(settings.field_source.focus_categories, "usual");
    assert.equal(settings.context_reads.closet, false);
    assert.equal(settings.context_reads.taste, true);
  });

  it("merges default, then account, then agent, and leaves nulls on the earlier layer", () => {
    const account: AccountStored = {
      ...emptyAccount(),
      weekly_budget: 12,
      currency: "USD",
      categories: ["Dresses"],
      brands_prefer: ["COS"],
    };
    const agent: AgentSettings = { picks_per_run: 3, categories: ["Tops"], focus_note: "Going-out looks" };
    const settings = effectiveSettings({ account, agent, pausedAt: null });
    assert.equal(settings.weekly_budget, 12);
    assert.equal(settings.picks_per_run, 3);
    assert.equal(settings.field_source.picks_per_run, "custom");
    assert.deepEqual(settings.preferred_categories, ["Dresses"]);
    assert.deepEqual(settings.focus_categories, ["Tops"]);
    assert.equal(settings.field_source.focus_categories, "custom");
    assert.equal(settings.focus_note, "Going-out looks");
    assert.equal(settings.field_source.focus_note, "custom");
    assert.deepEqual(settings.brands_prefer, ["COS"]);
    assert.equal(settings.rhythm, "weekly");
    assert.equal(settings.field_source.rhythm, "usual");

    const cleared = effectiveSettings({
      account,
      agent: { picks_per_run: null, categories: null, focus_note: null },
      pausedAt: null,
    });
    assert.equal(cleared.picks_per_run, 6);
    assert.equal(cleared.field_source.picks_per_run, "usual");
    assert.equal(cleared.focus_categories, null);
    assert.equal(cleared.focus_note, null);
  });
});

describe("partial recommendation writes", () => {
  it("keeps the valid picks and returns a code for each rejected one", async () => {
    const db = createMemoryDatabase().forUser(USER, { clientId: "https://chatgpt.com", name: "ChatGPT", grantId: GRANT_A });
    const written = await addRecommendations(db, {
      items: [
        pick("https://shop.example/ok"),
        { ...pick("https://shop.example/nophoto"), image_url: null },
        { ...pick("https://shop.example/euros"), price: { amount: "40.00", currency: "EUR" } },
        pick("https://Shop.example/ok?utm_source=newsletter"),
      ],
    });
    assert.equal(written.items.length, 1);
    assert.equal(written.items[0]?.url, "https://shop.example/ok");
    assert.equal(written.items[0]?.agent_grant_id, GRANT_A);
    assert.deepEqual(written.rejected.map((row) => row.code), ["missing_image", "bad_price", "duplicate"]);
    assert.match(written.rejected[0]?.message ?? "", /no photo/);
    assert.equal((await db.listItems()).length, 1);
  });

  it("counts the weekly budget across two grants on one account", async () => {
    const database = createMemoryDatabase();
    const agent = { clientId: "https://chatgpt.com", name: "ChatGPT" };
    const a = database.forUser(USER, { ...agent, grantId: GRANT_A });
    const b = database.forUser(USER, { clientId: "https://claude.ai", name: "Claude", grantId: GRANT_B });
    await a.saveConnectionSettings(GRANT_A, { settings: { picks_per_run: 24 } });
    await b.saveConnectionSettings(GRANT_B, { settings: { picks_per_run: 24 } });
    const first = await addRecommendations(a, {
      items: Array.from({ length: 20 }, (_, index) => pick(`https://shop.example/a-${index}`)),
    });
    assert.equal(first.items.length, 20);
    assert.equal(first.rejected.length, 0);
    const second = await addRecommendations(b, {
      items: Array.from({ length: 10 }, (_, index) => pick(`https://shop.example/b-${index}`)),
    });
    assert.equal(second.items.length, 4);
    assert.equal(second.rejected.length, 6);
    assert.equal(second.rejected.every((row) => row.code === "over_budget"), true);
    assert.equal(await a.countBotItemsSince(new Date(Date.now() - 86_400_000).toISOString()), 24);
  });

  it("refuses every pick while the agent is paused", async () => {
    const db = createMemoryDatabase().forUser(USER, { clientId: "https://chatgpt.com", name: "ChatGPT", grantId: GRANT_A });
    await db.saveConnectionSettings(GRANT_A, { paused_at: "2026-11-25T00:00:00.000Z" });
    const written = await addRecommendations(db, { items: [pick("https://shop.example/paused")] });
    assert.equal(written.items.length, 0);
    assert.equal(written.rejected[0]?.code, "paused");
    assert.equal((await db.listItems()).length, 0);
  });

  it("rejects a category outside this agent's focus and keeps one inside it", async () => {
    const db = createMemoryDatabase().forUser(USER, { clientId: "https://chatgpt.com", name: "ChatGPT", grantId: GRANT_A });
    await db.saveConnectionSettings(GRANT_A, { settings: { categories: ["Dresses"] } });
    const written = await addRecommendations(db, {
      items: [pick("https://shop.example/top", "Tops"), pick("https://shop.example/dress", "Dresses")],
    });
    assert.equal(written.items.length, 1);
    assert.equal(written.items[0]?.category, "Dresses");
    assert.equal(written.rejected[0]?.code, "outside_categories");
  });

  it("stores the writing connection on the pick", async () => {
    const db = createMemoryDatabase().forUser(USER, { clientId: "https://chatgpt.com", name: "ChatGPT", grantId: GRANT_A });
    const written = await addRecommendations(db, { items: [pick("https://shop.example/grant")] });
    assert.equal(written.items[0]?.agent_grant_id, GRANT_A);
    assert.equal(written.items[0]?.agent_client_id, "https://chatgpt.com");
  });

  it("rejects a stale contract without writing", async () => {
    const db = createMemoryDatabase().forUser(USER, { clientId: "https://chatgpt.com", name: "ChatGPT", grantId: GRANT_A });
    const written = await addRecommendations(db, { contract_version: 0, items: [pick("https://shop.example/old")] });
    assert.equal(written.items.length, 0);
    assert.equal(written.rejected[0]?.code, "stale_contract");
    assert.equal((await db.listItems()).length, 0);
  });

  it("limits one run to the agent's picks per run", async () => {
    const db = createMemoryDatabase().forUser(USER, { clientId: "https://chatgpt.com", name: "ChatGPT", grantId: GRANT_A });
    await db.saveConnectionSettings(GRANT_A, { settings: { picks_per_run: 1 } });
    const written = await addRecommendations(db, {
      items: [pick("https://shop.example/one"), pick("https://shop.example/two")],
    });
    assert.equal(written.items.length, 1);
    assert.equal(written.rejected[0]?.code, "over_run");
  });
});

describe("lead agent", () => {
  it("returns not_lead when a non-lead agent replaces the style summary", async () => {
    const database = createMemoryDatabase();
    const lead = database.forUser(USER, { clientId: "https://chatgpt.com", name: "ChatGPT", grantId: GRANT_A });
    const other = database.forUser(USER, { clientId: "https://claude.ai", name: "Claude", grantId: GRANT_B });
    await lead.saveAccountSettings({ lead_grant_id: GRANT_A });
    await assert.rejects(() => updateTasteSummary(other, "A different voice"), (error: unknown) => error instanceof NotLeadError);
    assert.equal((await getTasteSummary(other)).summary, "");
    const updated = await updateTasteSummary(lead, "Quiet color");
    assert.equal(updated.summary, "Quiet color");
  });
});
