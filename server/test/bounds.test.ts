import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createMemoryDatabase } from "../src/memory-db.ts";
import {
  DAILY_ITEM_HARD_MAX,
  DAILY_RECOMMENDATION_ITEM_LIMIT,
  FEEDBACK_READ_LIMIT,
  STOREFRONT_READ_LIMIT,
  STORED_ITEM_CAP,
  WORST_CASE_READ_BYTES,
  dailyCallCap,
  dailyItemCap,
} from "../src/quota.ts";
import { addClosetItem, addRecommendations, dismissItem, getStorefront, listFeedback, saveItem } from "../src/tools.ts";

const USER_A = "11111111-1111-4111-8111-111111111111";

function recommendation(index: number) {
  return {
    url: `https://shop.example/piece-${index}`,
    title: "Cobalt slip dress",
    brand: "Reformation",
    price: { amount: "228.00", currency: "USD" },
    image_url: "https://images.unsplash.com/photo-1515372039744-b8f02a3ae446?auto=format&fit=crop&w=640&q=70",
    category: "Dresses",
    why_picked: "The slip is simple, and cobalt is a color she already wears to work.",
    source: "nightly",
  };
}

async function fill(db: ReturnType<ReturnType<typeof createMemoryDatabase>["forUser"]>, count: number) {
  const ids: string[] = [];
  for (let start = 0; start < count; start += 25) {
    const batch = [];
    for (let index = start; index < Math.min(count, start + 25); index += 1) batch.push(recommendation(index));
    const written = await addRecommendations(db, { items: batch });
    for (const item of written.items) ids.push(item.id);
  }
  return ids;
}

describe("bounded reads", () => {
  it("returns at most 120 storefront items when the account is at the stored cap", async () => {
    const db = createMemoryDatabase().forUser(USER_A);
    await fill(db, STORED_ITEM_CAP);
    const storefront = await getStorefront(db);
    assert.equal(storefront.items.length, STOREFRONT_READ_LIMIT);
    assert.equal(storefront.total_active_items, STORED_ITEM_CAP);
    const bytes = new TextEncoder().encode(JSON.stringify(storefront)).length;
    assert.ok(bytes <= WORST_CASE_READ_BYTES, `${bytes} > ${WORST_CASE_READ_BYTES}`);
    const asked = await getStorefront(db, 500);
    assert.equal(asked.items.length, STOREFRONT_READ_LIMIT);
  });

  it("pages feedback at 100 events", async () => {
    const db = createMemoryDatabase().forUser(USER_A);
    const ids = await fill(db, 3);
    for (let index = 0; index < FEEDBACK_READ_LIMIT + 5; index += 1) {
      await dismissItem(db, { item_id: ids[index % ids.length] ?? ids[0], reason: `Reason ${index}` });
    }
    const page = await listFeedback(db);
    assert.equal(page.events.length, FEEDBACK_READ_LIMIT);
    assert.equal(page.has_more, true);
    const next = await listFeedback(db, { before: page.before ?? undefined });
    assert.equal(next.events.length, 5);
    assert.equal(next.has_more, false);
  });

  it("prunes oldest dismissed bot items and never saved or closet items", async () => {
    const db = createMemoryDatabase().forUser(USER_A);
    const ids = await fill(db, STORED_ITEM_CAP);
    for (let index = 0; index < 10; index += 1) {
      await dismissItem(db, { item_id: ids[index] ?? "", reason: "Too cropped for work" });
    }
    await saveItem(db, { url: "https://shop.example/piece-0", title: "Cobalt slip dress" });
    await addClosetItem(db, { title: "Cobalt slip dress", url: "https://shop.example/piece-1", item_id: ids[1] });
    await addRecommendations(db, { items: [recommendation(STORED_ITEM_CAP), recommendation(STORED_ITEM_CAP + 1), recommendation(STORED_ITEM_CAP + 2), recommendation(STORED_ITEM_CAP + 3), recommendation(STORED_ITEM_CAP + 4)] });
    const kept = new Set((await db.listItems()).map((item) => item.id));
    assert.equal(kept.has(ids[0] ?? ""), true);
    assert.equal(kept.has(ids[1] ?? ""), true);
    for (let index = 2; index < 7; index += 1) assert.equal(kept.has(ids[index] ?? ""), false);
    for (let index = 7; index < 10; index += 1) assert.equal(kept.has(ids[index] ?? ""), true);
    assert.equal((await db.listItems()).filter((item) => item.source === "bot").length, STORED_ITEM_CAP);
  });

  it("sizes the daily caps from the free plans", () => {
    assert.equal(dailyItemCap(10), DAILY_ITEM_HARD_MAX);
    assert.equal(dailyItemCap(20), DAILY_ITEM_HARD_MAX);
    assert.equal(dailyItemCap(50), DAILY_ITEM_HARD_MAX);
    assert.ok(dailyItemCap(100) <= DAILY_ITEM_HARD_MAX);
    assert.equal(DAILY_RECOMMENDATION_ITEM_LIMIT, dailyItemCap(10));
    assert.ok(dailyCallCap(10) >= dailyCallCap(20));
    assert.ok(dailyCallCap(20) >= dailyCallCap(50));
    assert.ok(dailyCallCap(50) >= dailyCallCap(100));
    assert.ok(dailyCallCap(10) >= 1);
  });
});
