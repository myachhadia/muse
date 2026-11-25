import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { inferSubcategory } from "../src/categories.ts";
import { createMemoryDatabase } from "../src/memory-db.ts";
import { addRecommendations, getStorefront } from "../src/tools.ts";

const USER = "11111111-1111-4111-8111-111111111111";

function recommendation(title: string, category: string, subcategory?: string) {
  return {
    url: "https://shop.example/" + encodeURIComponent(title),
    title,
    category,
    subcategory,
    why_picked: "The cut.",
    source: "nightly",
    price: null,
    image_url: "https://cdn.example/tee.jpg",
  };
}

describe("subcategory inference", () => {
  it("maps realistic outerwear titles and lets an explicit subcategory win", () => {
    assert.equal(inferSubcategory("Outerwear", "The Row black puffer fleece jacket"), "Jackets");
    assert.equal(inferSubcategory("Outerwear", "Oversized puffer jacket"), "Jackets");
    assert.equal(inferSubcategory("Outerwear", "Wool blazer"), "Blazers");
    assert.equal(inferSubcategory("Outerwear", "Cropped puffer vest"), "Vests");
    assert.equal(inferSubcategory("Outerwear", "Wool trench coat"), "Coats");
    assert.equal(inferSubcategory("Jeans", "High rise boot cut jean"), "Bootcut");
    assert.equal(inferSubcategory("Jeans", "Flared hem denim"), "Flare");
    assert.equal(inferSubcategory("Dresses", "Silk midi dress"), "Midi");
    assert.equal(inferSubcategory("Tops", "Baby tee"), "T-Shirts");
    assert.equal(inferSubcategory("Sweaters & Knits", "Cashmere cardigan"), "Cardigans");
    assert.equal(inferSubcategory("Activewear", "Everyday sports bra"), "Sports Bras");
    assert.equal(inferSubcategory("Activewear", "Airlift legging"), "Leggings");
    assert.equal(inferSubcategory("Outerwear", "Mystery layer"), null);
  });

  it("fills an omitted subcategory on write and keeps a bot-sent label", async () => {
    const db = createMemoryDatabase().forUser(USER);
    const inferred = await addRecommendations(db, {
      items: [recommendation("Cropped puffer vest", "Outerwear")],
    });
    assert.equal(inferred.items[0]?.subcategory, "Vests");
    assert.equal(inferred.items[0]?.source, "bot");
    const explicit = await addRecommendations(db, {
      items: [{ ...recommendation("Wool blazer", "Outerwear", "Jackets"), url: "https://shop.example/blazer" }],
    });
    assert.equal(explicit.items[0]?.subcategory, "Jackets");
    const kept = await addRecommendations(db, {
      items: [recommendation("Cropped puffer vest", "Outerwear")],
    });
    assert.equal(kept.rejected[0]?.code, "duplicate");
    assert.equal((await db.findItemByUrl(inferred.items[0]?.url ?? ""))?.subcategory, "Vests");
    const added = await db.insertItem({
      url: "https://shop.example/mine-vest",
      title: "Cropped puffer vest",
      price: null,
      image_url: null,
      brand_name: null,
      category: "Outerwear",
      subcategory: null,
    });
    const untouched = await addRecommendations(db, {
      items: [{ ...recommendation("Ignored title", "Jeans"), url: "https://shop.example/mine-vest" }],
    });
    assert.equal(untouched.items.length, 0);
    assert.equal(untouched.rejected[0]?.code, "duplicate");
    assert.equal((await db.findItemById(added.id))?.source, "user");
    assert.equal((await db.findItemById(added.id))?.subcategory, null);
    assert.equal((await db.findItemById(added.id))?.category, "Outerwear");
    const store = await getStorefront(db);
    assert.equal(store.items.some((item) => item.id === added.id && item.user_added === true), true);
  });
});
