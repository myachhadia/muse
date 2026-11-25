import type { UserDb } from "./db.ts";

/** Supabase free plan: 5 GB cached egress and 500 MB database. https://supabase.com/pricing */
export const SUPABASE_EGRESS_BYTES_PER_MONTH = 5_000_000_000;
export const SUPABASE_DATABASE_BYTES = 500_000_000;
/** Cloudflare Workers free plan: 100,000 requests a day. KV free plan: 1,000 writes and 100,000 reads a day. */
export const CLOUDFLARE_WORKER_REQUESTS_PER_DAY = 100_000;
export const CLOUDFLARE_KV_WRITES_PER_DAY = 1_000;
export const CLOUDFLARE_KV_READS_PER_DAY = 100_000;
/** Leave 30% of each free-plan budget unused. */
export const PLAN_SAFETY = 0.7;
export const DEFAULT_EXPECTED_ACCOUNTS = 10;

/** get_storefront returns at most this many newest active pieces. */
export const STOREFRONT_READ_LIMIT = 120;
/** list_feedback returns at most this many events. */
export const FEEDBACK_READ_LIMIT = 100;
/** The rack, Saved, and Closet each load this many rows per read. */
export const RACK_PAGE_SIZE = 60;
/** Bot recommendations kept per account. Saved and closet rows are not deleted to get under this. */
export const STORED_ITEM_CAP = 500;
/** SQL ceiling for one account's daily counters. The Worker passes a tighter number. */
export const DAILY_CALL_HARD_MAX = 2000;
export const DAILY_ITEM_HARD_MAX = 60;

export const DAILY_LIMIT_MESSAGE = "You've reached today's Muse limit. Try again tomorrow. Nothing else was saved.";
export const STORAGE_FULL_MESSAGE = "Your rack is full of pieces you saved or kept. Dismissed picks were already cleared. Nothing new was saved.";

const SEEDED_WHY = "The slip is simple, and cobalt is a color she already wears to work.";
const SEEDED_IMAGE = "https://images.unsplash.com/photo-1515372039744-b8f02a3ae446?auto=format&fit=crop&w=640&q=70";

/** One realistic recommendation, the shape used to size the free-plan caps. */
export function seededReadItem(index: number): Record<string, unknown> {
  const id = `11111111-1111-4111-8111-${String(index).padStart(12, "0")}`;
  return {
    id,
    source: "bot",
    external_id: null,
    url: `https://www.reformation.com/products/cobalt-slip-dress-${index}`,
    title: "Cobalt slip dress",
    price: { amount: "228.00", currency: "USD" },
    image_url: SEEDED_IMAGE,
    image_urls: [SEEDED_IMAGE],
    brand_name: "Reformation",
    category: "Dresses",
    subcategory: "Mini",
    why_picked: SEEDED_WHY,
    recommendation_source: "nightly",
    expires_at: null,
    available_size: "M",
    available_color: "Cobalt",
    availability_confirmed_at: "2026-11-23T12:00:00.000Z",
    created_at: "2026-11-23T12:00:00.000Z",
    saved: index % 5 === 0,
    user_added: false,
    stock: null,
    reviews: null,
    rating: null,
    buyable: { ok: false, reason: "availability_unknown" },
  };
}

function utf8Length(value: unknown): number {
  return new TextEncoder().encode(JSON.stringify(value)).length;
}

function seededStorefront(): unknown {
  return {
    taste_summary: "Quiet color, easy fabric, and a straight leg.",
    brands: ["Reformation", "COS", "Arket", "Everlane"],
    styles: ["slip dress", "straight jean", "merino crew"],
    feed: "recommendations",
    empty: false,
    items: Array.from({ length: STOREFRONT_READ_LIMIT }, (_, index) => seededReadItem(index)),
    total_active_items: STORED_ITEM_CAP,
    pending_scan: null,
    notes: {
      price: "null means unknown",
      stock: "unknown",
      reviews: "unknown",
      buyable: "false until suitable-size availability is known",
      retailer_page: "opening the link is not a purchase",
    },
  };
}

function seededFeedback(): unknown {
  return {
    cursor: "2026-11-23T12:00:00.000Z",
    has_more: true,
    events: Array.from({ length: FEEDBACK_READ_LIMIT }, (_, index) => ({
      id: `22222222-2222-4222-8222-${String(index).padStart(12, "0")}`,
      item_id: `11111111-1111-4111-8111-${String(index).padStart(12, "0")}`,
      action: "dismiss",
      reason: "Too cropped for work",
      note: "The hem is too short for work.",
      reasons: ["Too cropped"],
      created_at: "2026-11-23T12:00:00.000Z",
      kind: "dismiss",
      item: { id: `11111111-1111-4111-8111-${String(index).padStart(12, "0")}`, title: "Cobalt slip dress", url: `https://www.reformation.com/products/cobalt-slip-dress-${index}` },
      title: "Cobalt slip dress",
      url: `https://www.reformation.com/products/cobalt-slip-dress-${index}`,
      brand_name: "Reformation",
      category: "Dresses",
      price: { amount: "228.00", currency: "USD" },
    })),
  };
}

