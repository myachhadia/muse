import type {
  Brand,
  ClosetItem,
  FeedbackEvent,
  LearnedPreferences,
  Money,
  PurchaseRecord,
  Storefront,
  StorefrontItem,
  Style,
  TasteSummary,
  UserItem,
} from "../../supabase/types.ts";
import { currentAgent } from "./agent-identity.ts";
import { TOOL_CLASSES, agentRoom, loadLimits, readSwitchFor } from "./limits.ts";
import { CATEGORY_LIST, canonicalCategory, canonicalSubcategory, inferSubcategory } from "./categories.ts";
import { NotFoundError, type RecommendationWrite, type UserDb } from "./db.ts";
import {
  FEEDBACK_READ_LIMIT,
  RACK_PAGE_SIZE,
  STOREFRONT_READ_LIMIT,
  storedItemCap,
} from "./quota.ts";
import {
  SETTINGS_VERSION,
  canonicalUrl,
  effectiveSettings,
  itemWriteCode,
  writeErrorSentence,
  type WriteErrorCode,
} from "./settings.ts";
import {
  normalizeLabel,
  type AddRecommendationsInput,
  type ClosetItemInput,
  type DismissItemInput,
  type RecommendationItemInput,
  type RecordPurchaseInput,
  type SaveItemInput,
} from "./schemas.ts";

const storefrontNotes = {
  price: "null means unknown",
  stock: "unknown",
  reviews: "unknown",
  buyable: "false until suitable-size availability is known",
  retailer_page: "opening the link is not a purchase",
} as const;

export class CategoryError extends Error {
  constructor() {
    super(`category must be one of: ${CATEGORY_LIST}`);
    this.name = "CategoryError";
  }
}

function storedCategory(value: string | null | undefined): string | null | undefined {
  if (value === undefined) return undefined;
  if (value == null || value === "") return null;
  const canonical = canonicalCategory(value);
  if (!canonical) throw new CategoryError();
  return canonical;
}

function storedSubcategory(category: string | null | undefined, value: string | null | undefined): string | null | undefined {
  if (value === undefined) return undefined;
  if (value == null || value === "") return null;
  if (!category) return value;
  return canonicalSubcategory(category, value) ?? value;
}

export async function getTasteSummary(db: UserDb, firstName?: string | null): Promise<TasteSummary> {
  const [row, learned] = await Promise.all([db.getProfile(), learnedPreferences(db)]);
  const first_name = firstName || null;
  if (!row) return { summary: "", own_words: null, updated_at: null, first_name, learned };
  return { summary: row.taste_summary, own_words: row.own_words, updated_at: row.updated_at, first_name, learned };
}

export class NotLeadError extends Error {
  readonly code = "not_lead" as const;
  constructor() {
    super(writeErrorSentence("not_lead"));
    this.name = "NotLeadError";
  }
}

export interface ItemRejection {
  index: number;
  url: string;
  code: WriteErrorCode;
  message: string;
}

export async function updateTasteSummary(db: UserDb, summary: string, firstName?: string | null): Promise<TasteSummary> {
  const scoped = await currentAgent();
  const grantId = scoped?.grantId ?? db.writerGrantId();
  const account = await db.getAccountSettings();
  if (grantId && account?.lead_grant_id && account.lead_grant_id !== grantId) throw new NotLeadError();
  if (grantId && !account?.lead_grant_id) await db.saveAccountSettings({ lead_grant_id: grantId });
  const row = await db.upsertProfile(summary);
  const learned = await learnedPreferences(db);
  return { summary: row.taste_summary, own_words: row.own_words, updated_at: row.updated_at, first_name: firstName || null, learned };
}

export async function listBrands(db: UserDb): Promise<(Brand & { agent_made: boolean })[]> {
  return sortByName(await db.listBrands()).map((brand) => ({
    ...brand,
    agent_made: Boolean(brand.actor_grant_id),
  }));
}

export async function addBrand(db: UserDb, name: string): Promise<{ brand: Brand; already_present: boolean }> {
  const label = normalizeLabel(name);
  const existing = (await db.listBrands()).find((brand) => brand.name.toLowerCase() === label.toLowerCase());
  if (existing) return { brand: existing, already_present: true };
  return { brand: await db.insertBrand(label), already_present: false };
}

