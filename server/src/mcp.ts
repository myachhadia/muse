import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler, getMcpAuthContext } from "agents/mcp/server";
import { AsyncLocalStorage } from "node:async_hooks";
import { z } from "zod";
import { subcategoryGuide } from "./categories.ts";
import { NotFoundError, QueryError } from "./db.ts";
import { loadLimits, readSwitchFor, toolClass } from "./limits.ts";
import { writeErrorSentence } from "./settings.ts";
import { acceptedPhotoPick, callAndRecord, noteEvent } from "./telemetry.ts";
import { callWithQuota, dailyCallCap, dailyCapsEnabled, dailyItemCap, DailyLimitError, expectedAccounts, StorageFullError } from "./quota.ts";
import {
  addRecommendationsSchema,
  brandNameSchema,
  clearRecommendationsSchema,
  dismissItemSchema,
  emptyInputSchema,
  listFeedbackSchema,
  markFeedbackLearnedSchema,
  recordPurchaseSchema,
  saveItemSchema,
  storefrontSchema,
  styleNameSchema,
  tasteSummarySchema,
} from "./schemas.ts";
import { currentAgent } from "./agent-identity.ts";
import { createSupabaseDb } from "./supabase-db.ts";
import { assertSupabaseConfigured, firstNameFromAccessToken, type AuthProps } from "./supabase-auth.ts";
import {
  addBrand,
  addRecommendations,
  addStyle,
  CategoryError,
  NotLeadError,
  clearRecommendations,
  dismissItem,
  getStorefront,
  getRules,
  getTasteSummary,
  prepareRead,
  listBrands,
  listClosetItems,
  listFeedback,
  markFeedbackLearned,
  listSaved,
  listStyles,
  recordPurchase,
  removeBrand,
  removeStyle,
  saveItem,
  updateTasteSummary,
} from "./tools.ts";

const envStorage = new AsyncLocalStorage<Env>();

export const WRITE_TOOLS = new Set([
  "update_taste_summary",
  "add_brand",
  "remove_brand",
  "add_style",
  "remove_style",
  "save_item",
  "dismiss_item",
  "record_purchase",
  "add_recommendations",
  "clear_recommendations",
  "mark_feedback_learned",
]);

const SUBCATEGORY_RULE = `subcategory is the cut within that category. Use one of these labels. ${subcategoryGuide()}. An unknown label is stored as Other. Leave subcategory empty only when you do not know the cut: the piece stays on the parent category and also shows under Other. To retag a piece already on the rack, call add_recommendations again with the same url and a subcategory. That keeps the same item id.`;

