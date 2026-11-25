import limitsFile from "../../shared/limits.json" with { type: "json" };

export const TOOL_CLASSES = ["read", "write", "learn", "user_edit"] as const;
export type ToolClass = (typeof TOOL_CLASSES)[number];

export interface MuseLimits {
  contract_version: number;
  picks_stored_per_account: number;
  picks_stored_global: number;
  picks_per_account_per_day: number;
  agents_per_account: number;
  calls: Record<ToolClass, number>;
  mcp_calls_per_day: number;
}

/** The one free-tier config. A later change edits shared/limits.json. */
export function loadLimits(): MuseLimits {
  return {
    contract_version: limitsFile.contract_version,
    picks_stored_per_account: limitsFile.picks_stored_per_account,
    picks_stored_global: limitsFile.picks_stored_global,
    picks_per_account_per_day: limitsFile.picks_per_account_per_day,
    agents_per_account: limitsFile.agents_per_account,
    calls: {
      read: limitsFile.read_calls_per_account_per_day,
      write: limitsFile.write_calls_per_account_per_day,
      learn: limitsFile.learn_calls_per_account_per_day,
      user_edit: limitsFile.user_edit_calls_per_account_per_day,
    },
    mcp_calls_per_day: limitsFile.mcp_calls_per_day,
  };
}

const READ_TOOLS: Record<string, "taste" | "saves" | "passes" | "closet"> = {
  get_taste_summary: "taste",
  list_brands: "taste",
  list_styles: "taste",
  list_saved: "saves",
  list_feedback: "passes",
  list_closet_items: "closet",
};

const WRITE_CLASS: Record<string, ToolClass> = {
  get_taste_summary: "read",
  get_storefront: "read",
  get_rules: "read",
  list_brands: "read",
  list_styles: "read",
  list_saved: "read",
  list_closet_items: "read",
  list_feedback: "learn",
  mark_feedback_learned: "learn",
  add_recommendations: "write",
  clear_recommendations: "write",
  update_taste_summary: "user_edit",
  add_brand: "user_edit",
  remove_brand: "user_edit",
  add_style: "user_edit",
  remove_style: "user_edit",
  save_item: "user_edit",
  dismiss_item: "user_edit",
  record_purchase: "user_edit",
};

export function toolClass(name: string): ToolClass | null {
  return WRITE_CLASS[name] ?? null;
}

export function readSwitchFor(name: string): "taste" | "saves" | "passes" | "closet" | null {
  return READ_TOOLS[name] ?? null;
}

/** Telemetry rows one account may add in a UTC day: one more than the class caps combined. */
export function toolEventDailyCap(limits: MuseLimits = loadLimits()): number {
  return limits.calls.read + limits.calls.write + limits.calls.learn + limits.calls.user_edit + 1;
}

/** One more call. Does not increment when the cap would be crossed. */
export function nextClassCount(input: {
  used: number;
  globalUsed: number;
  amount: number;
  limit: number;
  globalLimit: number;
}): { allowed: boolean; code: "over_daily_limit" | "over_global_limit" | null; used: number; globalUsed: number } {
  if (input.amount === 0) {
    return { allowed: true, code: null, used: input.used, globalUsed: input.globalUsed };
  }
  if (input.globalUsed + input.amount > input.globalLimit) {
    return { allowed: false, code: "over_global_limit", used: input.used, globalUsed: input.globalUsed };
  }
  if (input.used + input.amount > input.limit) {
    return { allowed: false, code: "over_daily_limit", used: input.used, globalUsed: input.globalUsed };
  }
  return {
    allowed: true,
    code: null,
    used: input.used + input.amount,
    globalUsed: input.globalUsed + input.amount,
  };
}

/** A grant that is already connected may keep calling. A new one stops at the cap. */
export function agentRoom(count: number, cap: number, grantAlreadyConnected: boolean): {
  allowed: boolean;
  code: "too_many_agents" | null;
} {
  if (grantAlreadyConnected || count < cap) return { allowed: true, code: null };
  return { allowed: false, code: "too_many_agents" };
}