function seededRackPage(): unknown {
  return {
    items: Array.from({ length: RACK_PAGE_SIZE }, (_, index) => seededReadItem(index)),
    items_total: STORED_ITEM_CAP,
    saves: [],
    saves_total: 12,
    dismissals: [],
    purchases: [],
    closet: [],
    closet_total: 8,
    taste_summary: "Quiet color, easy fabric, and a straight leg.",
    events: [],
  };
}

/** Largest seeded read under the hard limits. The call cap uses this, not an average that grows with the account. */
export const WORST_CASE_READ_BYTES = Math.max(utf8Length(seededStorefront()), utf8Length(seededFeedback()), utf8Length(seededRackPage()));
/** One seeded item row. New-item math uses this so a full day of rows stays inside the database budget. */
export const WORST_CASE_ROW_BYTES = utf8Length(seededReadItem(0));

export function expectedAccounts(value: string | undefined): number {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 10_000) return DEFAULT_EXPECTED_ACCOUNTS;
  return parsed;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/** Per account, per UTC day. The tighter of egress and the Worker request budget, inside the SQL ceiling. */
export function dailyCallCap(accounts: number = DEFAULT_EXPECTED_ACCOUNTS): number {
  const count = expectedAccounts(String(accounts));
  const fromEgress = Math.floor((SUPABASE_EGRESS_BYTES_PER_MONTH * PLAN_SAFETY) / 30 / count / WORST_CASE_READ_BYTES);
  const fromWorkers = Math.floor((CLOUDFLARE_WORKER_REQUESTS_PER_DAY * PLAN_SAFETY) / count);
  return clamp(Math.min(fromEgress, fromWorkers), 1, DAILY_CALL_HARD_MAX);
}

/** Per account, per UTC day. Never above 60, and never above the database budget. */
export function dailyItemCap(accounts: number = DEFAULT_EXPECTED_ACCOUNTS): number {
  const count = expectedAccounts(String(accounts));
  const fromDatabase = Math.floor((SUPABASE_DATABASE_BYTES * PLAN_SAFETY) / 30 / count / WORST_CASE_ROW_BYTES);
  return clamp(Math.min(fromDatabase, DAILY_ITEM_HARD_MAX), 1, DAILY_ITEM_HARD_MAX);
}

export function storedItemCap(): number {
  return STORED_ITEM_CAP;
}

/** Defaults for EXPECTED_ACCOUNTS=10. Tests and the memory database use these. */
export const DAILY_TOOL_CALL_LIMIT = dailyCallCap(DEFAULT_EXPECTED_ACCOUNTS);
export const DAILY_RECOMMENDATION_ITEM_LIMIT = dailyItemCap(DEFAULT_EXPECTED_ACCOUNTS);

export class DailyLimitError extends Error {
  constructor() {
    super(DAILY_LIMIT_MESSAGE);
    this.name = "DailyLimitError";
  }
}

export class StorageFullError extends Error {
  constructor() {
    super(STORAGE_FULL_MESSAGE);
    this.name = "StorageFullError";
  }
}

export function recommendationItemsFor(name: string, input: unknown): number {
  if (name !== "add_recommendations" || !input || typeof input !== "object") return 0;
  const items = (input as { items?: unknown }).items;
  return Array.isArray(items) ? items.length : 0;
}

/** Only the exact string "true" turns the cap on. Missing and every other value stay off. */
export function dailyCapsEnabled(value: string | undefined): boolean {
  return value === "true";
}

export interface QuotaLimits {
  callLimit: number;
  itemLimit: number;
}

/** Reserve the cap, then run the tool. When caps are off, fn runs and the quota RPC is not called. */
export async function callWithQuota<T>(
  db: UserDb,
  name: string,
  input: unknown,
  fn: () => Promise<T>,
  enabled = true,
  limits?: QuotaLimits,
): Promise<T> {
  if (!enabled) return fn();
  const quota = await db.consumeQuota({
    toolCalls: 1,
    recommendationItems: recommendationItemsFor(name, input),
    callLimit: limits?.callLimit ?? DAILY_TOOL_CALL_LIMIT,
    itemLimit: limits?.itemLimit ?? DAILY_RECOMMENDATION_ITEM_LIMIT,
  });
  if (!quota.allowed) throw new DailyLimitError();
  return fn();
}