export async function removeBrand(db: UserDb, name: string): Promise<{ removed: boolean; name: string }> {
  const label = normalizeLabel(name);
  const existing = (await db.listBrands()).find((brand) => brand.name.toLowerCase() === label.toLowerCase());
  if (!existing) return { removed: false, name: label };
  await db.deleteBrand(existing.id);
  return { removed: true, name: existing.name };
}

export async function listStyles(db: UserDb): Promise<(Style & { agent_made: boolean })[]> {
  return sortByName(await db.listStyles()).map((style) => ({
    ...style,
    agent_made: Boolean(style.actor_grant_id),
  }));
}

export async function addStyle(db: UserDb, name: string): Promise<{ style: Style; already_present: boolean }> {
  const label = normalizeLabel(name);
  const existing = (await db.listStyles()).find((style) => style.name.toLowerCase() === label.toLowerCase());
  if (existing) return { style: existing, already_present: true };
  return { style: await db.insertStyle(label), already_present: false };
}

export async function removeStyle(db: UserDb, name: string): Promise<{ removed: boolean; name: string }> {
  const label = normalizeLabel(name);
  const existing = (await db.listStyles()).find((style) => style.name.toLowerCase() === label.toLowerCase());
  if (!existing) return { removed: false, name: label };
  await db.deleteStyle(existing.id);
  return { removed: true, name: existing.name };
}

export async function saveItem(db: UserDb, input: SaveItemInput): Promise<{ item: UserItem; saved: true }> {
  const existing = await db.findItemByUrl(input.url);
  const images = storedImages(input, existing);
  const item = existing
    ? await db.updateItem(existing.id, {
        title: input.title,
        image_url: images.image_url,
        image_urls: images.image_urls,
        brand_name: input.brand_name,
        category: storedCategory(input.category),
        subcategory: storedSubcategory(storedCategory(input.category) ?? null, input.subcategory),
        price: input.price,
      })
    : await db.insertItem({
        url: input.url,
        title: input.title,
        price: input.price ?? null,
        image_url: images.image_url,
        image_urls: images.image_urls,
        brand_name: input.brand_name ?? null,
        category: storedCategory(input.category ?? null),
        subcategory: storedSubcategory(storedCategory(input.category ?? null) ?? null, input.subcategory ?? null),
      });
  await db.insertSave(item.id);
  await db.insertFeedback({
    item_id: item.id,
    action: "save",
    reason: "",
    note: "",
    reasons: [],
    agent_grant_id: item.agent_grant_id ?? null,
    actor_grant_id: db.writerGrantId(),
  });
  return { item, saved: true };
}

export async function dismissItem(
  db: UserDb,
  input: DismissItemInput,
): Promise<{ item_id: string; reason: string; dismissed: true }> {
  const item = await resolveItem(db, input);
  const dismissal = await db.upsertDismissal(item.id, input.reason);
  await db.insertFeedback({
    item_id: item.id,
    action: "dismiss",
    reason: input.reason,
    note: input.note ?? "",
    reasons: input.reasons ?? [],
    agent_grant_id: item.agent_grant_id ?? null,
    actor_grant_id: db.writerGrantId(),
  });
  return { item_id: dismissal.item_id, reason: dismissal.reason, dismissed: true };
}

export async function listSaved(db: UserDb): Promise<{
  items: (UserItem & { saved: true; dismissed: boolean; dismissal_reason: string | null })[];
  total: number;
  has_more: boolean;
}> {
  const page = await db.listSavedPage(0, RACK_PAGE_SIZE);
  const [items, dismissals] = await Promise.all([
    db.findItemsByIds(page.rows.map((row) => row.item_id)),
    db.listDismissals(),
  ]);
  const byId = new Map(items.map((item) => [item.id, item]));
  const dismissed = new Map(dismissals.map((row) => [row.item_id, row.reason]));
  const saved = page.rows
    .map((row) => {
      const item = byId.get(row.item_id);
      if (!item) return null;
      return {
        ...item,
        saved: true as const,
        dismissed: dismissed.has(item.id),
        dismissal_reason: dismissed.get(item.id) ?? null,
      };
    })
    .filter((item) => item !== null);
  return { items: saved, total: page.total, has_more: page.total > saved.length };
}

