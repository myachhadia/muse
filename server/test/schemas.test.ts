import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  closetItemSchema,
  dismissItemSchema,
  recordPurchaseSchema,
  saveItemSchema,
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
  });
});
