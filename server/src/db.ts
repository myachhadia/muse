import type {
  Brand,
  ClosetItem,
  Dismissal,
  FeedbackAction,
  FeedbackEvent,
  Money,
  PurchaseRecordRow,
  Style,
  UserItem,
} from "../../supabase/types.ts";
import type { ToolClass } from "./limits.ts";
import type { AccountStored, AgentSettings, ConnectionStored } from "./settings.ts";

export class QueryError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
  }
}

export class NotFoundError extends Error {
  constructor(readonly what: string) {
    super(what);
  }
}

export interface ItemPatch {
  title?: string;
  image_url?: string | null;
  image_urls?: string[];
  brand_name?: string | null;
  category?: string | null;
  subcategory?: string | null;
  /** Undefined leaves the stored price alone. Null clears it. */
  price?: Money | null;
}

export interface NewItem {
  url: string;
  title: string;
  price: Money | null;
  image_url: string | null;
  image_urls?: string[];
  brand_name: string | null;
  category?: string | null;
  subcategory?: string | null;
}

export interface RecommendationWrite {
  url: string;
  title: string;
  price: Money | null;
  image_url: string | null;
  image_urls: string[];
  brand_name: string | null;
  category: string;
  subcategory: string | null;
  why_picked: string;
  recommendation_source: string;
  expires_at: string | null;
  /** Canonical retailer link used to spot the same piece. */
  canonical_url?: string | null;
  /** Null when this pick did not confirm a size. Omit to store null. */
  available_size?: string | null;
  /** Null when this pick did not confirm a color. Omit to store null. */
  available_color?: string | null;
  /** ISO-8601 time the size and color were checked. Omit to store null. */
  availability_confirmed_at?: string | null;
}

export interface NewFeedback {
  item_id: string | null;
  action: FeedbackAction;
  reason: string;
  note: string;
  reasons: string[];
  /** Grant that wrote the piece. Null when the person added it. */
  agent_grant_id?: string | null;
  /** Grant that wrote this reaction. Null when the person wrote it. */
  actor_grant_id?: string | null;
}

export interface AgentTitle {
  grant_id: string;
  label: string | null;
  agent_name: string;
}

export interface NewClosetItem {
  title: string;
  url: string | null;
  note: string;
  item_id: string | null;
  purchase_record_id: string | null;
}

export interface QuotaUse {
  toolCalls: number;
  recommendationItems: number;
  /** When set, today's counter stops at this number instead of the memory default. */
  callLimit?: number;
  itemLimit?: number;
}

export interface QuotaSnapshot extends QuotaUse {
  allowed: boolean;
}

export interface ClassQuotaUse {
  className: ToolClass;
  amount: number;
  limit: number;
  globalLimit: number;
}

export interface ClassQuotaSnapshot {
  allowed: boolean;
  code: "over_daily_limit" | "over_global_limit" | null;
  used: number;
  global_used: number;
}

export interface ToolEventWrite {
  grantId: string | null;
  tool: string;
  outcome: string;
  durationMs: number;
  kind: "tool" | "setup";
  once?: boolean;
}

export interface PendingScanRow {
  requested_at: string;
  count: number;
  category: string;
  max_price: number | null;
  stores: string[];
  note: string;
}

