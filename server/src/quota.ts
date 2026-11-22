import type { UserDb } from "./db.ts";

/** Free-tier KV allows 1,000 writes a day for the whole account, so counters live in Postgres. */
export const DAILY_TOOL_CALL_LIMIT = 500;
export const DAILY_RECOMMENDATION_ITEM_LIMIT = 100;
export const DAILY_LIMIT_MESSAGE = "Daily limit reached for this account; try again tomorrow";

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

/** Reserve the cap, then run the tool. A refused reservation does not call fn. */
export async function callWithQuota<T>(
  db: UserDb,
  name: string,
  input: unknown,
  fn: () => Promise<T>,
): Promise<T> {
  const quota = await db.consumeQuota({
    toolCalls: 1,
    recommendationItems: recommendationItemsFor(name, input),
  });
  if (!quota.allowed) throw new DailyLimitError();
  return fn();
}
