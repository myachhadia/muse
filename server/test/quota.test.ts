import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { createMemoryDatabase } from "../src/memory-db.ts";
import { DAILY_LIMIT_MESSAGE, DAILY_RECOMMENDATION_ITEM_LIMIT, DAILY_TOOL_CALL_LIMIT, DailyLimitError, callWithQuota, dailyCapsEnabled } from "../src/quota.ts";
import { createSupabaseDb } from "../src/supabase-db.ts";
import { addRecommendations, getStorefront } from "../src/tools.ts";

const USER_A = "11111111-1111-4111-8111-111111111111";
const USER_B = "22222222-2222-4222-8222-222222222222";

function recommendation(url: string) {
  return {
    url,
    title: "Cobalt mock neck",
    brand: "Vuori",
    price: null,
    image_url: "https://cdn.example/tee.jpg",
    category: "Tops",
    why_picked: "The cobalt is the color she wears.",
    source: "nightly",
  };
}

describe("daily caps", () => {
  it("allows a recommendation under the cap and rejects the one that would pass it without writing", async () => {
    const database = createMemoryDatabase();
    const db = database.forUser(USER_A);
    const first = await callWithQuota(db, "add_recommendations", { items: [recommendation("https://shop.example/one")] }, () =>
      addRecommendations(db, { items: [recommendation("https://shop.example/one")] }),
    );
    assert.equal(first.items.length, 1);
    await db.consumeQuota({ toolCalls: 0, recommendationItems: DAILY_RECOMMENDATION_ITEM_LIMIT - 1 });
    let wrote = false;
    await assert.rejects(
      () =>
        callWithQuota(db, "add_recommendations", { items: [recommendation("https://shop.example/over")] }, async () => {
          wrote = true;
          return addRecommendations(db, { items: [recommendation("https://shop.example/over")] });
        }),
      (error: unknown) => error instanceof DailyLimitError && error.message === DAILY_LIMIT_MESSAGE,
    );
    assert.equal(wrote, false);
    assert.deepEqual((await db.listItems()).map((item) => item.url), ["https://shop.example/one"]);
  });

  it("rejects the tool call that would pass the daily cap and leaves the other account's counter alone", async () => {
    const database = createMemoryDatabase();
    const a = database.forUser(USER_A);
    const b = database.forUser(USER_B);
    const filled = await a.consumeQuota({ toolCalls: DAILY_TOOL_CALL_LIMIT, recommendationItems: 0 });
    assert.equal(filled.allowed, true);
    assert.equal(filled.toolCalls, DAILY_TOOL_CALL_LIMIT);
    await assert.rejects(
      () => callWithQuota(a, "get_storefront", {}, async () => "should not run"),
      (error: unknown) => error instanceof DailyLimitError && error.message === DAILY_LIMIT_MESSAGE,
    );
    const other = await callWithQuota(b, "add_recommendations", { items: [recommendation("https://shop.example/b")] }, () =>
      addRecommendations(b, { items: [recommendation("https://shop.example/b")] }),
    );
    assert.equal(other.items.length, 1);
    assert.equal((await a.listItems()).length, 0);
    assert.equal((await b.listItems()).length, 1);
    const blocked = await a.consumeQuota({ toolCalls: 1, recommendationItems: 0 });
    assert.equal(blocked.allowed, false);
    assert.equal(blocked.toolCalls, DAILY_TOOL_CALL_LIMIT);
    const open = await b.consumeQuota({ toolCalls: 1, recommendationItems: 0 });
    assert.equal(open.allowed, true);
    assert.equal(open.toolCalls, 2);
  });

  it("asks Supabase with the user token and does not write when the quota says no", async () => {
    const calls: string[] = [];
    const db = createSupabaseDb({
      supabaseUrl: "https://project.supabase.co",
      anonKey: "anon-public-key",
      accessToken: "a".repeat(24),
      fetchImpl: async (url, init) => {
        calls.push(`${init?.method ?? "GET"} ${String(url)}`);
        const headers = new Headers(init?.headers);
        assert.equal(headers.get("authorization"), `Bearer ${"a".repeat(24)}`);
        assert.equal(headers.get("apikey"), "anon-public-key");
        assert.equal(headers.get("content-type"), "application/json");
        const body = JSON.parse(String(init?.body));
        assert.equal(body.p_tool_calls, 1);
        assert.equal(body.p_recommendation_items, 1);
        assert.equal(body.p_call_limit, DAILY_TOOL_CALL_LIMIT);
        assert.equal(body.p_item_limit, DAILY_RECOMMENDATION_ITEM_LIMIT);
        assert.equal(JSON.stringify(body).includes("service_role"), false);
        return new Response(JSON.stringify({ allowed: false, tool_calls: 500, recommendation_items: 100 }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      },
    });
    let wrote = false;
    await assert.rejects(
      () => callWithQuota(db, "add_recommendations", { items: [recommendation("https://shop.example/over")] }, async () => {
        wrote = true;
        return { items: [] };
      }, dailyCapsEnabled("true")),
      (error: unknown) => error instanceof DailyLimitError,
    );
    assert.equal(wrote, false);
    assert.deepEqual(calls, ["POST https://project.supabase.co/rest/v1/rpc/consume_daily_quota"]);
  });

  it("keeps caps off unless the flag is exactly true", () => {
    assert.equal(dailyCapsEnabled(undefined), false);
    assert.equal(dailyCapsEnabled(""), false);
    assert.equal(dailyCapsEnabled("false"), false);
    assert.equal(dailyCapsEnabled("TRUE"), false);
    assert.equal(dailyCapsEnabled(" true"), false);
    assert.equal(dailyCapsEnabled("true"), true);
    const wrangler = readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8");
    assert.match(wrangler, /"DAILY_CAPS_ENABLED": "true"/);
    assert.match(wrangler, /"EXPECTED_ACCOUNTS": "10"/);
  });

  it("skips the quota RPC when the flag is off or missing and still runs the tool", async () => {
    for (const flag of [undefined, "", "false", "TRUE"] as const) {
      const calls: string[] = [];
      const db = createSupabaseDb({
        supabaseUrl: "https://project.supabase.co",
        anonKey: "anon-public-key",
        accessToken: "a".repeat(24),
        fetchImpl: async (url, init) => {
          calls.push(`${init?.method ?? "GET"} ${String(url)}`);
          throw new Error("quota rpc should not be called");
        },
      });
      const result = await callWithQuota(
        db,
        "add_recommendations",
        { items: [recommendation("https://shop.example/open")] },
        async () => ({ items: [{ url: "https://shop.example/open" }] }),
        dailyCapsEnabled(flag),
      );
      assert.deepEqual(result, { items: [{ url: "https://shop.example/open" }] });
      assert.deepEqual(calls, []);
    }

    const database = createMemoryDatabase();
    const db = database.forUser(USER_A);
    await db.consumeQuota({ toolCalls: DAILY_TOOL_CALL_LIMIT, recommendationItems: DAILY_RECOMMENDATION_ITEM_LIMIT });
    let quotaCalls = 0;
    const original = db.consumeQuota.bind(db);
    db.consumeQuota = async (input) => {
      quotaCalls += 1;
      return original(input);
    };
    const written = await callWithQuota(
      db,
      "add_recommendations",
      { items: [recommendation("https://shop.example/uncapped")] },
      () => addRecommendations(db, { items: [recommendation("https://shop.example/uncapped")] }),
      dailyCapsEnabled(undefined),
    );
    assert.equal(written.items.length, 1);
    assert.equal(written.items[0]?.url, "https://shop.example/uncapped");
    assert.equal(quotaCalls, 0);
    const storefront = await callWithQuota(db, "get_storefront", {}, () => getStorefront(db), false);
    assert.equal(storefront.items.length, 1);
    assert.equal(quotaCalls, 0);
  });
});