export const toolDescriptions = {
  get_taste_summary: "Read the signed-in person's style summary and a learned-preferences signal. The summary is the text at the top of their Style tab. It is empty when they have not written one. own_words is the line they wrote themselves under In your words. It is null when they left it blank. Only they edit own_words. first_name is their first name when they set one, otherwise null. When first_name is present, address the summary to them by that name. Write it as one or two sentences they can read: their style, and at a high level what you consider when picking. learned groups recent reasons by brand, category, and price so the next recommendations can use them. Unknown prices stay unknown. This does not read anyone else's reactions.",
  update_taste_summary: "Replace the signed-in person's style summary, the text at the top of their Style tab. Use one or two sentences: how they dress, and at a high level what you consider when picking. When get_taste_summary returns first_name, address that person by name. Send an empty string to clear it. This does not change own_words. This does not invent a taste or read anyone else's notes.",
  list_brands: "List brands the signed-in person has added. A row this agent added has agent_made true and is not their own taste.",
  add_brand: "Only when the person explicitly named this brand in the chat and asked you to add it. Do not add a brand because you inferred it. Add a brand name for the signed-in person. This does not look up a catalog or download photos. Muse records your grant on the row.",
  remove_brand: "Only when the person explicitly asked you to remove this brand in the chat. Remove a brand name for the signed-in person.",
  list_styles: "List style names the signed-in person has added. A row this agent added has agent_made true and is not their own taste.",
  add_style: "Only when the person explicitly named this style in the chat and asked you to add it. Do not add a style because you inferred it. Add a style name for the signed-in person. Muse records your grant on the row.",
  remove_style: "Only when the person explicitly asked you to remove this style in the chat. Remove a style name for the signed-in person.",
  get_rules: "Call this first, before you write picks. Follow run: picks_this_run is how many to write now, photo_required means each pick needs an https photo, and currency, region, categories, and paused are the rules for this run. When first_run is set, this account has no accepted photo pick yet, so write 3 real picks with photos. plan is free. upgrade is null. prompt_version is the brief you are reading. Existing fields stay: budget, reads, pick caps, classes with cap, used, and remaining, and contract_version. blocked lists over_daily_limit, over_global_limit, or too_many_agents when a cap is already used up. Stop when blocked is not empty. This does not change anything.",
  get_storefront: "Return this person's storefront. It contains recommendations their own bot wrote with add_recommendations, and pieces they added themselves. A piece they added has source user and user_added true. That is a strong like: learn from it, and do not delete it, overwrite it, or recommend that same url. Each item includes agent_name, the connected agent that wrote the pick. It is null when that name is unknown or the person added the piece. Omit limit to return the newest 120 active pieces. total_active_items is the count of those pieces. An account stores at most 500 bot recommendations. Dismissed bot recommendations that are not saved and not in the closet are removed first when that cap is full. Saved pieces and closet pieces are never removed. Dismissed items and expired bot recommendations are left out of items. Pieces they added do not expire. There is no shared catalog. When items is empty, they need to connect their bot or add a piece. Price is null when unknown. Stock, reviews, and ratings are unknown. Nothing is buyable until size and stock are known. A link is the retailer page; opening it is not a purchase. pending_scan is an object with requested_at, count, category, max_price, stores, and note when this person asked for more picks and you have not written them yet. It is null when nothing is waiting. Write those picks with add_recommendations. That clears pending_scan.",
  add_recommendations: `This is the way an agent adds picks. Every pick you choose goes through this tool. Do not use save_item or record_purchase for a pick you chose. Read get_rules first. Each pick should include at least one https image_url from the product page, its og:image, when you can get one. Image fields are URLs only. Never invent a price, stock, reviews, a size, or a color. Write a batch of recommendations for the signed-in person. Each call accepts 1 to 25 items. Call it again for more. An account stores at most 500 bot recommendations. Dismissed bot recommendations that are not saved and not in the closet are removed first when that cap is full. Saved pieces and closet pieces are never removed. If the cap is still full, stop and tell them the rack is full. Each item needs a retailer url, title, category, why_picked, and source. category is stored as exactly one of: Dresses, Tops, Sweaters & Knits, Jeans, Pants, Skirts & Shorts, Outerwear, Activewear, Sets & Matching, Accessories. denim, jean, and jeans are stored as Jeans. ${SUBCATEGORY_RULE} brand, price, image_url, image_urls, expires_at, available_size, available_color, and availability_confirmed_at are optional. image_url stays the primary photo. image_urls is every other https angle from the retailer page, at most 8, with duplicates removed. Send all of them. Do not download the files. Omit price when it is unknown. Pass available_size (at most 40 characters), available_color (at most 80 characters), and availability_confirmed_at only when you confirmed that size and color on the retailer page at that moment. Set availability_confirmed_at to the ISO-8601 time you checked. Never guess a size, color, or confirmation time. Omit any field you did not confirm; an omitted field is stored as unknown. The same url keeps the same item id. A piece already on the rack, including one the person added, comes back as duplicate and the row stays as it is. Do not set source to bot. Do not recommend that url again. An expired pick can be written again. User-added pieces are strong likes. Muse keeps the valid picks in a batch and returns rejected for the rest, each with a code: missing_image, bad_link, over_budget, paused, duplicate, rack_full, bad_price, outside_categories, over_run, or stale_contract. A pick needs an https photo or it is skipped. A price in another currency is skipped. Optional contract_version, when sent, must be 1. A daily cap applies when daily caps are enabled: at most 60 new recommendation items, and a call cap sized for the free plans. Over that cap, stop for the day and tell them to try again tomorrow. Nothing else was saved. Writing at least one new or updated recommendation clears pending_scan. This does not place an order, take payment, or read another person's rack.`,
  clear_recommendations: "Take this person's bot-written recommendations off the storefront by setting them expired. Item ids stay so earlier feedback still matches. This does not delete their saves, dismissals, purchases, or closet, and it does not remove pieces they added themselves.",
  list_feedback: "Read this person's reactions since an optional cursor. agent_made true means an agent wrote that reaction, not the person, so do not treat it as their own reason. Reactions: save, unsave, dismiss (reason chips plus note), purchase, closet_add, like, and rating. Returns at most 100 events, oldest first. Pass the previous cursor as since to fetch the next page. Each event still has item_id, action, reason, note, created_at, kind, and item. item keeps id, title, and url. A save, purchase, or dismiss also has reaction (saved, bought, or dismissed), reason_text (their own words, verbatim, or null when they skipped), reacted_at, and extra item fields: brand, retailer, category, subcategory, colors, price, currency, and image_url. picked_by_you is true when that item's agent_grant_id is your grant: weigh reason_text most, and a true picked_by_you means this was your pick. picked_by_label is the other agent's title, You when they added the piece, or null. your_pick_note is your original why, when this was your pick. unread_only defaults to true, so this returns only reactions you have not marked learned. Unread is per connected agent: a reaction another agent marked learned stays unread for you until you mark it. Pass unread_only false to include ones already picked up. After you have incorporated these into the taste profile, call mark_feedback_learned. Pieces they added themselves are not in this list. Read get_storefront for those: source user and user_added true. Treat them as strong likes. Do not delete them, overwrite them, or recommend the same url. A purchase event is an approval note. It does not mean an order was placed or payment was taken. A scan request is not a feedback event. Read get_storefront pending_scan when they asked for more picks. Find that many new pieces, then call add_recommendations, which clears pending_scan. Another person's reactions are not included.",
  mark_feedback_learned: "Mark this person's feedback as incorporated into their taste profile. This records the pickup for the connected agent that is calling. Another agent's pickup does not hide the reaction. Pass ids, or until to mark every unread reaction created at or before that timestamp. Only rows that are still unread for this agent are updated. A second call marks nothing and does not write an empty batch. This does not delete the reactions.",
  save_item: `Only for a piece the person explicitly says they are adding or saving themselves. Never use this for a pick you chose. Agent picks go through add_recommendations. Save an item the person is adding: url, title, and optional price, image URL, image_urls, brand name, category, and subcategory. category is stored as exactly one of: Dresses, Tops, Sweaters & Knits, Jeans, Pants, Skirts & Shorts, Outerwear, Activewear, Sets & Matching, Accessories. denim, jean, and jeans are stored as Jeans. ${SUBCATEGORY_RULE} image_url stays the primary photo. image_urls is every other https angle, at most 8. Send all of them and do not download the files. Omit price when it is unknown. This does not look up a price, stock, or reviews. This is not a purchase.`,
  dismiss_item: "Only when the person explicitly asked you in the chat to dismiss this piece. Do not dismiss a piece because you think they would not wear it. Dismiss an item with a reason. It leaves the storefront and stays in their history. Muse marks the reaction as written by your grant, so it is not their own reason. This does not contact a retailer.",
  list_saved: "List items the signed-in person saved, including whether each one was also dismissed. Returns at most 60, plus total. Refuses when this agent's saves read is off.",
  record_purchase: "Only when the person explicitly asked you in the chat to record a purchase or something they already own. Do not record one because you recommended the piece. This does not place an order, reserve stock, or take payment. Checkout stays on the retailer site. Stripe is not connected. Muse marks the note as written by your grant, so it is not their own reason.",
  list_closet_items: "List closet items the signed-in person added. Returns at most 60, plus total. Refuses when this agent's closet read is off.",
} as const;

