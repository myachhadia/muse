import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createMemoryDatabase } from "../src/memory-db.ts";
import { agentRoom, loadLimits, nextClassCount } from "../src/limits.ts";
import { addBrand, addRecommendations, dismissItem, getRules, getTasteSummary, listBrands, listFeedback, nextUtcMidnight, prepareRead, saveItem } from "../src/tools.ts";

const USER = "11111111-1111-4111-8111-111111111111";

function pick(url: string) {
  return {
    url,
    title: "Cobalt tee",
    brand: "Vuori",
    category: "Tops",
    subcategory: "T-Shirts",
    why_picked: "The color is one she wears.",
    source: "nightly",
    image_url: "https://cdn.example/tee.jpg",
    price: { amount: "48.00", currency: "USD" },
  };
}

describe("agent-made reactions", () => {
  it("labels a dismiss the agent wrote and leaves it out of learned taste", async () => {
    const database = createMemoryDatabase();
    const person = database.forUser(USER);
    const agent = database.forUser(USER, { clientId: "https://chatgpt.com", name: "ChatGPT", grantId: "grant-a" });
    const written = await addRecommendations(agent, { items: [pick("https://shop.example/tee")] });
    const itemId = written.items[0]?.id;
    assert.ok(itemId);
    await dismissItem(agent, { item_id: itemId, reason: "The hem is too short." });
    await saveItem(person, { url: "https://shop.example/mine", title: "My jean", category: "Jeans" });
    await dismissItem(person, { url: "https://shop.example/mine", reason: "The waist is easy." });

    const feedback = await listFeedback(agent, { unreadOnly: false });
    const agentDismiss = feedback.events.find((event) => event.reason === "The hem is too short.");
    const ownDismiss = feedback.events.find((event) => event.reason === "The waist is easy.");
    assert.equal(agentDismiss?.agent_made, true);
    assert.equal(ownDismiss?.agent_made, false);

    const taste = await getTasteSummary(person);
    const signals = taste.learned.brands.flatMap((row) => row.signals);
    assert.equal(signals.includes("The hem is too short."), false);
    assert.equal(signals.includes("The waist is easy."), true);

    await addBrand(agent, "COS");
    const brands = await listBrands(person);
    assert.equal(brands.find((brand) => brand.name === "COS")?.agent_made, true);
  });
});

describe("get_rules", () => {
  it("returns the effective reads, the pick caps, and an empty blocked list", async () => {
    const db = createMemoryDatabase().forUser(USER);
    const rules = await getRules(db);
    const limits = loadLimits();
    assert.equal(rules.contract_version, 1);
    assert.equal(rules.context_reads.closet, false);
    assert.equal(rules.context_reads.taste, true);
    assert.equal(rules.picks_stored.cap, limits.picks_stored_per_account);
    assert.equal(rules.picks_today.cap, limits.picks_per_account_per_day);
    assert.equal(rules.picks_stored_global, limits.picks_stored_global);
    assert.equal(rules.classes.read.cap, limits.calls.read);
    assert.equal(rules.classes.read.used, 0);
    assert.equal(rules.global_calls.cap, limits.mcp_calls_per_day);
    assert.equal(rules.plan, "free");
    assert.equal(rules.upgrade, null);
    assert.equal(rules.prompt_version, 1);
    assert.equal(rules.run.photo_required, true);
    assert.equal(rules.run.picks_this_run, rules.picks_per_run);
    assert.equal(rules.run.currency, rules.currency);
    assert.equal(rules.run.region, rules.region);
    assert.equal(rules.run.paused, false);
    assert.equal(rules.run.first_run, "Write 3 real picks with photos. This account has no accepted photo pick yet.");
    assert.equal(rules.classes.write.used, 0);
    assert.equal(rules.classes.learn.remaining, limits.calls.learn);
    assert.equal(rules.classes.user_edit.cap, limits.calls.user_edit);
    assert.equal(rules.resets_at, nextUtcMidnight());
    assert.deepEqual(rules.blocked, []);
    console.log(JSON.stringify(rules, null, 2));
  });

  it("asks for the first photo picks only before one has been accepted", async () => {
    const db = createMemoryDatabase().forUser(USER);
    const before = await getRules(db);
    assert.ok(before.run.first_run);
    const written = await addRecommendations(db, { items: [pick("https://shop.example/first")] });
    assert.equal(written.items.length, 1);
    const after = await getRules(db);
    assert.equal(after.run.first_run, null);
  });

  it("frees an agent slot once a connected agent is disconnected", async () => {
    const database = createMemoryDatabase();
    for (const grantId of ["grant-1", "grant-2", "grant-3"]) {
      await database.forUser(USER, { clientId: "https://example.com", grantId }).saveConnectionSettings(grantId, { label: grantId });
    }
    const fourth = database.forUser(USER, { clientId: "https://example.com", grantId: "grant-4" });
    assert.equal((await getRules(fourth)).blocked.includes("too_many_agents"), true);
    database.markDisconnected(USER, "grant-2");
    assert.equal((await getRules(fourth)).blocked.includes("too_many_agents"), false);
    const accepted = await addRecommendations(fourth, { items: [pick("https://shop.example/after-remove")] });
    assert.equal(accepted.items.length, 1);
  });

  it("refuses a fourth new grant and still accepts a pick from a connected one", async () => {
    const database = createMemoryDatabase();
    for (const grantId of ["grant-1", "grant-2", "grant-3"]) {
      await database.forUser(USER, { clientId: "https://example.com", grantId }).saveConnectionSettings(grantId, { label: grantId });
    }
    const fourth = database.forUser(USER, { clientId: "https://example.com", grantId: "grant-4" });
    const blocked = await getRules(fourth);
    assert.equal(blocked.blocked.includes("too_many_agents"), true);
    const refused = await addRecommendations(fourth, { items: [pick("https://shop.example/fourth")] });
    assert.deepEqual(refused.items, []);
    assert.equal(refused.rejected[0]?.code, "too_many_agents");

    const connected = database.forUser(USER, { clientId: "https://example.com", grantId: "grant-1" });
    const open = await getRules(connected);
    assert.equal(open.blocked.includes("too_many_agents"), false);
    const accepted = await addRecommendations(connected, { items: [pick("https://shop.example/kept")] });
    assert.equal(accepted.items.length, 1);
  });
});

