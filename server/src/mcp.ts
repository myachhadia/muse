import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler, getMcpAuthContext } from "agents/mcp/server";
import { AsyncLocalStorage } from "node:async_hooks";
import { z } from "zod";
import { NotFoundError, QueryError } from "./db.ts";
import {
  brandNameSchema,
  closetItemSchema,
  dismissItemSchema,
  emptyInputSchema,
  recordPurchaseSchema,
  saveItemSchema,
  storefrontSchema,
  styleNameSchema,
  tasteSummarySchema,
} from "./schemas.ts";
import { createSupabaseDb } from "./supabase-db.ts";
import { assertSupabaseConfigured, type AuthProps } from "./supabase-auth.ts";
import {
  addBrand,
  addClosetItem,
  addStyle,
  dismissItem,
  getStorefront,
  getTasteSummary,
  listBrands,
  listClosetItems,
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
  "add_closet_item",
]);

export const toolDescriptions = {
  get_taste_summary: "Read the signed-in person's short taste summary. It is empty when they have not written one.",
  update_taste_summary: "Replace the signed-in person's short taste summary. Send an empty string to clear it. This does not invent a taste or read anyone else's notes.",
  list_brands: "List brands the signed-in person has added.",
  add_brand: "Add a brand name for the signed-in person. This does not look up a catalog or download photos.",
  remove_brand: "Remove a brand name for the signed-in person.",
  list_styles: "List style names the signed-in person has added.",
  add_style: "Add a style name for the signed-in person.",
  remove_style: "Remove a style name for the signed-in person.",
  get_storefront: "Return this person's storefront from items they added, ranked with their taste summary, brands, and styles. Dismissed items are left out. Price is null when unknown. Stock, reviews, and ratings are unknown. Nothing is buyable until size and stock are known. A link is the retailer page they supplied; opening it is not a purchase.",
  save_item: "Save an item the person is adding: url, title, and optional price, image URL, and brand name. Omit price when it is unknown. This does not look up a price, stock, or reviews, and it does not fetch the image. This is not a purchase.",
  dismiss_item: "Dismiss an item with a reason. It leaves the storefront and stays in their history. This does not contact a retailer.",
  list_saved: "List items the signed-in person saved, including whether each one was also dismissed.",
  record_purchase: "Record that the signed-in person approved a purchase or noted one that already happened on the retailer site. This does not place an order, reserve stock, or take payment. Checkout stays on the retailer site. Stripe is not connected.",
  add_closet_item: "Add something the person owns to their closet. This does not buy it.",
  list_closet_items: "List closet items the signed-in person added.",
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
  const messages = Array.isArray(body) ? body : [body];
  return messages.some((message) => {
    if (!message || typeof message !== "object") return false;
    const record = message as { method?: unknown; params?: { name?: unknown } };
    return record.method === "tools/call" && typeof record.params?.name === "string" && WRITE_TOOLS.has(record.params.name);
  });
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
  register(server, "get_storefront", toolDescriptions.get_storefront, storefrontSchema, async (db, input) =>
    getStorefront(db, input.limit ?? 50),
  );
  register(server, "save_item", toolDescriptions.save_item, saveItemSchema, async (db, input) => saveItem(db, input));
  register(server, "dismiss_item", toolDescriptions.dismiss_item, dismissItemSchema, async (db, input) => dismissItem(db, input));
  register(server, "list_saved", toolDescriptions.list_saved, emptyInputSchema, async (db) => listSaved(db));
  register(server, "record_purchase", toolDescriptions.record_purchase, recordPurchaseSchema, async (db, input) =>
    recordPurchase(db, input),
  );
  register(server, "add_closet_item", toolDescriptions.add_closet_item, closetItemSchema, async (db, input) =>
    addClosetItem(db, input),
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
      const db = createSupabaseDb({
        supabaseUrl: env.SUPABASE_URL,
        anonKey: env.SUPABASE_ANON_KEY,
        accessToken: props.supabaseAccessToken,
      });
      const value = await fn(db, input);
      console.log(JSON.stringify({ message: "tool ok", tool: name, userId: props.userId }));
      return {
        content: [{ type: "text" as const, text: JSON.stringify(value) }],
        structuredContent: value as { [key: string]: unknown },
      };
    } catch (error) {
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
