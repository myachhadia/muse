import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createMemoryDatabase } from "../src/memory-db.ts";
import { addRecommendations, dismissItem, getTasteSummary, listFeedback, saveItem, updateTasteSummary } from "../src/tools.ts";

const USER = "11111111-1111-4111-8111-111111111111";
const GRANT_A = "grant-a";
const GRANT_B = "grant-b";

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
    available_color: "Cobalt",
  };
}

describe("structured reactions", () => {
  it("marks the picker's own miss, leaves a skipped reason empty, and lets the other agent see it", async () => {
    const database = createMemoryDatabase();
    const picker = database.forUser(USER, { clientId: "https://chatgpt.com", name: "ChatGPT", grantId: GRANT_A });
    const other = database.forUser(USER, { clientId: "https://claude.ai", name: "Claude", grantId: GRANT_B });
    await picker.saveConnectionSettings(GRANT_A, { label: "Work ChatGPT", agent_name: "ChatGPT" });
    await other.saveConnectionSettings(GRANT_B, { label: "Home Claude", agent_name: "Claude" });

    const written = await addRecommendations(picker, { items: [pick("https://shop.example/tee")] });
    const itemId = written.items[0]?.id;
    assert.ok(itemId);
    await dismissItem(picker, { item_id: itemId, reason: "No reason given" });
    await dismissItem(picker, {
      item_id: itemId,
      reason: "Too cropped",
      note: "The hem is too short.",
    });

    const own = await listFeedback(picker, { unreadOnly: false });
    const skipped = own.events.find((event) => event.reason === "No reason given");
    const told = own.events.find((event) => event.note === "The hem is too short.");
    assert.equal(skipped?.reaction, "dismissed");
    assert.equal(skipped?.reason_text, null);
    assert.equal(skipped?.picked_by_you, true);
    assert.equal(skipped?.picked_by_label, null);
    assert.equal(skipped?.your_pick_note, "The color is one she wears.");
    assert.equal(told?.reason_text, "The hem is too short.");
    assert.equal(told?.item?.brand, "Vuori");
    assert.equal(told?.item?.retailer, "shop.example");
    assert.equal(told?.item?.currency, "USD");
    assert.deepEqual(told?.item?.colors, ["Cobalt"]);
    assert.ok(told && skipped && told.reacted_at >= skipped.reacted_at);

    const seen = await listFeedback(other, { unreadOnly: false });
    const theirs = seen.events.find((event) => event.note === "The hem is too short.");
    assert.ok(theirs);
    assert.equal(theirs?.picked_by_you, false);
    assert.equal(theirs?.picked_by_label, "Work ChatGPT");
    assert.equal(theirs?.your_pick_note, null);
    assert.equal(theirs?.reason_text, "The hem is too short.");
  });

  it("labels a piece the person added as You and keeps their own words beside the agent summary", async () => {
    const db = createMemoryDatabase().forUser(USER, { clientId: "https://chatgpt.com", name: "ChatGPT", grantId: GRANT_A });
    await saveItem(db, { url: "https://shop.example/mine", title: "My jean", brand_name: "Mine", category: "Jeans" });
    const feedback = await listFeedback(db, { unreadOnly: false });
    const saved = feedback.events.find((event) => event.action === "save");
    assert.equal(saved?.reaction, "saved");
    assert.equal(saved?.reason_text, null);
    assert.equal(saved?.picked_by_you, false);
    assert.equal(saved?.picked_by_label, "You");

    await db.saveOwnWords("Quiet color and a straight leg");
    const updated = await updateTasteSummary(db, "The agent wrote this.");
    assert.equal(updated.summary, "The agent wrote this.");
    assert.equal(updated.own_words, "Quiet color and a straight leg");
    assert.equal((await getTasteSummary(db)).own_words, "Quiet color and a straight leg");
  });
});
