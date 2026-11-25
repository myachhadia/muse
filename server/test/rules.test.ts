import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createMemoryDatabase } from "../src/memory-db.ts";
import { agentRoom, loadLimits, nextClassCount } from "../src/limits.ts";
import { addBrand, addRecommendations, dismissItem, getRules, getTasteSummary, listBrands, listFeedback, prepareRead, saveItem } from "../src/tools.ts";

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
    assert.deepEqual(rules.blocked, []);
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
    const first = await db.consumeClassQuota({ className: "read", amount: 1, limit: 2, globalLimit: 10 });
    const second = await db.consumeClassQuota({ className: "read", amount: 1, limit: 2, globalLimit: 10 });
    const third = await db.consumeClassQuota({ className: "read", amount: 1, limit: 2, globalLimit: 10 });
    assert.equal(first.allowed, true);
    assert.equal(second.allowed, true);
    assert.equal(second.used, 2);
    assert.equal(third.allowed, false);
    assert.equal(third.code, "over_daily_limit");
    assert.equal(third.used, 2);
    const otherClass = await db.consumeClassQuota({ className: "learn", amount: 1, limit: 2, globalLimit: 10 });
    assert.equal(otherClass.allowed, true);
  });

  it("stops every account once the global ceiling is full", async () => {
    const database = createMemoryDatabase();
    const a = database.forUser(USER);
    const b = database.forUser("22222222-2222-4222-8222-222222222222");
    const filled = await a.consumeClassQuota({ className: "write", amount: 1, limit: 5, globalLimit: 1 });
    const blocked = await b.consumeClassQuota({ className: "read", amount: 1, limit: 5, globalLimit: 1 });
    assert.equal(filled.allowed, true);
    assert.equal(blocked.allowed, false);
    assert.equal(blocked.code, "over_global_limit");
    const peek = await b.consumeClassQuota({ className: "read", amount: 0, limit: 5, globalLimit: 1 });
    assert.equal(peek.allowed, true);
    assert.equal(peek.global_used, 1);
  });

  it("treats the cap boundary as full and lets an existing grant stay", () => {
    const under = nextClassCount({ used: 1, globalUsed: 0, amount: 1, limit: 2, globalLimit: 10 });
    const onCap = nextClassCount({ used: 2, globalUsed: 0, amount: 1, limit: 2, globalLimit: 10 });
    assert.equal(under.allowed, true);
    assert.equal(under.used, 2);
    assert.equal(onCap.allowed, false);
    assert.equal(onCap.code, "over_daily_limit");
    assert.equal(agentRoom(4, 4, false).code, "too_many_agents");
    assert.equal(agentRoom(3, 4, false).allowed, true);
    assert.equal(agentRoom(4, 4, true).allowed, true);
  });
});