export async function getStorefront(db: UserDb, limit?: number): Promise<Storefront> {
  const cap = Math.min(limit ?? STOREFRONT_READ_LIMIT, STOREFRONT_READ_LIMIT);
  const page = await db.listActiveItems(cap);
  const [taste, brands, styles, saves, pending] = await Promise.all([
    getTasteSummary(db),
    listBrands(db),
    listStyles(db),
    db.listSavesFor(page.items.map((item) => item.id)),
    db.getPendingScan(),
  ]);
  const ranked = rankStorefront({
    items: page.items,
    savedIds: new Set(saves.map((row) => row.item_id)),
    dismissedIds: new Set(),
    brands: brands.map((brand) => brand.name),
    styles: styles.map((style) => style.name),
    limit: cap,
  });
  return {
    taste_summary: taste.summary,
    brands: brands.map((brand) => brand.name),
    styles: styles.map((style) => style.name),
    feed: "recommendations",
    empty: ranked.length === 0,
    items: ranked,
    total_active_items: page.totalActive,
    pending_scan: pending,
    notes: storefrontNotes,
  };
}

async function makeRoom(db: UserDb, extra: number): Promise<void> {
  let pending = extra;
  for (let round = 0; round < 6 && pending > 0; round += 1) {
    const ids = await db.listPrunableDismissed(Math.min(pending, 100));
    if (!ids.length) return;
    const deleted = await db.deleteItems(ids);
    if (!deleted) return;
    pending -= deleted;
  }
}

function rejectItem(index: number, url: string, code: WriteErrorCode): ItemRejection {
  return { index, url, code, message: writeErrorSentence(code) };
}

function onRack(item: UserItem, dismissed: boolean, now: number): boolean {
  if (dismissed) return false;
  if (item.source === "user") return true;
  if (!item.expires_at) return true;
  const expiry = Date.parse(item.expires_at);
  return Number.isNaN(expiry) || expiry > now;
}

export async function addRecommendations(
  db: UserDb,
  input: AddRecommendationsInput,
): Promise<{ items: UserItem[]; rejected: ItemRejection[] }> {
  const scoped = await currentAgent();
  const grantId = scoped?.grantId ?? db.writerGrantId();
  if (input.contract_version != null && input.contract_version !== SETTINGS_VERSION) {
    return {
      items: [],
      rejected: input.items.map((entry, index) => rejectItem(index, entry.url, "stale_contract")),
    };
  }
  const account = await db.getAccountSettings();
  const connection = grantId ? await db.getConnectionSettings(grantId) : null;
  const settings = effectiveSettings({
    account,
    agent: connection?.settings ?? null,
    pausedAt: connection?.paused_at ?? null,
  });
  if (settings.paused) {
    return {
      items: [],
      rejected: input.items.map((entry, index) => rejectItem(index, entry.url, "paused")),
    };
  }
  const attributed = Boolean(grantId);
  if (grantId) {
    const connections = await db.countConnections();
    const room = agentRoom(connections.count, loadLimits().agents_per_account, connections.grantIds.includes(grantId));
    const roomCode = room.code;
    if (roomCode) {
      return {
        items: [],
        rejected: input.items.map((entry, index) => rejectItem(index, entry.url, roomCode)),
      };
    }
  }
  const runLimit = attributed ? settings.picks_per_run : 25;
  const budget = attributed || account?.weekly_budget != null ? settings.weekly_budget : Number.POSITIVE_INFINITY;
  const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
  let used = await db.countBotItemsSince(since);
  let stored = await db.countBotItems();
  const cap = storedItemCap();
  const items: UserItem[] = [];
  const rejected: ItemRejection[] = [];
  let acceptedRun = 0;
  let wrote = false;
  const now = Date.now();
  for (let index = 0; index < input.items.length; index += 1) {
    const entry = input.items[index];
    if (!entry) continue;
    const early = itemWriteCode(entry, settings);
    if (early) {
      rejected.push(rejectItem(index, entry.url, early));
      continue;
    }
    const canonical = canonicalUrl(entry.url);
    if (!canonical) {
      rejected.push(rejectItem(index, entry.url, "bad_link"));
      continue;
    }
    const existing = (await db.findItemByCanonical(canonical)) ?? (await db.findItemByUrl(entry.url));
    const dismissed = existing ? await db.isDismissed(existing.id) : false;
    if (existing && onRack(existing, dismissed, now)) {
      rejected.push(rejectItem(index, entry.url, "duplicate"));
      continue;
    }
    if (acceptedRun >= runLimit) {
      rejected.push(rejectItem(index, entry.url, "over_run"));
      continue;
    }
    const isNew = !existing;
    if (isNew && used >= budget) {
      rejected.push(rejectItem(index, entry.url, "over_budget"));
      continue;
    }
    if (isNew && stored >= cap) {
      await makeRoom(db, 1);
      stored = await db.countBotItems();
      if (stored >= cap) {
        rejected.push(rejectItem(index, entry.url, "rack_full"));
        continue;
      }
    }
    const write: RecommendationWrite = { ...recommendationWrite(entry, existing), canonical_url: canonical };
    const row = existing ? await db.updateRecommendation(existing.id, write) : await db.insertRecommendation(write);
    wrote = true;
    acceptedRun += 1;
    if (isNew) {
      used += 1;
      stored += 1;
    }
    items.push(row);
  }
  if (wrote) await db.fulfillPendingScan(new Date().toISOString());
  return { items, rejected };
}

