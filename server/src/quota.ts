import type { UserDb } from "./db.ts";

/** Free-tier KV allows 1,000 writes a day for the whole account, so counters live in Postgres. */
export const DAILY_TOOL_CALL_LIMIT = 250;
export const DAILY_RECOMMENDATION_ITEM_LIMIT = 40;
export const DAILY_LIMIT_MESSAGE = "You've reached today's Muse limit. Try again tomorrow. Nothing else was saved.";

export class DailyLimitError extends Error {
  constructor() {
    super(DAILY_LIMIT_MESSAGE);
    this.name = "DailyLimitError";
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

/** Reserve the cap, then run the tool. When caps are off, fn runs and the quota RPC is not called. */
export async function callWithQuota<T>(
  db: UserDb,
  name: string,
  input: unknown,
  fn: () => Promise<T>,
  enabled = true,
): Promise<T> {
  if (!enabled) return fn();
  const quota = await db.consumeQuota({
    toolCalls: 1,
    recommendationItems: recommendationItemsFor(name, input),
  });
  if (!quota.allowed) throw new DailyLimitError();
  return fn();
}