const authPropsSchema = z.object({
  userId: z.uuid(),
  supabaseAccessToken: z.string().min(20),
  supabaseRefreshToken: z.string().min(10),
  supabaseAccessTokenExpiresAt: z.number(),
});

export function runWithEnv<T>(env: Env, fn: () => T): T {
  return envStorage.run(env, fn);
}

export function needsWrite(body: unknown): boolean {
  return writeToolCalls(body).length > 0;
}

/** Write tool calls in one JSON-RPC body. The name is the method, not a field from the arguments. */
export function writeToolCalls(body: unknown): { id: unknown; name: string; args: unknown }[] {
  const messages = Array.isArray(body) ? body : [body];
  const calls: { id: unknown; name: string; args: unknown }[] = [];
  for (const message of messages) {
    if (!message || typeof message !== "object") continue;
    const record = message as { id?: unknown; method?: unknown; params?: { name?: unknown; arguments?: unknown } };
    if (record.method !== "tools/call" || typeof record.params?.name !== "string") continue;
    if (!WRITE_TOOLS.has(record.params.name)) continue;
    calls.push({ id: record.id, name: record.params.name, args: record.params.arguments });
  }
  return calls;
}

export const mcpHandler = createMcpHandler(createServer, {
  route: "/mcp",
  responseMode: "json",
});