export async function markFeedbackLearned(
  db: UserDb,
  input: { ids?: string[]; until?: string },
): Promise<{ marked: number; event_ids: string[]; item_ids: string[]; learned_at: string | null }> {
  return db.markFeedbackLearned({ ...input, learnedAt: new Date().toISOString() });
}

export async function clearRecommendations(db: UserDb): Promise<{ cleared: number }> {
  const cleared = await db.clearRecommendations(new Date().toISOString());
  return { cleared };
}

function reactionName(action: string): "saved" | "bought" | "dismissed" | null {
  if (action === "save" || action === "like") return "saved";
  if (action === "purchase") return "bought";
  if (action === "dismiss") return "dismissed";
  return null;
}

function personWords(event: FeedbackEvent): string | null {
  const note = event.note.trim();
  if (note && note !== "No reason given") return note;
  const reason = event.reason.trim();
  if (reason && reason !== "No reason given") return reason;
  return null;
}

function retailerOf(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname.replace(/^www\./, "") || null;
  } catch {
    return null;
  }
}

export async function listFeedback(
  db: UserDb,
  sinceOrOptions?: string | { since?: string; before?: string; unreadOnly?: boolean },
): Promise<{
  cursor: string | null;
  has_more: boolean;
  events: (FeedbackEvent & {
    title: string | null;
    url: string | null;
    brand_name: string | null;
    category: string | null;
    price: Money | null;
    reaction: "saved" | "bought" | "dismissed" | null;
    reason_text: string | null;
    reacted_at: string;
    agent_made: boolean;
    picked_by_you: boolean;
    picked_by_label: string | null;
    your_pick_note: string | null;
  })[];
}> {
  const options =
    typeof sinceOrOptions === "string" || sinceOrOptions == null
      ? { since: sinceOrOptions ?? undefined, before: undefined, unreadOnly: false }
      : sinceOrOptions;
  const scoped = await currentAgent();
  const grantId = scoped?.grantId ?? db.writerGrantId();
  const [loaded, titles] = await Promise.all([
    db.listFeedbackEvents(options.since ?? null, options.unreadOnly === true, options.before ?? null),
    db.listAgentTitles(),
  ]);
  const events = withSaveReasons(loaded.filter((event) => event.action !== "context"))
    .sort((left, right) => left.created_at.localeCompare(right.created_at) || (left.updated_at ?? "").localeCompare(right.updated_at ?? ""));
  const page = events.slice(0, FEEDBACK_READ_LIMIT);
  const items = await db.findItemsByIds(page.flatMap((event) => (event.item_id ? [event.item_id] : [])));
  const byId = new Map(items.map((item) => [item.id, item]));
  const titleByGrant = new Map(titles.map((row) => [row.grant_id, row.label || row.agent_name || null]));
  const last = page[page.length - 1];
  const cursorStamp = last
    ? [last.created_at, last.updated_at].filter((value): value is string => Boolean(value)).sort().at(-1) ?? null
    : null;
  return {
    cursor: cursorStamp ?? options.since ?? null,
    has_more: events.length > FEEDBACK_READ_LIMIT,
    events: page.map((event) => {
      const item = event.item_id ? byId.get(event.item_id) : undefined;
      const grant = item?.agent_grant_id ?? event.agent_grant_id ?? null;
      const yours = Boolean(grantId && grant && grant === grantId);
      const addedByPerson = item?.source === "user";
      const reaction = reactionName(event.action);
      const piece = item
        ? {
            title: item.title,
            brand: item.brand_name,
            retailer: retailerOf(item.url),
            category: item.category,
            subcategory: item.subcategory,
            colors: item.available_color ? [item.available_color] : null,
            price: item.price?.amount ?? null,
            currency: item.price?.currency ?? null,
            url: item.url,
            image_url: item.image_url,
          }
        : null;
      return {
        ...event,
        kind: event.action,
        item: piece && item ? { id: item.id, ...piece } : null,
        title: item?.title ?? null,
        url: item?.url ?? null,
        brand_name: item?.brand_name ?? null,
        category: item?.category ?? null,
        price: item?.price ?? null,
        reaction,
        agent_made: Boolean(event.actor_grant_id),
        reason_text: personWords(event),
        reacted_at: event.created_at,
        picked_by_you: yours,
        picked_by_label: addedByPerson ? "You" : yours ? null : (grant ? titleByGrant.get(grant) ?? item?.agent_name ?? null : null),
        your_pick_note: yours ? item?.why_picked ?? null : null,
      };
    }),
  };
}