describe("read switches", () => {
  it("refuses a closed closet read and still allows taste", async () => {
    const db = createMemoryDatabase().forUser(USER);
    await assert.rejects(() => prepareRead(db, "list_closet_items"), /not set to read/);
    await prepareRead(db, "get_taste_summary");
    const closed = await prepareRead(db, "list_feedback");
    assert.equal(closed.hidePurchases, true);
  });
});

describe("class caps", () => {
  it("allows the last call in the class and stops the next one", async () => {
    const database = createMemoryDatabase();
    const db = database.forUser(USER);
    const cap = loadLimits().calls.read;
    let last = await db.consumeClassQuota({ className: "read", amount: 1 });
    for (let i = 1; i < cap; i += 1) last = await db.consumeClassQuota({ className: "read", amount: 1 });
    const blocked = await db.consumeClassQuota({ className: "read", amount: 1 });
    assert.equal(last.allowed, true);
    assert.equal(last.used, cap);
    assert.equal(blocked.allowed, false);
    assert.equal(blocked.code, "over_daily_limit");
    assert.equal(blocked.used, cap);
    assert.equal(blocked.global_used, cap);
    const otherClass = await db.consumeClassQuota({ className: "learn", amount: 1 });
    assert.equal(otherClass.allowed, true);
    assert.equal(otherClass.global_used, cap + 1);
  });

  it("stops every account once the global ceiling is full", async () => {
    const ceiling = loadLimits().mcp_calls_per_day;
    const database = createMemoryDatabase({ globalCalls: ceiling });
    const a = database.forUser(USER);
    const b = database.forUser("22222222-2222-4222-8222-222222222222");
    const blocked = await a.consumeClassQuota({ className: "write", amount: 1 });
    const other = await b.consumeClassQuota({ className: "read", amount: 1 });
    assert.equal(blocked.allowed, false);
    assert.equal(blocked.code, "over_global_limit");
    assert.equal(blocked.global_used, ceiling);
    assert.equal(other.allowed, false);
    assert.equal(other.global_used, ceiling);
    const peek = await b.consumeClassQuota({ className: "read", amount: 0 });
    assert.equal(peek.allowed, true);
    assert.equal(peek.global_used, ceiling);
  });

  it("treats the cap boundary as full and lets an existing grant stay", () => {
    const under = nextClassCount({ used: 1, globalUsed: 0, amount: 1, limit: 2, globalLimit: 10 });
    const onCap = nextClassCount({ used: 2, globalUsed: 0, amount: 1, limit: 2, globalLimit: 10 });
    assert.equal(under.allowed, true);
    assert.equal(under.used, 2);
    assert.equal(onCap.allowed, false);
    assert.equal(onCap.code, "over_daily_limit");
    const cap = loadLimits().agents_per_account;
    assert.equal(cap, 3);
    assert.equal(agentRoom(cap, cap, false).code, "too_many_agents");
    assert.equal(agentRoom(cap - 1, cap, false).allowed, true);
    assert.equal(agentRoom(cap, cap, true).allowed, true);
  });
});
