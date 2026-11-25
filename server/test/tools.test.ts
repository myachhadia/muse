import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createMemoryDatabase } from "../src/memory-db.ts";
import { rankStorefront } from "../src/tools.ts";
import {
  addBrand,
  addClosetItem,
  addRecommendations,
  addStyle,
  clearRecommendations,
  dismissItem,
  getStorefront,
  getTasteSummary,
  listFeedback,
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
    category: overrides.category ?? null,
    subcategory: overrides.subcategory ?? null,
    why_picked: overrides.why_picked ?? null,
    recommendation_source: overrides.recommendation_source ?? null,
    expires_at: overrides.expires_at ?? null,
    created_at: overrides.created_at ?? "2026-11-20T00:00:00.000Z",
  };
}

function recommendation(overrides: { url?: string; title?: string; brand?: string; price?: { amount: string; currency: string } | null } = {}) {
  return {
    url: overrides.url ?? "https://shop.example/tee",
    title: overrides.title ?? "Cobalt mock neck",
    brand: overrides.brand ?? "Vuori",
    price: overrides.price === undefined ? null : overrides.price,
    category: "Tops",
    why_picked: "The cobalt is the color she wears.",
    source: "nightly",
  };
}

describe("taste, brands, and styles", () => {
  it("starts with an empty taste summary and stores only what the person wrote", async () => {
    const db = createMemoryDatabase().forUser(USER_A);
    assert.deepEqual(await getTasteSummary(db), {
      summary: "",
      updated_at: null,
      first_name: null,
      learned: { brands: [], categories: [], prices: [] },
    });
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
    const written = await addRecommendations(db, { items: [recommendation()] });
    assert.equal(written.items[0]?.price, null);
    assert.equal(written.items[0]?.source, "bot");
    assert.equal(written.items[0]?.why_picked, "The cobalt is the color she wears.");

    const saved = await saveItem(db, {
      url: "https://shop.example/other",
      title: "Added by hand",
      brand_name: "Vuori",
    });
    assert.equal(saved.item.source, "user");
    assert.equal(saved.saved, true);

    await addBrand(db, "Vuori");
    await addStyle(db, "mock neck");
    const storefront = await getStorefront(db);
    assert.equal(storefront.feed, "recommendations");
    assert.equal(storefront.empty, false);
    assert.deepEqual(storefront.items.map((entry) => entry.id), [saved.item.id, written.items[0]?.id]);
    const hand = storefront.items.find((entry) => entry.id === saved.item.id);
    const rec = storefront.items.find((entry) => entry.id === written.items[0]?.id);
    assert.equal(hand?.source, "user");
    assert.equal(hand?.user_added, true);
    assert.equal(hand?.price, null);
    assert.equal(rec?.user_added, false);
    assert.equal(rec?.price, null);
    assert.equal(rec?.stock, null);
    assert.equal(rec?.reviews, null);
    assert.equal(rec?.rating, null);
    assert.deepEqual(rec?.buyable, { ok: false, reason: "availability_unknown" });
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
    const written = await addRecommendations(db, {
      items: [recommendation({ url: "https://shop.example/vest", title: "Alpine vest" })],
    });
    const saved = written.items[0];
    assert.ok(saved);
    await dismissItem(db, { item_id: saved.id, reason: "too fuzzy for everyday", reasons: ["Too trendy"] });
    const storefront = await getStorefront(db);
    assert.equal(storefront.empty, true);
    assert.equal(storefront.items.length, 0);
    const feedback = await listFeedback(db);
    assert.equal(feedback.events.some((event) => event.action === "dismiss" && event.item_id === saved.id), true);
    await saveItem(db, { url: "https://shop.example/vest", title: "Alpine vest" });
    const listed = await listSaved(db);
    assert.equal(listed.items[0]?.id, saved.id);
    assert.equal(listed.items[0]?.dismissed, true);
    assert.equal(listed.items[0]?.dismissal_reason, "too fuzzy for everyday");

    const purchase = await recordPurchase(db, { item_id: saved.id, note: "Bought on the retailer site" });
    assert.equal(purchase.kind, "approval");
    assert.equal(purchase.order_placed, false);
    assert.equal(purchase.payment_captured, false);
    assert.equal("payment_intent" in purchase, false);

    const closet = await addClosetItem(db, {
      title: "Alpine vest",
      url: "https://shop.example/vest",
      item_id: saved.id,
      purchase_record_id: purchase.id,
      note: "owned",
    });
    assert.equal(closet.purchase_record_id, purchase.id);
  });

  it("does not show one person's items to another", async () => {
    const database = createMemoryDatabase();
    await addRecommendations(database.forUser(USER_A), {
      items: [recommendation({ url: "https://shop.example/a", title: "Only A" })],
    });
    const other = await getStorefront(database.forUser(USER_B));
    assert.equal(other.empty, true);
    assert.deepEqual(other.items, []);
    assert.deepEqual((await listFeedback(database.forUser(USER_B))).events, []);
    await assert.rejects(() => dismissItem(database.forUser(USER_B), { url: "https://shop.example/a", reason: "no" }));
  });
});