export async function prepareRead(db: UserDb, name: string): Promise<{ hidePurchases: boolean }> {
  const key = readSwitchFor(name);
  const grantId = (await currentAgent())?.grantId ?? db.writerGrantId();
  const account = await db.getAccountSettings();
  const connection = grantId ? await db.getConnectionSettings(grantId) : null;
  const settings = effectiveSettings({
    account,
    agent: connection?.settings ?? null,
    pausedAt: connection?.paused_at ?? null,
  });
  if (key && !settings.context_reads[key]) {
    const error = new Error(writeErrorSentence("reads_off"));
    error.name = "ReadClosedError";
    throw error;
  }
  return { hidePurchases: name === "list_feedback" && !settings.context_reads.purchases };
}

const PROMPT_VERSION = 1;
const FIRST_RUN_NOTE = "Write 3 real picks with photos. This account has no accepted photo pick yet.";

function hasAcceptedPhotoPick(items: UserItem[]): boolean {
  return items.some((item) => item.source === "bot" && typeof item.image_url === "string" && item.image_url.startsWith("https://"));
}

export function nextUtcMidnight(now: Date = new Date()): string {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1)).toISOString();
}

export interface UsageCount {
  cap: number;
  used: number;
  remaining: number;
}

export interface UsageSnapshot {
  plan: "free";
  upgrade: null;
  agents: UsageCount;
  classes: Record<(typeof TOOL_CLASSES)[number], UsageCount>;
  picks: { today: UsageCount; stored: UsageCount };
  resets_at: string;
}

/** The numbers GET /usage and get_rules both return. Reads counters with amount 0. */
export async function readAccountUsage(db: UserDb): Promise<UsageSnapshot & {
  globalUsed: number;
  items: UserItem[];
  grantIds: string[];
}> {
  const limits = loadLimits();
  const since = `${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`;
  const [items, picksToday, connections, classes] = await Promise.all([
    db.listItems(),
    db.countBotItemsSince(since),
    db.countConnections(),
    Promise.all(TOOL_CLASSES.map(async (className) => {
      const snap = await db.consumeClassQuota({ className, amount: 0 });
      return {
        className,
        cap: limits.calls[className],
        used: snap.used,
        remaining: Math.max(0, limits.calls[className] - snap.used),
        global_used: snap.global_used,
      };
    })),
  ]);
  const stored = items.filter((item) => item.source === "bot").length;
  const classCounts = Object.fromEntries(classes.map((row) => [row.className, {
    cap: row.cap,
    used: row.used,
    remaining: row.remaining,
  }])) as UsageSnapshot["classes"];
  return {
    plan: "free",
    upgrade: null,
    agents: {
      cap: limits.agents_per_account,
      used: connections.count,
      remaining: Math.max(0, limits.agents_per_account - connections.count),
    },
    classes: classCounts,
    picks: {
      today: {
        cap: limits.picks_per_account_per_day,
        used: picksToday,
        remaining: Math.max(0, limits.picks_per_account_per_day - picksToday),
      },
      stored: {
        cap: limits.picks_stored_per_account,
        used: stored,
        remaining: Math.max(0, limits.picks_stored_per_account - stored),
      },
    },
    resets_at: nextUtcMidnight(),
    globalUsed: classes[0]?.global_used ?? 0,
    items,
    grantIds: connections.grantIds,
  };
}

