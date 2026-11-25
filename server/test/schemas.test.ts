import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  addRecommendationsSchema,
  closetItemSchema,
  dismissItemSchema,
  listFeedbackSchema,
  markFeedbackLearnedSchema,
  recordPurchaseSchema,
  saveItemSchema,
  storefrontSchema,
  tasteSummarySchema,
} from "../src/schemas.ts";
import { toolDescriptions, WRITE_TOOLS } from "../src/mcp.ts";

describe("tool input schemas", () => {
  it("accepts a user-added item and rejects a missing or non-http url", () => {
    assert.equal(saveItemSchema.safeParse({ url: "https://shop.example/tee", title: "Tee" }).success, true);
    const parsed = saveItemSchema.safeParse({ url: "https://shop.example/tee", title: "Tee" });
    assert.equal(parsed.success && parsed.data.price, undefined);
    assert.equal(saveItemSchema.safeParse({ url: "javascript:alert(1)", title: "Tee" }).success, false);
    assert.equal(saveItemSchema.safeParse({ url: "https://shop.example/tee", title: "Tee", price: null }).success, true);
    assert.equal(
      saveItemSchema.safeParse({
        url: "https://shop.example/tee",
        title: "Tee",
        price: { amount: "48.00", currency: "usd" },
      }).success,
      false,
    );
  });

  it("requires a dismissal reason and a purchase target", () => {
    assert.equal(dismissItemSchema.safeParse({ item_id: crypto.randomUUID(), reason: "too expensive for this piece" }).success, true);
    assert.equal(dismissItemSchema.safeParse({ item_id: crypto.randomUUID(), reason: "  " }).success, false);
    assert.equal(recordPurchaseSchema.safeParse({ note: "paid at the shop" }).success, false);
    assert.equal(recordPurchaseSchema.safeParse({ url: "https://shop.example/tee", title: "Tee", note: "" }).success, true);
  });

  it("lets a closet item stand alone", () => {
    assert.equal(closetItemSchema.safeParse({ title: "Old denim" }).success, true);
    assert.equal(tasteSummarySchema.safeParse({ summary: "" }).success, true);
  });

  it("describes the purchase tool as a note, and marks writes", () => {
    assert.match(toolDescriptions.record_purchase, /does not place an order/);
    assert.match(toolDescriptions.record_purchase, /payment/);
    assert.match(toolDescriptions.save_item, /unknown/);
    assert.match(toolDescriptions.get_storefront, /not a purchase/);
    assert.equal(WRITE_TOOLS.has("record_purchase"), true);
    assert.equal(WRITE_TOOLS.has("get_storefront"), false);
    assert.equal(WRITE_TOOLS.has("list_saved"), false);
    assert.equal(WRITE_TOOLS.has("add_recommendations"), true);
    assert.equal(WRITE_TOOLS.has("clear_recommendations"), true);
    assert.equal(WRITE_TOOLS.has("list_feedback"), false);
    assert.equal(WRITE_TOOLS.has("mark_feedback_learned"), true);
  });

  it("types recommendation batches and the feedback cursor", () => {
    const parsed = addRecommendationsSchema.safeParse({
      items: [{
        url: "https://shop.example/tee",
        title: "Tee",
        brand: "Vuori",
        category: "Tops",
        why_picked: "The color.",
        source: "nightly",
      }],
    });
    assert.equal(parsed.success, true);
    assert.equal(addRecommendationsSchema.safeParse({ items: [] }).success, false);
    assert.equal(addRecommendationsSchema.safeParse({
      items: [{ url: "https://shop.example/tee", title: "Tee", category: "Tops", why_picked: "Because.", source: "nightly", price: null }],
    }).success, true);
    assert.equal(listFeedbackSchema.safeParse({}).success, true);
    assert.equal(listFeedbackSchema.safeParse({ since: "2026-11-20T00:00:00Z" }).success, true);
    assert.equal(listFeedbackSchema.safeParse({ since: "yesterday" }).success, false);
    assert.match(toolDescriptions.add_recommendations, /same item id/);
    assert.match(toolDescriptions.add_recommendations, /Accessories/);
    assert.match(toolDescriptions.add_recommendations, /Jeans: Skinny, Straight, Bootcut, Flare, Wide Leg, Mom, Baggy, Other/);
    assert.match(toolDescriptions.add_recommendations, /Accessories: Hats, Bags, Belts, Other/);
    assert.match(toolDescriptions.add_recommendations, /stored as Other/);
    assert.match(toolDescriptions.save_item, /Accessories: Hats, Bags, Belts, Other/);
    assert.equal(addRecommendationsSchema.safeParse({
      items: [{
        url: "https://shop.example/hat",
        title: "Hat",
        category: "Accessories",
        subcategory: "Hats",
        why_picked: "The brim.",
        source: "nightly",
      }],
    }).success, true);
    assert.equal(saveItemSchema.safeParse({
      url: "https://shop.example/belt",
      title: "Belt",
      category: "Accessories",
      subcategory: "Belts",
    }).success, true);
    assert.match(toolDescriptions.add_recommendations, /image_urls/);
    assert.match(toolDescriptions.save_item, /image_urls/);
    assert.match(toolDescriptions.list_feedback, /since/);
    assert.match(toolDescriptions.list_feedback, /unread_only/);
    assert.match(toolDescriptions.list_feedback, /mark_feedback_learned/);
    assert.match(toolDescriptions.list_feedback, /does not mean an order was placed/);
    assert.match(toolDescriptions.mark_feedback_learned, /does not write an empty batch/);
    assert.equal(markFeedbackLearnedSchema.safeParse({}).success, false);
    assert.equal(markFeedbackLearnedSchema.safeParse({ until: "2026-11-21T00:00:00Z" }).success, true);
    assert.equal(addRecommendationsSchema.safeParse({
      items: [{
        url: "https://shop.example/tee",
        title: "Tee",
        category: "Tops",
        why_picked: "Because.",
        source: "nightly",
        image_urls: ["http://cdn.example/a.jpg"],
      }],
    }).success, false);
    assert.equal(addRecommendationsSchema.safeParse({
      items: [{
        url: "https://shop.example/tee",
        title: "Tee",
        category: "Tops",
        why_picked: "Because.",
        source: "nightly",
        image_urls: Array.from({ length: 9 }, (_, index) => `https://cdn.example/${index}.jpg`),
      }],
    }).success, false);
    assert.match(toolDescriptions.get_storefront, /no shared catalog/i);
    assert.match(toolDescriptions.get_storefront, /user_added true/);
    assert.match(toolDescriptions.get_storefront, /strong like/);
    assert.match(toolDescriptions.add_recommendations, /Do not set source to bot/);
    assert.match(toolDescriptions.list_feedback, /user_added true/);
    assert.match(toolDescriptions.get_storefront, /newest 120/);
    assert.match(toolDescriptions.get_storefront, /500 bot recommendations/);
    assert.match(toolDescriptions.add_recommendations, /1 to 25/);
    assert.match(toolDescriptions.add_recommendations, /at most 500 bot recommendations/);
    assert.match(toolDescriptions.add_recommendations, /never removed/);
    assert.match(toolDescriptions.add_recommendations, /denim, jean, and jeans are stored as Jeans/);
    const denim = addRecommendationsSchema.safeParse({
      items: [{
        url: "https://shop.example/jean",
        title: "Loose jean",
        category: " denim ",
        subcategory: "straight",
        why_picked: "The wash.",
        source: "nightly",
      }],
    });
    assert.equal(denim.success, true);
    assert.equal(denim.success && denim.data.items[0]?.category, "Jeans");
    assert.equal(denim.success && denim.data.items[0]?.subcategory, "Straight");
    const bootcut = addRecommendationsSchema.safeParse({
      items: [{
        url: "https://shop.example/boot",
        title: "Boot jean",
        category: "Jeans",
        subcategory: "boot cut",
        why_picked: "The hem.",
        source: "nightly",
      }],
    });
    assert.equal(bootcut.success && bootcut.data.items[0]?.subcategory, "Bootcut");
    const flared = addRecommendationsSchema.safeParse({
      items: [{
        url: "https://shop.example/flare",
        title: "Flare jean",
        category: "Jeans",
        subcategory: "flared",
        why_picked: "The leg.",
        source: "nightly",
      }],
    });
    assert.equal(flared.success && flared.data.items[0]?.subcategory, "Flare");
    const unknownCut = addRecommendationsSchema.safeParse({
      items: [{
        url: "https://shop.example/odd",
        title: "Odd jean",
        category: "Jeans",
        subcategory: "barrel",
        why_picked: "The shape.",
        source: "nightly",
      }],
    });
    assert.equal(unknownCut.success && unknownCut.data.items[0]?.subcategory, "Other");
    const omitted = addRecommendationsSchema.safeParse({
      items: [{
        url: "https://shop.example/plain",
        title: "Plain jean",
        category: "Jeans",
        why_picked: "The wash.",
        source: "nightly",
      }],
    });
    assert.equal(omitted.success && omitted.data.items[0]?.subcategory, undefined);
    const knits = addRecommendationsSchema.safeParse({
      items: [{
        url: "https://shop.example/knit",
        title: "Knit",
        category: "Sweaters and Knits",
        why_picked: "The stitch.",
        source: "nightly",
      }],
    });
    assert.equal(knits.success && knits.data.items[0]?.category, "Sweaters & Knits");
    assert.equal(addRecommendationsSchema.safeParse({
      items: [{
        url: "https://shop.example/nope",
        title: "Nope",
        category: "Not a rack",
        why_picked: "No.",
        source: "nightly",
      }],
    }).success, false);
    assert.equal(storefrontSchema.safeParse({ limit: 120 }).success, true);
    assert.equal(storefrontSchema.safeParse({ limit: 121 }).success, false);
    assert.equal(storefrontSchema.safeParse({}).success, true);
    assert.match(toolDescriptions.get_taste_summary, /brand, category, and price/);
    assert.match(toolDescriptions.get_taste_summary, /one or two sentences/);
    assert.match(toolDescriptions.get_taste_summary, /first_name/);
    assert.match(toolDescriptions.list_feedback, /reason_text/);
    assert.match(toolDescriptions.list_feedback, /picked_by_you/);
    assert.match(toolDescriptions.list_feedback, /weigh reason_text most/);
    assert.match(toolDescriptions.update_taste_summary, /what you consider when picking/);
    assert.match(toolDescriptions.clear_recommendations, /expired/);
  });

  it("accepts a confirmed availability snapshot and rejects an oversize one", () => {
    const base = {
      url: "https://shop.example/tee",
      title: "Tee",
      category: "Tops",
      why_picked: "Because.",
      source: "nightly",
    };
    const omitted = addRecommendationsSchema.safeParse({ items: [base] });
    assert.equal(omitted.success, true);
    assert.equal(omitted.success && omitted.data.items[0]?.available_size, undefined);
    assert.equal(omitted.success && omitted.data.items[0]?.available_color, undefined);
    assert.equal(omitted.success && omitted.data.items[0]?.availability_confirmed_at, undefined);

    const accepted = addRecommendationsSchema.safeParse({
      items: [{
        ...base,
        available_size: "  M  ",
        available_color: " Cobalt ",
        availability_confirmed_at: "2026-11-25T01:30:00Z",
      }],
    });
    assert.equal(accepted.success, true);
    assert.equal(accepted.success && accepted.data.items[0]?.available_size, "M");
    assert.equal(accepted.success && accepted.data.items[0]?.available_color, "Cobalt");
    assert.equal(accepted.success && accepted.data.items[0]?.availability_confirmed_at, "2026-11-25T01:30:00Z");

    const exact = addRecommendationsSchema.safeParse({
      items: [{
        ...base,
        available_size: "S".repeat(40),
        available_color: "C".repeat(80),
        availability_confirmed_at: null,
      }],
    });
    assert.equal(exact.success, true);

    const cleared = addRecommendationsSchema.safeParse({
      items: [{ ...base, available_size: null, available_color: null, availability_confirmed_at: null }],
    });
    assert.equal(cleared.success, true);
    assert.equal(cleared.success && cleared.data.items[0]?.available_size, null);
    assert.equal(addRecommendationsSchema.safeParse({ items: [{ ...base, available_size: "S".repeat(41) }] }).success, false);
    assert.equal(addRecommendationsSchema.safeParse({ items: [{ ...base, available_color: "C".repeat(81) }] }).success, false);
    assert.equal(addRecommendationsSchema.safeParse({ items: [{ ...base, availability_confirmed_at: "yesterday" }] }).success, false);

    assert.match(toolDescriptions.add_recommendations, /available_size/);
    assert.match(toolDescriptions.add_recommendations, /available_color/);
    assert.match(toolDescriptions.add_recommendations, /availability_confirmed_at/);
    assert.match(toolDescriptions.add_recommendations, /Never guess/);
    assert.match(toolDescriptions.add_recommendations, /at that moment/);
    const skill = readFileSync(new URL("../../plugin/skills/curate-storefront/SKILL.md", import.meta.url), "utf8");
    assert.match(skill, /available_size/);
    assert.match(skill, /available_color/);
    assert.match(skill, /availability_confirmed_at/);
    assert.match(skill, /Never guess/);
    assert.match(skill, /at that moment/);
  });

  it("tells an agent to add picks itself and drops a forged agent identity", () => {
    assert.match(toolDescriptions.add_recommendations, /the way an agent adds picks/);
    assert.match(toolDescriptions.add_recommendations, /og:image/);
    assert.match(toolDescriptions.add_recommendations, /https image_url/);
    assert.match(toolDescriptions.add_recommendations, /Never invent a price, stock, reviews, a size, or a color/);
    assert.match(toolDescriptions.add_recommendations, /Image fields are URLs only/);
    assert.match(toolDescriptions.save_item, /explicitly says they are adding or saving/);
    assert.match(toolDescriptions.save_item, /Never use this for a pick you chose/);
    assert.equal(WRITE_TOOLS.has("add_closet_item"), false);
    assert.equal("add_closet_item" in toolDescriptions, false);
    assert.match(toolDescriptions.get_rules, /contract_version/);
    assert.match(toolDescriptions.record_purchase, /explicitly asked/);
    assert.match(toolDescriptions.dismiss_item, /explicitly asked/);
    assert.match(toolDescriptions.get_storefront, /agent_name/);
    assert.match(toolDescriptions.list_feedback, /per connected agent/);
    const parsed = addRecommendationsSchema.safeParse({
      items: [{
        url: "https://shop.example/tee",
        title: "Tee",
        category: "Tops",
        why_picked: "The color.",
        source: "nightly",
        agent_client_id: "https://evil.example/client",
        agent_name: "Evil",
      }],
    });
    assert.equal(parsed.success, true);
    if (!parsed.success) return;
    assert.equal("agent_client_id" in parsed.data.items[0], false);
    assert.equal("agent_name" in parsed.data.items[0], false);
  });
});
