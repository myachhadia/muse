import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createMemoryDatabase } from "../src/memory-db.ts";
import { rankStorefront } from "../src/tools.ts";
import {
  addBrand,
  addClosetItem,
  addStyle,
  dismissItem,
  getStorefront,
  getTasteSummary,
  listSaved,
  recordPurchase,
  removeBrand,
  saveItem,
  updateTasteSummary,
} from "../src/tools.ts";
import type { UserItem } from "../../supabase/types.ts";

const USER_A = "11111111-1111-4111-8111-111111111111";
const USER_B = "22222222-2222-4222-8222-222222222222";

function item(overrides: Partial<UserItem> = {}): UserItem {
  return {
    id: overrides.id ?? crypto.randomUUID(),
    source: "user",
    external_id: null,
    url: overrides.url ?? "https://shop.example/tee",
    title: overrides.title ?? "Cobalt tee",
    price: overrides.price === undefined ? null : overrides.price,
    image_url: overrides.image_url ?? null,
    brand_name: overrides.brand_name ?? null,
    created_at: overrides.created_at ?? "2026-11-20T00:00:00.000Z",
  };
}

describe("taste, brands, and styles", () => {
  it("starts with an empty taste summary and stores only what the person wrote", async () => {
    const db = createMemoryDatabase().forUser(USER_A);
    assert.deepEqual(await getTasteSummary(db), { summary: "", updated_at: null });
    const updated = await updateTasteSummary(db, "cobalt and mock necks");
    assert.equal(updated.summary, "cobalt and mock necks");
    assert.ok(updated.updated_at);
  });

  it("keeps brands and styles private to the signed-in person", async () => {
    const database = createMemoryDatabase();
    const a = database.forUser(USER_A);
    const b = database.forUser(USER_B);
    await addBrand(a, "Vuori");
    await addBrand(a, "vuori");
    await addStyle(a, "mock neck");
    assert.equal((await addBrand(a, " Vuori ")).already_present, true);
    assert.deepEqual((await a.listBrands()).map((brand) => brand.name), ["Vuori"]);
    assert.deepEqual(await b.listBrands(), []);
    assert.equal((await removeBrand(b, "Vuori")).removed, false);
    assert.equal((await removeBrand(a, "vuori")).removed, true);
  });
});

describe("items, storefront, purchases, and closet", () => {
  it("leaves an omitted price unknown and does not invent stock or a buyable offer", async () => {
    const db = createMemoryDatabase().forUser(USER_A);
    const saved = await saveItem(db, {
      url: "https://shop.example/tee",
      title: "Cobalt mock neck",
      brand_name: "Vuori",
    });
    assert.equal(saved.item.price, null);
    assert.equal(saved.item.source, "user");
    assert.equal(saved.item.external_id, null);
    assert.equal(saved.saved, true);

    await addBrand(db, "Vuori");
    await addStyle(db, "mock neck");
    const storefront = await getStorefront(db);
    assert.equal(storefront.items.length, 1);
    assert.equal(storefront.items[0]?.price, null);
    assert.equal(storefront.items[0]?.stock, null);
    assert.equal(storefront.items[0]?.reviews, null);
    assert.equal(storefront.items[0]?.rating, null);
    assert.deepEqual(storefront.items[0]?.buyable, { ok: false, reason: "availability_unknown" });
    assert.equal(storefront.notes.retailer_page, "opening the link is not a purchase");
  });

  it("keeps a known price when a later save omits it, and clears it only when asked", async () => {
    const db = createMemoryDatabase().forUser(USER_A);
    await saveItem(db, {
      url: "https://shop.example/tee",
      title: "Tee",
      price: { amount: "48.00", currency: "USD" },
    });
    const kept = await saveItem(db, { url: "https://shop.example/tee", title: "Tee renamed" });
    assert.deepEqual(kept.item.price, { amount: "48.00", currency: "USD" });
    const cleared = await saveItem(db, { url: "https://shop.example/tee", title: "Tee renamed", price: null });
    assert.equal(cleared.item.price, null);
  });

  it("drops dismissed items from the storefront and records an approval without an order", async () => {
    const db = createMemoryDatabase().forUser(USER_A);
    const saved = await saveItem(db, { url: "https://shop.example/vest", title: "Alpine vest" });
    await dismissItem(db, { item_id: saved.item.id, reason: "too fuzzy for everyday" });
    const storefront = await getStorefront(db);
    assert.equal(storefront.items.length, 0);
    const listed = await listSaved(db);
    assert.equal(listed.items[0]?.dismissed, true);
    assert.equal(listed.items[0]?.dismissal_reason, "too fuzzy for everyday");

    const purchase = await recordPurchase(db, { item_id: saved.item.id, note: "Bought on the retailer site" });
    assert.equal(purchase.kind, "approval");
    assert.equal(purchase.order_placed, false);
    assert.equal(purchase.payment_captured, false);
    assert.equal("payment_intent" in purchase, false);

    const closet = await addClosetItem(db, {
      title: "Alpine vest",
      url: "https://shop.example/vest",
      item_id: saved.item.id,
      purchase_record_id: purchase.id,
      note: "owned",
    });
    assert.equal(closet.purchase_record_id, purchase.id);
  });

  it("does not show one person's items to another", async () => {
    const database = createMemoryDatabase();
    await saveItem(database.forUser(USER_A), { url: "https://shop.example/a", title: "Only A" });
    const other = await getStorefront(database.forUser(USER_B));
    assert.deepEqual(other.items, []);
    await assert.rejects(() => dismissItem(database.forUser(USER_B), { url: "https://shop.example/a", reason: "no" }));
  });
});

describe("rankStorefront", () => {
  it("ranks brand and style matches ahead of other items and excludes dismissals", () => {
    const plain = item({ id: "1", title: "Plain shirt", created_at: "2026-11-20T00:00:03.000Z" });
    const matched = item({
      id: "2",
      title: "Cobalt mock neck",
      brand_name: "Vuori",
      created_at: "2026-11-20T00:00:01.000Z",
    });
    const dismissed = item({ id: "3", title: "Vuori mock neck", created_at: "2026-11-20T00:00:04.000Z" });
    const ranked = rankStorefront({
      items: [plain, matched, dismissed],
      savedIds: new Set(["2"]),
      dismissedIds: new Set(["3"]),
      brands: ["Vuori"],
      styles: ["mock neck"],
      limit: 10,
    });
    assert.deepEqual(ranked.map((entry) => entry.id), ["2", "1"]);
    assert.equal(ranked[0]?.saved, true);
    assert.equal(ranked[1]?.buyable.ok, false);
  });
});
