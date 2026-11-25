import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createMemoryDatabase } from "../src/memory-db.ts";
import { addRecommendations, getStorefront, listFeedback, markFeedbackLearned, saveItem } from "../src/tools.ts";
import type { AddRecommendationsInput } from "../src/schemas.ts";

const USER_A = "11111111-1111-4111-8111-111111111111";
const USER_B = "22222222-2222-4222-8222-222222222222";

function recommendation(url: string, title: string) {
  return {
    url,
    title,
    brand: "Vuori",
    category: "Tops",
    why_picked: "The color.",
    source: "nightly",
    image_url: "https://cdn.example/front.jpg",
    image_urls: [
      "https://cdn.example/side.jpg",
      "https://cdn.example/front.jpg",
      "http://cdn.example/skip.jpg",
      "https://cdn.example/back.jpg",
    ],
  };
}

describe("feedback reads", () => {
  it("marks only the owner's unread reactions once and hides them from unread_only", async () => {
    const database = createMemoryDatabase();
    const a = database.forUser(USER_A);
    const b = database.forUser(USER_B);
    const written = await addRecommendations(a, {
      items: [recommendation("https://shop.example/tee", "Cobalt tee")],
    });
    const item = written.items[0];
    assert.ok(item);
    assert.equal(item.image_url, "https://cdn.example/front.jpg");
    assert.deepEqual(item.image_urls, [
      "https://cdn.example/front.jpg",
      "https://cdn.example/side.jpg",
      "https://cdn.example/back.jpg",
    ]);
    await saveItem(a, { url: "https://shop.example/tee", title: "Cobalt tee" });
    await saveItem(b, { url: "https://shop.example/other", title: "Other tee" });
    const unread = await listFeedback(a, { unreadOnly: true });
    assert.equal(unread.events.length, 1);
    const eventId = unread.events[0]?.id;
    assert.ok(eventId);

    const learned = await markFeedbackLearned(a, { ids: [eventId, "22222222-2222-4222-8222-222222222222"] });
    assert.equal(learned.marked, 1);
    assert.deepEqual(learned.event_ids, [eventId]);
    const readAt = (await a.listFeedbackEvents(null)).find((event) => event.id === eventId)?.agent_read_at;
    assert.ok(readAt);

    const again = await markFeedbackLearned(a, { ids: [eventId] });
    assert.equal(again.marked, 0);
    assert.equal(again.learned_at, null);
    assert.equal((await a.listFeedbackEvents(null)).find((event) => event.id === eventId)?.agent_read_at, readAt);
    assert.equal((await a.latestLearningBatch())?.event_count, 1);

    const stolen = await markFeedbackLearned(b, { ids: [eventId] });
    assert.equal(stolen.marked, 0);
    assert.equal(await b.latestLearningBatch(), null);

    const hidden = await listFeedback(a, { unreadOnly: true });
    assert.equal(hidden.events.length, 0);
    const all = await listFeedback(a);
    assert.equal(all.events.length, 1);

    await saveItem(a, { url: "https://shop.example/later", title: "Later tee" });
    const until = new Date(Date.now() - 60_000).toISOString();
    const skipped = await markFeedbackLearned(a, { until });
    assert.equal(skipped.marked, 0);
    const picked = await markFeedbackLearned(a, { until: new Date(Date.now() + 60_000).toISOString() });
    assert.equal(picked.marked, 1);
    assert.equal((await listFeedback(a, { unreadOnly: true })).events.length, 0);
  });

  it("returns a reason edited after the since cursor", async () => {
    const database = createMemoryDatabase();
    const a = database.forUser(USER_A);
    await addRecommendations(a, {
      items: [recommendation("https://shop.example/edit", "Boxy tee")],
    });
    await saveItem(a, { url: "https://shop.example/edit", title: "Boxy tee" });
    const first = await listFeedback(a, { unreadOnly: false });
    const event = first.events[0];
    assert.ok(event);
    const since = event.created_at;
    const edited = await a.updateFeedbackReason(event.id, "The color is enough.");
    assert.equal(edited.reason, "The color is enough.");
    assert.equal(edited.agent_read_at, null);
    assert.ok(edited.updated_at && edited.updated_at > since);
    const next = await listFeedback(a, { since, unreadOnly: false });
    const found = next.events.find((row) => row.id === event.id);
    assert.equal(found?.reason, "The color is enough.");
    assert.equal(found?.updated_at, edited.updated_at);
  });

  it("returns a context note with no item and counts it when marked learned", async () => {
    const db = createMemoryDatabase().forUser(USER_A);
    const event = await db.insertFeedback({
      item_id: null,
      action: "context",
      reason: "",
      note: "No more crop tops",
      reasons: [],
    });
    const unread = await listFeedback(db, { unreadOnly: true });
    assert.equal(unread.events.length, 1);
    assert.equal(unread.events[0]?.kind, "context");
    assert.equal(unread.events[0]?.item, null);
    assert.equal(unread.events[0]?.item_id, null);
    assert.equal(unread.events[0]?.note, "No more crop tops");
    const learned = await markFeedbackLearned(db, { ids: [event.id] });
    assert.equal(learned.marked, 1);
    assert.deepEqual(learned.item_ids, []);
    assert.equal((await listFeedback(db, { unreadOnly: true })).events.length, 0);
  });

  it("keeps unread feedback separate per agent and stamps the grant, not the tool input", async () => {
    const database = createMemoryDatabase();
    const grokId = "https://grok.example/oauth/client";
    const claudeId = "https://claude.example/oauth/client";
    const grok = database.forUser(USER_A, { clientId: grokId, name: "Grok Bot" });
    const claude = database.forUser(USER_A, { clientId: claudeId, name: "Claude" });
    const payload = {
      items: [{
        ...recommendation("https://shop.example/agent", "Cobalt tee"),
        agent_client_id: "https://evil.example/client",
        agent_name: "Evil",
      }],
    };
    const written = await addRecommendations(grok, payload as AddRecommendationsInput);
    const item = written.items[0];
    assert.ok(item);
    assert.equal(item.source, "bot");
    assert.equal(item.recommendation_source, "nightly");
    assert.equal(item.agent_client_id, grokId);
    assert.equal(item.agent_name, "Grok Bot");
    assert.notEqual(item.agent_client_id, "https://evil.example/client");
    const store = await getStorefront(grok);
    assert.equal(store.items[0]?.agent_name, "Grok Bot");

    await saveItem(grok, { url: "https://shop.example/agent", title: "Cobalt tee" });
    assert.equal((await listFeedback(grok, { unreadOnly: true })).events.length, 1);
    assert.equal((await listFeedback(claude, { unreadOnly: true })).events.length, 1);
    const eventId = (await listFeedback(grok, { unreadOnly: true })).events[0]?.id;
    assert.ok(eventId);
    const learned = await markFeedbackLearned(grok, { ids: [eventId] });
    assert.equal(learned.marked, 1);
    assert.equal((await listFeedback(grok, { unreadOnly: true })).events.length, 0);
    assert.equal((await listFeedback(claude, { unreadOnly: true })).events.length, 1);
    const readAt = (await grok.listFeedbackEvents(null)).find((event) => event.id === eventId)?.agent_read_at;
    assert.ok(readAt);

    const edited = await grok.updateFeedbackReason(eventId, "The color is enough.");
    assert.equal(edited.agent_read_at, null);
    assert.equal((await listFeedback(grok, { unreadOnly: true })).events.length, 1);
    assert.equal((await listFeedback(claude, { unreadOnly: true })).events.length, 1);
  });
});