function createServer(): McpServer {
  const server = new McpServer({ name: "muse", version: "0.1.0" });
  register(server, "get_taste_summary", toolDescriptions.get_taste_summary, emptyInputSchema, async (db) => getTasteSummary(db));
  register(server, "update_taste_summary", toolDescriptions.update_taste_summary, tasteSummarySchema, async (db, input) =>
    updateTasteSummary(db, input.summary),
  );
  register(server, "list_brands", toolDescriptions.list_brands, emptyInputSchema, async (db) => ({ brands: await listBrands(db) }));
  register(server, "add_brand", toolDescriptions.add_brand, brandNameSchema, async (db, input) => addBrand(db, input.name));
  register(server, "remove_brand", toolDescriptions.remove_brand, brandNameSchema, async (db, input) => removeBrand(db, input.name));
  register(server, "list_styles", toolDescriptions.list_styles, emptyInputSchema, async (db) => ({ styles: await listStyles(db) }));
  register(server, "add_style", toolDescriptions.add_style, styleNameSchema, async (db, input) => addStyle(db, input.name));
  register(server, "remove_style", toolDescriptions.remove_style, styleNameSchema, async (db, input) => removeStyle(db, input.name));
  register(server, "get_rules", toolDescriptions.get_rules, emptyInputSchema, async (db) => getRules(db));
  register(server, "get_storefront", toolDescriptions.get_storefront, storefrontSchema, async (db, input) =>
    getStorefront(db, input.limit),
  );
  register(server, "add_recommendations", toolDescriptions.add_recommendations, addRecommendationsSchema, async (db, input) =>
    addRecommendations(db, input),
  );
  register(server, "clear_recommendations", toolDescriptions.clear_recommendations, clearRecommendationsSchema, async (db) =>
    clearRecommendations(db),
  );
  register(server, "list_feedback", toolDescriptions.list_feedback, listFeedbackSchema, async (db, input) =>
    listFeedback(db, { since: input.since, before: input.before, unreadOnly: input.unread_only !== false }),
  );
  register(server, "mark_feedback_learned", toolDescriptions.mark_feedback_learned, markFeedbackLearnedSchema, async (db, input) =>
    markFeedbackLearned(db, input),
  );
  register(server, "save_item", toolDescriptions.save_item, saveItemSchema, async (db, input) => saveItem(db, input));
  register(server, "dismiss_item", toolDescriptions.dismiss_item, dismissItemSchema, async (db, input) => dismissItem(db, input));
  register(server, "list_saved", toolDescriptions.list_saved, emptyInputSchema, async (db) => listSaved(db));
  register(server, "record_purchase", toolDescriptions.record_purchase, recordPurchaseSchema, async (db, input) =>
    recordPurchase(db, input),
  );
  register(server, "list_closet_items", toolDescriptions.list_closet_items, emptyInputSchema, async (db) =>
    listClosetItems(db),
  );
  return server;
}