export async function getRules(db: UserDb) {
  const limits = loadLimits();
  const grantId = (await currentAgent())?.grantId ?? db.writerGrantId();
  const account = await db.getAccountSettings();
  const connection = grantId ? await db.getConnectionSettings(grantId) : null;
  const settings = effectiveSettings({
    account,
    agent: connection?.settings ?? null,
    pausedAt: connection?.paused_at ?? null,
  });
  const usage = await readAccountUsage(db);
  const already = Boolean(grantId && usage.grantIds.includes(grantId));
  const agents = agentRoom(usage.agents.used, limits.agents_per_account, already);
  const blocked: string[] = [];
  if (TOOL_CLASSES.some((className) => usage.classes[className].remaining === 0)) blocked.push("over_daily_limit");
  if (limits.mcp_calls_per_day - usage.globalUsed <= 0) blocked.push("over_global_limit");
  if (agents.code) blocked.push(agents.code);
  return {
    contract_version: limits.contract_version,
    paused: settings.paused,
    weekly_budget: settings.weekly_budget,
    picks_per_run: settings.picks_per_run,
    currency: settings.currency,
    region: settings.region,
    focus_categories: settings.focus_categories,
    context_reads: settings.context_reads,
    picks_stored: usage.picks.stored,
    picks_stored_global: limits.picks_stored_global,
    picks_today: usage.picks.today,
    agents: {
      ...usage.agents,
      code: agents.code,
    },
    classes: usage.classes,
    plan: usage.plan,
    upgrade: usage.upgrade,
    prompt_version: PROMPT_VERSION,
    run: {
      picks_this_run: settings.picks_per_run,
      photo_required: true,
      currency: settings.currency,
      region: settings.region,
      categories: settings.focus_categories,
      paused: settings.paused,
      first_run: hasAcceptedPhotoPick(usage.items) ? null : FIRST_RUN_NOTE,
    },
    global_calls: {
      cap: limits.mcp_calls_per_day,
      used: usage.globalUsed,
      remaining: Math.max(0, limits.mcp_calls_per_day - usage.globalUsed),
    },
    resets_at: usage.resets_at,
    blocked,
  };
}

export function rankStorefront(input: {
  items: UserItem[];
  savedIds: Set<string>;
  dismissedIds: Set<string>;
  brands: string[];
  styles: string[];
  limit: number;
}): StorefrontItem[] {
  const brands = input.brands.map((brand) => brand.toLowerCase());
  const styles = input.styles.map((style) => style.toLowerCase()).filter((style) => style.length >= 3);
  return input.items
    .filter((item) => !input.dismissedIds.has(item.id))
    .map((item) => {
      const title = item.title.toLowerCase();
      const brand = item.brand_name?.toLowerCase() ?? "";
      let score = 0;
      if (brands.some((name) => name === brand || title.includes(name))) score += 2;
      if (styles.some((name) => title.includes(name))) score += 1;
      if (input.savedIds.has(item.id)) score += 1;
      if (item.source === "user") score += 5;
      return { item, score };
    })
    .sort((left, right) => right.score - left.score || right.item.created_at.localeCompare(left.item.created_at))
    .slice(0, input.limit)
    .map(({ item }) => ({
      ...item,
      saved: input.savedIds.has(item.id),
      user_added: item.source === "user",
      stock: null,
      reviews: null,
      rating: null,
      buyable: { ok: false as const, reason: "availability_unknown" as const },
    }));
}

export async function recordPurchase(db: UserDb, input: RecordPurchaseInput): Promise<PurchaseRecord> {
  const item = await resolveItem(db, input);
  const row = await db.insertPurchase(item.id, input.note ?? "");
  await db.insertFeedback({
    item_id: item.id,
    action: "purchase",
    reason: "",
    note: input.note ?? "",
    reasons: [],
    agent_grant_id: item.agent_grant_id ?? null,
    actor_grant_id: db.writerGrantId(),
  });
  return {
    ...row,
    order_placed: false,
    payment_captured: false,
  };
}