describe("recommendations and feedback", () => {
  it("stores a confirmed availability snapshot and clears it when the next pick omits it", async () => {
    const db = createMemoryDatabase().forUser(USER_A);
    const confirmedAt = "2026-11-25T01:30:00.000Z";
    const written = await addRecommendations(db, {
      items: [{
        ...recommendation({ url: "https://shop.example/tee", title: "Cobalt tee" }),
        available_size: "M",
        available_color: "Cobalt",
        availability_confirmed_at: confirmedAt,
      }],
    });
    assert.equal(written.items[0]?.available_size, "M");
    assert.equal(written.items[0]?.available_color, "Cobalt");
    assert.equal(written.items[0]?.availability_confirmed_at, confirmedAt);
    const shown = (await getStorefront(db)).items.find((item) => item.url === "https://shop.example/tee");
    assert.equal(shown?.available_size, "M");
    assert.equal(shown?.available_color, "Cobalt");
    assert.equal(shown?.availability_confirmed_at, confirmedAt);
    assert.equal(shown?.buyable.ok, false);

    const again = await addRecommendations(db, {
      items: [recommendation({ url: "https://shop.example/tee", title: "Cobalt tee" })],
    });
    assert.equal(again.items[0]?.id, written.items[0]?.id);
    assert.equal(again.items[0]?.available_size, null);
    assert.equal(again.items[0]?.available_color, null);
    assert.equal(again.items[0]?.availability_confirmed_at, null);
    const cleared = (await db.findItemByUrl("https://shop.example/tee"));
    assert.equal(cleared?.available_size, null);
    assert.equal(cleared?.available_color, null);
    assert.equal(cleared?.availability_confirmed_at, null);
  });

  it("stores Accessories and a subcategory on recommendations and saved items", async () => {
    const db = createMemoryDatabase().forUser(USER_A);
    const written = await addRecommendations(db, {
      items: [{
        ...recommendation({ url: "https://shop.example/hat", title: "Cap" }),
        category: "Accessories",
        subcategory: "Hats",
      }],
    });
    assert.equal(written.items[0]?.category, "Accessories");
    assert.equal(written.items[0]?.subcategory, "Hats");
    const saved = await saveItem(db, {
      url: "https://shop.example/belt",
      title: "Belt",
      category: "Accessories",
      subcategory: "Belts",
    });
    assert.equal(saved.item.category, "Accessories");
    assert.equal(saved.item.subcategory, "Belts");
    const again = await addRecommendations(db, {
      items: [{
        ...recommendation({ url: "https://shop.example/hat", title: "Cap" }),
        category: "Accessories",
      }],
    });
    assert.equal(again.items[0]?.subcategory, "Hats");
    const denim = await addRecommendations(db, {
      items: [{
        ...recommendation({ url: "https://shop.example/jean", title: "Loose jean" }),
        category: "JEANS",
        subcategory: "wide leg",
      }],
    });
    assert.equal(denim.items[0]?.category, "Jeans");
    assert.equal(denim.items[0]?.subcategory, "Wide Leg");
    const retag = await addRecommendations(db, {
      items: [{
        ...recommendation({ url: "https://shop.example/jean", title: "Loose jean" }),
        category: "Jeans",
        subcategory: "bootcut",
      }],
    });
    assert.equal(retag.items[0]?.id, denim.items[0]?.id);
    assert.equal(retag.items[0]?.subcategory, "Bootcut");
  });

  it("shows a piece the person added and does not let a recommendation overwrite it", async () => {
    const db = createMemoryDatabase().forUser(USER_A);
    const added = await db.insertItem({
      url: "https://shop.example/mine",
      title: "My jean",
      price: null,
      image_url: null,
      brand_name: "Mine",
      category: "Jeans",
      subcategory: "Bootcut",
    });
    const store = await getStorefront(db);
    const mine = store.items.find((item) => item.id === added.id);
    assert.equal(mine?.source, "user");
    assert.equal(mine?.user_added, true);
    assert.equal(mine?.title, "My jean");
    assert.equal(mine?.category, "Jeans");
    const again = await addRecommendations(db, {
      items: [{
        ...recommendation({ url: "https://shop.example/mine", title: "Bot jean" }),
        category: "Jeans",
        subcategory: "Skinny",
      }],
    });
    assert.equal(again.items[0]?.id, added.id);
    assert.equal(again.items[0]?.source, "user");
    assert.equal(again.items[0]?.title, "My jean");
    assert.equal(again.items[0]?.subcategory, "Bootcut");
    assert.equal(again.items[0]?.why_picked, null);
    const after = await getStorefront(db);
    const still = after.items.find((item) => item.url === "https://shop.example/mine");
    assert.equal(still?.source, "user");
    assert.equal(still?.user_added, true);
    assert.equal(still?.title, "My jean");
    assert.equal(still?.subcategory, "Bootcut");
  });

  it("keeps the same item id when the bot writes the url again and hides cleared rows", async () => {
    const db = createMemoryDatabase().forUser(USER_A);
    const first = await addRecommendations(db, { items: [recommendation()] });
    const second = await addRecommendations(db, {
      items: [recommendation({ title: "Cobalt mock neck, updated" })],
    });
    assert.equal(second.items[0]?.id, first.items[0]?.id);
    assert.equal(second.items[0]?.title, "Cobalt mock neck, updated");
    assert.equal((await db.listItems()).length, 1);

    const cleared = await clearRecommendations(db);
    assert.equal(cleared.cleared, 1);
    const storefront = await getStorefront(db);
    assert.equal(storefront.empty, true);
    assert.equal(storefront.items.length, 0);
    const again = await addRecommendations(db, { items: [recommendation()] });
    assert.equal(again.items[0]?.id, first.items[0]?.id);
    assert.equal((await getStorefront(db)).items[0]?.id, first.items[0]?.id);
  });

  it("shows a pending scan on the storefront and clears it when picks are written", async () => {
    const db = createMemoryDatabase().forUser(USER_A);
    const requested = {
      requested_at: "2026-11-23T05:00:00.000Z",
      count: 3,
      category: "Dresses",
      max_price: 80,
      stores: ["Vuori"],
      note: "A blue knit",
    };
    await db.savePendingScan(requested);
    const before = await getStorefront(db);
    assert.deepEqual(before.pending_scan, requested);
    await addRecommendations(db, { items: [recommendation()] });
    const after = await getStorefront(db);
    assert.equal(after.pending_scan, null);
    assert.equal(after.items.length, 1);
  });

  it("returns only newer reactions and groups reasons for the next round", async () => {
    const db = createMemoryDatabase().forUser(USER_A);
    const written = await addRecommendations(db, {
      items: [recommendation({ price: { amount: "48.00", currency: "USD" } })],
    });
    const itemId = written.items[0]?.id;
    assert.ok(itemId);
    await saveItem(db, { url: "https://shop.example/tee", title: "Cobalt mock neck", brand_name: "Vuori" });
    await dismissItem(db, {
      item_id: itemId,
      reason: "Too expensive for this piece",
      reasons: ["Too expensive"],
      note: "Not at 48",
    });
    const feedback = await listFeedback(db);
    assert.deepEqual(
      feedback.events.map((event) => event.action),
      ["save", "dismiss"],
    );
    assert.equal(feedback.events[1]?.item_id, itemId);
    assert.deepEqual(feedback.events[1]?.reasons, ["Too expensive"]);
    assert.equal(feedback.events[1]?.note, "Not at 48");
    assert.equal(feedback.events[1]?.brand_name, "Vuori");
    assert.equal(feedback.events[1]?.category, "Tops");
    assert.equal(feedback.has_more, false);
    const next = await listFeedback(db, feedback.cursor ?? undefined);
    assert.deepEqual(next.events, []);

    const taste = await getTasteSummary(db);
    assert.equal(taste.learned.brands[0]?.brand, "Vuori");
    assert.equal(taste.learned.brands[0]?.signals.includes("Too expensive"), true);
    assert.equal(taste.learned.categories[0]?.category, "Tops");
    assert.equal(taste.learned.prices[0]?.price, "48.00 USD");
  });

  it("puts a typed save reason on the saved row and keeps an older love note", async () => {
    const db = createMemoryDatabase().forUser(USER_A);
    const saved = await saveItem(db, { url: "https://shop.example/tee", title: "Cobalt tee" });
    await db.insertFeedback({
      item_id: saved.item.id,
      action: "save",
      reason: "The blue.",
      note: "The blue.",
      reasons: ["Color"],
    });
    await db.insertFeedback({
      item_id: saved.item.id,
      action: "like",
      reason: "",
      note: "The waist is easy.",
      reasons: [],
    });
    const page = await listFeedback(db);
    const typed = page.events.find((event) => event.action === "save" && event.reason.includes("The blue."));
    assert.ok(typed);
    assert.match(typed.reason, /The waist is easy/);
    const like = page.events.find((event) => event.action === "like");
    assert.equal(like?.reason, "The waist is easy.");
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