function register<T>(
  server: McpServer,
  name: string,
  description: string,
  schema: z.ZodType<T>,
  fn: (db: ReturnType<typeof createSupabaseDb>, input: T) => Promise<unknown>,
): void {
  server.registerTool(name, { description, inputSchema: schema }, async (input) => {
    try {
      const env = envStorage.getStore();
      if (!env) return fail("Muse is not configured.");
      assertSupabaseConfigured(env);
      const props = authPropsSchema.parse(getMcpAuthContext()?.props) as AuthProps;
      if (props.supabaseAccessTokenExpiresAt <= Math.floor(Date.now() / 1000) + 5) {
        return fail("The Supabase session expired. Refresh the Muse connection or sign in again.");
      }
      const agent = await currentAgent();
      const db = createSupabaseDb({
        supabaseUrl: env.SUPABASE_URL,
        anonKey: env.SUPABASE_ANON_KEY,
        accessToken: props.supabaseAccessToken,
        agent,
      });
      const firstName = firstNameFromAccessToken(props.supabaseAccessToken);
      const accounts = expectedAccounts(env.EXPECTED_ACCOUNTS);
      const grantId = agent?.grantId ?? null;
      const value = await callAndRecord(db, { tool: name, grantId }, async () => {
        const prepared = readSwitchFor(name) ? await prepareRead(db, name) : { hidePurchases: false };
        const klass = toolClass(name);
        if (klass) {
          const limits = loadLimits();
          const snap = await db.consumeClassQuota({
            className: klass,
            amount: 1,
            limit: limits.calls[klass],
            globalLimit: limits.mcp_calls_per_day,
          });
          if (!snap.allowed && snap.code) {
            const error = new Error(writeErrorSentence(snap.code)) as Error & { code: string };
            error.name = "ClassLimitError";
            error.code = snap.code;
            throw error;
          }
        }
        const result = await callWithQuota(db, name, input, () => {
          if (name === "get_taste_summary") return getTasteSummary(db, firstName);
          if (name === "update_taste_summary") return updateTasteSummary(db, (input as { summary: string }).summary, firstName);
          return fn(db, input);
        }, dailyCapsEnabled(env.DAILY_CAPS_ENABLED), {
          callLimit: dailyCallCap(accounts),
          itemLimit: dailyItemCap(accounts),
        });
        if (prepared.hidePurchases && result && typeof result === "object" && "events" in result && Array.isArray(result.events)) {
          result.events = result.events.filter((event) => !event || typeof event !== "object" || event.action !== "purchase");
        }
        return result;
      });
      if (name === "get_rules") {
        await noteEvent(db, { grantId, tool: "first_get_rules", outcome: "ok", durationMs: 0, kind: "setup", once: true });
      }
      if (name === "add_recommendations" && acceptedPhotoPick(value)) {
        await noteEvent(db, { grantId, tool: "first_photo_pick", outcome: "ok", durationMs: 0, kind: "setup", once: true });
      }
      console.log(JSON.stringify({ message: "tool ok", tool: name, userId: props.userId }));
      return {
        content: [{ type: "text" as const, text: JSON.stringify(value) }],
        structuredContent: value as { [key: string]: unknown },
      };
    } catch (error) {
      if (error instanceof Error && (error.name === "ReadClosedError" || error.name === "ClassLimitError")) return fail(error.message);
      if (error instanceof CategoryError || error instanceof DailyLimitError || error instanceof StorageFullError || error instanceof NotLeadError) return fail(error.message);
      if (error instanceof NotFoundError) return fail(`${error.what} was not found.`);
      if (error instanceof QueryError) {
        console.error(JSON.stringify({ message: "tool rejected", tool: name, code: error.code }));
        return fail("The database rejected that.");
      }
      console.error(JSON.stringify({ message: "tool failed", tool: name, error: error instanceof Error ? error.message : "error" }));
      return fail("Something went wrong.");
    }
  });
}

function fail(text: string) {
  return { content: [{ type: "text" as const, text }], isError: true as const };
}