export async function addClosetItem(db: UserDb, input: ClosetItemInput): Promise<ClosetItem> {
  if (input.item_id) {
    const item = await db.findItemById(input.item_id);
    if (!item) throw new NotFoundError("Item");
  }
  if (input.purchase_record_id) {
    const purchase = await db.findPurchase(input.purchase_record_id);
    if (!purchase) throw new NotFoundError("Purchase record");
  }
  const closet = await db.insertCloset({
    title: input.title,
    url: input.url ?? null,
    note: input.note ?? "",
    item_id: input.item_id ?? null,
    purchase_record_id: input.purchase_record_id ?? null,
  });
  if (closet.item_id) {
    await db.insertFeedback({
      item_id: closet.item_id,
      action: "closet_add",
      reason: "",
      note: closet.note,
      reasons: [],
    });
  }
  return closet;
}

export async function listClosetItems(db: UserDb): Promise<{ items: ClosetItem[]; total: number; has_more: boolean }> {
  const page = await db.listClosetPage(0, RACK_PAGE_SIZE);
  return { items: page.items, total: page.total, has_more: page.total > page.items.length };
}

async function resolveItem(
  db: UserDb,
  input: { item_id?: string; url?: string; title?: string },
): Promise<UserItem> {
  if (input.item_id) {
    const item = await db.findItemById(input.item_id);
    if (!item) throw new NotFoundError("Item");
    return item;
  }
  if (!input.url) throw new NotFoundError("Item");
  const existing = await db.findItemByUrl(input.url);
  if (existing) return existing;
  if (!input.title) throw new NotFoundError("Item title");
  return db.insertItem({
    url: input.url,
    title: input.title,
    price: null,
    image_url: null,
    brand_name: null,
  });
}

function sortByName<T extends { name: string }>(rows: T[]): T[] {
  return [...rows].sort((left, right) => left.name.localeCompare(right.name));
}

function recommendationSubcategory(input: RecommendationItemInput, existing: UserItem | null): string | null {
  const category = storedCategory(input.category) ?? existing?.category ?? null;
  const sent = input.subcategory;
  if (sent !== undefined && sent !== null && String(sent).trim() !== "") {
    return storedSubcategory(category, sent) ?? null;
  }
  if (existing?.subcategory) return existing.subcategory;
  return inferSubcategory(category, input.title);
}

function recommendationWrite(input: RecommendationItemInput, existing: UserItem | null): RecommendationWrite {
  const price = input.price === undefined ? (existing?.price ?? null) : input.price;
  const images = storedImages(input, existing);
  return {
    url: input.url,
    title: input.title,
    price,
    image_url: images.image_url,
    image_urls: images.image_urls,
    brand_name: input.brand === undefined ? (existing?.brand_name ?? null) : normalizeLabelOrNull(input.brand),
    category: storedCategory(input.category) ?? "",
    subcategory: recommendationSubcategory(input, existing),
    why_picked: input.why_picked.trim(),
    recommendation_source: input.source.trim(),
    expires_at: input.expires_at === undefined ? null : input.expires_at,
    available_size: input.available_size ?? null,
    available_color: input.available_color ?? null,
    availability_confirmed_at: input.availability_confirmed_at ?? null,
  };
}

export function normalizeImageList(
  primary: string | null | undefined,
  extras: string[] | null | undefined,
): { image_url: string | null; image_urls: string[] } {
  const urls: string[] = [];
  const push = (value: string | null | undefined) => {
    if (!value) return;
    let parsed: URL;
    try {
      parsed = new URL(value);
    } catch {
      return;
    }
    if (parsed.protocol !== "https:" || parsed.username || parsed.password) return;
    const text = parsed.toString();
    if (text.length > 2000 || urls.includes(text) || urls.length >= 8) return;
    urls.push(text);
  };
  push(primary);
  for (const url of extras ?? []) push(url);
  const image_url = primary === undefined ? (urls[0] ?? null) : primary || urls[0] || null;
  return { image_url, image_urls: urls };
}