/** Per-user data access. Implementations must not bypass row level security. */
export interface UserDb {
  getProfile(): Promise<{ taste_summary: string; own_words: string | null; updated_at: string } | null>;
  upsertProfile(summary: string): Promise<{ taste_summary: string; own_words: string | null; updated_at: string }>;
  saveOwnWords(words: string | null): Promise<string | null>;
  listBrands(): Promise<Brand[]>;
  insertBrand(name: string): Promise<Brand>;
  deleteBrand(id: string): Promise<boolean>;
  listStyles(): Promise<Style[]>;
  insertStyle(name: string): Promise<Style>;
  deleteStyle(id: string): Promise<boolean>;
  listItems(): Promise<UserItem[]>;
  /** Newest non-dismissed pieces that have not expired, at most `limit`, plus the count. */
  listActiveItems(limit: number): Promise<{ items: UserItem[]; totalActive: number }>;
  findItemsByIds(ids: string[]): Promise<UserItem[]>;
  countBotItems(): Promise<number>;
  /** Oldest dismissed bot items that are not saved and not in the closet. */
  listPrunableDismissed(limit: number): Promise<string[]>;
  /** Deletes only the ids passed in. Callers must not pass saved or closet ids. */
  deleteItems(ids: string[]): Promise<number>;
  findItemById(id: string): Promise<UserItem | null>;
  findItemByUrl(url: string): Promise<UserItem | null>;
  insertItem(input: NewItem): Promise<UserItem>;
  updateItem(id: string, patch: ItemPatch): Promise<UserItem>;
  insertRecommendation(input: RecommendationWrite): Promise<UserItem>;
  updateRecommendation(id: string, input: RecommendationWrite): Promise<UserItem>;
  clearRecommendations(expiresAt: string): Promise<number>;
  insertFeedback(input: NewFeedback): Promise<FeedbackEvent>;
  /** Rewrite the reason text on one of this person's rows. Does not change the action. */
  updateFeedbackReason(id: string, reason: string): Promise<FeedbackEvent>;
  listFeedbackEvents(since: string | null, unreadOnly?: boolean, before?: string | null): Promise<FeedbackEvent[]>;
  listAgentTitles(): Promise<AgentTitle[]>;
  markFeedbackLearned(input: {
    ids?: string[];
    until?: string;
    learnedAt: string;
  }): Promise<{ marked: number; event_ids: string[]; item_ids: string[]; learned_at: string | null }>;
  latestLearningBatch(): Promise<{ learned_at: string; event_count: number; event_ids: string[]; item_ids: string[] } | null>;
  listSaves(): Promise<{ item_id: string; created_at: string }[]>;
  listSavesFor(ids: string[]): Promise<{ item_id: string; created_at: string }[]>;
  listSavedPage(offset: number, limit: number): Promise<{ rows: { item_id: string; created_at: string }[]; total: number }>;
  insertSave(itemId: string): Promise<void>;
  listDismissals(): Promise<Dismissal[]>;
  upsertDismissal(itemId: string, reason: string): Promise<Dismissal>;
  insertPurchase(itemId: string, note: string): Promise<PurchaseRecordRow>;
  findPurchase(id: string): Promise<{ id: string } | null>;
  listCloset(): Promise<ClosetItem[]>;
  listClosetPage(offset: number, limit: number): Promise<{ items: ClosetItem[]; total: number }>;
  insertCloset(input: NewClosetItem): Promise<ClosetItem>;
  /** Reserve today's UTC cap for this account. Over the cap, the row is unchanged. */
  consumeQuota(input: QuotaUse): Promise<QuotaSnapshot>;
  /** Amount 0 reads today's counter. Over the cap, the counters stay put. */
  consumeClassQuota(input: ClassQuotaUse): Promise<ClassQuotaSnapshot>;
  countConnections(): Promise<{ count: number; grantIds: string[] }>;
  /** Append one telemetry row. Setup rows with once=true insert only the first time. */
  recordToolEvent(input: ToolEventWrite): Promise<void>;
  /** The unanswered scan request, or null when the bot has already written picks. */
  getPendingScan(): Promise<PendingScanRow | null>;
  savePendingScan(input: PendingScanRow): Promise<PendingScanRow>;
  /** Mark the open scan answered. Returns false when nothing was pending. */
  fulfillPendingScan(fulfilledAt: string): Promise<boolean>;
  /** Grant id of the connection using this database, when the request has one. */
  writerGrantId(): string | null;
  getAccountSettings(): Promise<AccountStored | null>;
  saveAccountSettings(patch: Partial<AccountStored>): Promise<AccountStored>;
  getConnectionSettings(grantId: string): Promise<ConnectionStored | null>;
  saveConnectionSettings(grantId: string, patch: {
    settings?: AgentSettings | null;
    paused_at?: string | null;
    label?: string | null;
    agent_name?: string | null;
  }): Promise<ConnectionStored>;
  countBotItemsSince(since: string): Promise<number>;
  findItemByCanonical(canonical: string): Promise<UserItem | null>;
  isDismissed(itemId: string): Promise<boolean>;
}