function storedImages(
  input: { image_url?: string | null; image_urls?: string[] },
  existing: UserItem | null,
): { image_url: string | null; image_urls: string[] } {
  if (input.image_url === undefined && input.image_urls === undefined) {
    return {
      image_url: existing?.image_url ?? null,
      image_urls: existing?.image_urls ?? [],
    };
  }
  return normalizeImageList(
    input.image_url === undefined ? existing?.image_url : input.image_url,
    input.image_urls === undefined ? existing?.image_urls : input.image_urls,
  );
}

function normalizeLabelOrNull(value: string | null): string | null {
  if (value === null) return null;
  return normalizeLabel(value);
}

async function learnedPreferences(db: UserDb): Promise<LearnedPreferences> {
  const events = await db.listFeedbackEvents(null);
  const recent = events.slice(-50);
  const items = await db.findItemsByIds(recent.flatMap((event) => (event.item_id ? [event.item_id] : [])));
  const byId = new Map(items.map((item) => [item.id, item]));
  const brands = new Map<string, { signals: Set<string>; count: number }>();
  const categories = new Map<string, { signals: Set<string>; count: number }>();
  const prices = new Map<string, { signals: Set<string>; count: number }>();
  for (const event of recent) {
    if (event.action === "context" || event.actor_grant_id) continue;
    const signals = feedbackSignals(event);
    if (!signals.length) continue;
    const item = event.item_id ? byId.get(event.item_id) : undefined;
    addLearned(brands, item?.brand_name?.trim() || "Unknown brand", signals);
    addLearned(categories, item?.category?.trim() || "Uncategorized", signals);
    addLearned(prices, priceLabel(item?.price ?? null), signals);
  }
  return {
    brands: topLearned(brands).map((row) => ({ brand: row.name, signals: row.signals, count: row.count })),
    categories: topLearned(categories).map((row) => ({ category: row.name, signals: row.signals, count: row.count })),
    prices: topLearned(prices).map((row) => ({ price: row.name, signals: row.signals, count: row.count })),
  };
}

function reasonForAgent(event: FeedbackEvent): string {
  const reason = event.reason.trim();
  if (reason && reason !== "No reason given") return event.reason;
  if ((event.action === "save" || event.action === "like") && event.note.trim()) return event.note.trim();
  return event.reason;
}

function withSaveReasons(events: FeedbackEvent[]): FeedbackEvent[] {
  const loves = new Map<string, string[]>();
  for (const event of events) {
    if (event.action !== "like" || !event.item_id) continue;
    const text = event.reason.trim() || event.note.trim();
    if (!text || text === "No reason given") continue;
    const list = loves.get(event.item_id) ?? [];
    if (!list.includes(text)) list.push(text);
    loves.set(event.item_id, list);
  }
  return events.map((event) => {
    let reason = reasonForAgent(event);
    if (event.action === "save" && event.item_id) {
      const extra = (loves.get(event.item_id) ?? []).filter((text) => !reason.includes(text));
      if (extra.length) {
        const base = reason.trim().replace(/[.\s]+$/, "");
        reason = [base, ...extra].filter(Boolean).join(". ");
      }
    }
    return reason === event.reason ? event : { ...event, reason };
  });
}

function feedbackSignals(event: FeedbackEvent): string[] {
  const chips = event.reasons.map((reason) => reason.trim()).filter((reason) => reason && reason !== "No reason given");
  if (chips.length) return chips.slice(0, 6);
  const reason = event.reason.trim();
  if (reason && reason !== "No reason given") return [reason.slice(0, 80)];
  const note = event.note.trim();
  if (note) return [note.slice(0, 80)];
  return [];
}

function addLearned(groups: Map<string, { signals: Set<string>; count: number }>, name: string, signals: string[]): void {
  const group = groups.get(name) ?? { signals: new Set<string>(), count: 0 };
  group.count += 1;
  for (const signal of signals) {
    if (group.signals.size < 6) group.signals.add(signal);
  }
  groups.set(name, group);
}

function topLearned(groups: Map<string, { signals: Set<string>; count: number }>): { name: string; signals: string[]; count: number }[] {
  return [...groups.entries()]
    .map(([name, group]) => ({ name, signals: [...group.signals], count: group.count }))
    .sort((left, right) => right.count - left.count || left.name.localeCompare(right.name))
    .slice(0, 8);
}

function priceLabel(price: Money | null): string {
  if (!price) return "unknown";
  return `${price.amount} ${price.currency}`;
}
