import type { Brand, ClosetItem, Dismissal, FeedbackEvent, PurchaseRecordRow, Style, UserItem } from "../../supabase/types.ts";
import { storedAgent, type AgentStamp } from "./agent-identity.ts";
import {
  NotFoundError,
  type ClassQuotaSnapshot,
  type ItemPatch,
  type NewClosetItem,
  type NewFeedback,
  type NewItem,
  type PendingScanRow,
  type QuotaSnapshot,
  type RecommendationWrite,
  type ToolEventWrite,
  type UserDb,
} from "./db.ts";
import { loadLimits, nextClassCount, toolEventDailyCap } from "./limits.ts";
import { DAILY_RECOMMENDATION_ITEM_LIMIT, DAILY_TOOL_CALL_LIMIT } from "./quota.ts";
import {
  canonicalUrl,
  emptyAccount,
  parseAccountSettings,
  parseAgentSettings,
  type AccountStored,
  type ConnectionStored,
} from "./settings.ts";

interface MemoryData {
  accounts: Map<string, AccountStored>;
  connections: Map<string, ConnectionStored>;
  profiles: Map<string, { taste_summary: string; own_words: string | null; updated_at: string }>;
  brands: (Brand & { userId: string })[];
  styles: (Style & { userId: string })[];
  items: (UserItem & { userId: string; canonical_url?: string | null })[];
  saves: { userId: string; item_id: string; created_at: string }[];
  dismissals: (Dismissal & { userId: string })[];
  purchases: (PurchaseRecordRow & { userId: string })[];
  closet: (ClosetItem & { userId: string })[];
  feedback: (FeedbackEvent & { userId: string; agent_read_at?: string | null })[];
  agentReads: { userId: string; eventId: string; clientId: string; learnedAt: string }[];
  batches: { userId: string; learned_at: string; event_count: number; event_ids: string[]; item_ids: string[] }[];
}

interface UsageRow {
  day: string;
  toolCalls: number;
  recommendationItems: number;
}

interface MemoryScan extends PendingScanRow {
  userId: string;
  fulfilled_at: string | null;
}

export function createMemoryDatabase(seed?: { globalCalls?: number }): {
  forUser(userId: string, agent?: { clientId: string; name?: string | null; grantId?: string | null }): UserDb;
  toolEvents(): ToolEventWrite[];
  /** Test helper: what the disconnected signal does to the stored connection row. */
  markDisconnected(userId: string, grantId: string): void;
} {
  const data: MemoryData = {
    accounts: new Map(),
    connections: new Map(),
    profiles: new Map(),
    brands: [],
    styles: [],
    items: [],
    saves: [],
    dismissals: [],
    purchases: [],
    closet: [],
    feedback: [],
    agentReads: [],
    batches: [],
  };
  const usage = new Map<string, UsageRow>();
  const classCounts = new Map<string, number>();
  let globalDay = seed?.globalCalls === undefined ? "" : new Date().toISOString().slice(0, 10);
  let globalCalls = seed?.globalCalls ?? 0;
  const scans = new Map<string, MemoryScan>();
  const toolEvents: (ToolEventWrite & { userId: string; createdAt: string })[] = [];

  function forUser(userId: string, agentInput?: { clientId: string; name?: string | null; grantId?: string | null }): UserDb {
    const agent: AgentStamp | null = storedAgent(agentInput);
    const writerGrantId = agentInput?.grantId?.trim() || null;
    const connectionKey = (grantId: string) => `${userId}\n${grantId}`;
    const learnedByThisAgent = (eventId: string) =>
      Boolean(agent && data.agentReads.some((row) => row.userId === userId && row.eventId === eventId && row.clientId === agent.clientId));
    return {
      async getProfile() {
        return data.profiles.get(userId) ?? null;
      },
      async upsertProfile(summary) {
        const current = data.profiles.get(userId);
        const row = {
          taste_summary: summary,
          own_words: current?.own_words ?? null,
          updated_at: new Date().toISOString(),
        };
        data.profiles.set(userId, row);
        return row;
      },
      async saveOwnWords(words) {
        const current = data.profiles.get(userId);
        const row = {
          taste_summary: current?.taste_summary ?? "",
          own_words: words,
          updated_at: new Date().toISOString(),
        };
        data.profiles.set(userId, row);
        return words;
      },
      async listBrands() {
        return data.brands.filter((row) => row.userId === userId).map(stripUser);
      },
      async insertBrand(name) {
        const row = {
          id: crypto.randomUUID(),
          userId,
          name,
          created_at: new Date().toISOString(),
          actor_grant_id: writerGrantId,
        };
        data.brands.push(row);
        return stripUser(row);
      },
      async deleteBrand(id) {
        const index = data.brands.findIndex((row) => row.userId === userId && row.id === id);
        if (index < 0) return false;
        data.brands.splice(index, 1);
        return true;
      },
      async listStyles() {
        return data.styles.filter((row) => row.userId === userId).map(stripUser);
      },
      async insertStyle(name) {
        const row = {
          id: crypto.randomUUID(),
          userId,
          name,
          created_at: new Date().toISOString(),
          actor_grant_id: writerGrantId,
        };
        data.styles.push(row);
        return stripUser(row);
      },
      async deleteStyle(id) {
        const index = data.styles.findIndex((row) => row.userId === userId && row.id === id);
        if (index < 0) return false;
        data.styles.splice(index, 1);
        return true;
      },
      async listItems() {
        return data.items.filter((row) => row.userId === userId).map(stripUser);
      },
      async listActiveItems(limit) {
        const dismissed = new Set(data.dismissals.filter((row) => row.userId === userId).map((row) => row.item_id));
        const now = Date.now();
        const active = data.items
          .filter((row) => row.userId === userId && !dismissed.has(row.id) && (row.source === "user" || !itemExpired(row.expires_at, now)))
          .sort((left, right) => right.created_at.localeCompare(left.created_at));
        return { items: active.slice(0, limit).map(stripUser), totalActive: active.length };
      },
      async findItemsByIds(ids) {
        const want = new Set(ids);
        return data.items.filter((row) => row.userId === userId && want.has(row.id)).map(stripUser);
      },
      async countBotItems() {
        return data.items.filter((row) => row.userId === userId && row.source === "bot").length;
      },
      async listPrunableDismissed(limit) {
        const saved = new Set(data.saves.filter((row) => row.userId === userId).map((row) => row.item_id));
        const closet = new Set(
          data.closet.filter((row) => row.userId === userId && row.item_id).map((row) => row.item_id as string),
        );
        const dismissed = new Set(data.dismissals.filter((row) => row.userId === userId).map((row) => row.item_id));
        return data.items
          .filter((row) => row.userId === userId && row.source === "bot" && dismissed.has(row.id) && !saved.has(row.id) && !closet.has(row.id))
          .sort((left, right) => left.created_at.localeCompare(right.created_at))
          .slice(0, limit)
          .map((row) => row.id);
      },
      async deleteItems(ids) {
        const saved = new Set(data.saves.filter((row) => row.userId === userId).map((row) => row.item_id));
        const closet = new Set(
          data.closet.filter((row) => row.userId === userId && row.item_id).map((row) => row.item_id as string),
        );
        const allowed = new Set(ids.filter((id) => !saved.has(id) && !closet.has(id)));
        const before = data.items.length;
        data.items = data.items.filter((row) => !(row.userId === userId && allowed.has(row.id)));
        data.dismissals = data.dismissals.filter((row) => !(row.userId === userId && allowed.has(row.item_id)));
        return before - data.items.length;
      },
      async findItemById(id) {
        return stripMaybe(data.items.find((row) => row.userId === userId && row.id === id));
      },
      async findItemByUrl(url) {
        return stripMaybe(data.items.find((row) => row.userId === userId && row.url === url));
      },
      async insertItem(input: NewItem) {
        const row = {
          id: crypto.randomUUID(),
          userId,
          source: "user" as const,
          external_id: null,
          url: input.url,
          title: input.title,
          price: input.price,
          image_url: input.image_url,
          image_urls: input.image_urls ?? [],
          brand_name: input.brand_name,
          category: input.category ?? null,
          subcategory: input.subcategory ?? null,
          why_picked: null,
          recommendation_source: null,
          expires_at: null,
          agent_client_id: null,
          agent_name: null,
          created_at: new Date().toISOString(),
        };
        data.items.push(row);
        return stripUser(row);
      },
      async insertRecommendation(input: RecommendationWrite) {
        const row = recommendationRow(userId, crypto.randomUUID(), input, agent, writerGrantId);
        data.items.push(row);
        return stripUser(row);
      },
      async updateRecommendation(id, input: RecommendationWrite) {
        const row = data.items.find((item) => item.userId === userId && item.id === id);
        if (!row) throw new NotFoundError("Item");
        const next = recommendationRow(userId, row.id, input, agent, writerGrantId);
        if (!writerGrantId) next.agent_grant_id = row.agent_grant_id ?? null;
        next.created_at = row.created_at;
        Object.assign(row, next);
        return stripUser(row);
      },
      async clearRecommendations(expiresAt) {
        let cleared = 0;
        for (const row of data.items) {
          if (row.userId !== userId || row.source !== "bot") continue;
          row.expires_at = expiresAt;
          cleared += 1;
        }
        return cleared;
      },
      async insertFeedback(input: NewFeedback) {
        if (input.action === "context") throw new NotFoundError("Feedback");
        if (!input.item_id || !data.items.some((item) => item.userId === userId && item.id === input.item_id)) {
          throw new NotFoundError("Item");
        }
        const row = {
          id: crypto.randomUUID(),
          userId,
          item_id: input.item_id,
          action: input.action,
          reason: input.reason,
          reasons: input.reasons,
          note: input.note,
          agent_grant_id: input.agent_grant_id ?? null,
          actor_grant_id: input.actor_grant_id ?? null,
          created_at: nextStamp(),
          updated_at: nextStamp(),
          agent_read_at: null,
        };
        data.feedback.push(row);
        return stripUser(row);
      },
      async updateFeedbackReason(id, reason) {
        const text = reason.replace(/\s+/g, " ").trim();
        if (text.length > 500) throw new NotFoundError("Feedback");
        const row = data.feedback.find((item) => item.userId === userId && item.id === id);
        if (!row) throw new NotFoundError("Feedback");
        row.reason = text;
        row.note = text;
        row.reasons = [];
        row.agent_read_at = null;
        row.updated_at = nextStamp();
        data.agentReads = data.agentReads.filter((read) => !(read.userId === userId && read.eventId === id));
        return stripUser(row);
      },
      async listFeedbackEvents(since, unreadOnly = false, before = null) {
        const cutoff = since ? Date.parse(since) : null;
        const older = before ? Date.parse(before) : null;
        return data.feedback
          .filter((row) => row.userId === userId)
          .filter((row) => row.action !== "context")
          .filter((row) => {
            if (!unreadOnly) return true;
            if (agent) return !learnedByThisAgent(row.id);
            return !row.agent_read_at;
          })
          .filter((row) => {
            if (cutoff === null || Number.isNaN(cutoff)) return true;
            const created = Date.parse(row.created_at);
            const updated = Date.parse(row.updated_at || row.created_at);
            return created > cutoff || updated > cutoff;
          })
          .filter((row) => {
            if (older === null || Number.isNaN(older)) return true;
            return Date.parse(row.created_at) < older;
          })
          .map(stripUser)
          .sort((left, right) => left.created_at.localeCompare(right.created_at));
      },
      async listAgentTitles() {
        const titles = [];
        for (const [key, row] of data.connections) {
          if (!key.startsWith(`${userId}\n`)) continue;
          titles.push({
            grant_id: key.slice(userId.length + 1),
            label: row.label ?? null,
            agent_name: row.agent_name ?? "",
          });
        }
        return titles.filter((row) => row.grant_id);
      },
      async markFeedbackLearned(input) {
        const until = input.until ? Date.parse(input.until) : null;
        const chosen = data.feedback.filter((row) => {
          if (row.userId !== userId) return false;
          if (agent ? learnedByThisAgent(row.id) : row.agent_read_at) return false;
          if (input.ids?.length && !input.ids.includes(row.id)) return false;
          if (until !== null && !Number.isNaN(until) && Date.parse(row.created_at) > until) return false;
          return Boolean(input.ids?.length || input.until);
        });
        if (!chosen.length) return { marked: 0, event_ids: [], item_ids: [], learned_at: null };
        for (const row of chosen) {
          if (!agent && !row.agent_read_at) row.agent_read_at = input.learnedAt;
          if (agent) {
            data.agentReads.push({
              userId,
              eventId: row.id,
              clientId: agent.clientId,
              learnedAt: input.learnedAt,
            });
          }
        }
        const batch = {
          userId,
          learned_at: input.learnedAt,
          event_count: chosen.length,
          event_ids: chosen.map((row) => row.id),
          item_ids: chosen.map((row) => row.item_id).filter((id): id is string => Boolean(id)),
        };
        data.batches.push(batch);
        return { marked: batch.event_count, event_ids: batch.event_ids, item_ids: batch.item_ids, learned_at: batch.learned_at };
      },
      async latestLearningBatch() {
        const mine = data.batches.filter((row) => row.userId === userId);
        const latest = mine[mine.length - 1];
        if (!latest) return null;
        return {
          learned_at: latest.learned_at,
          event_count: latest.event_count,
          event_ids: latest.event_ids,
          item_ids: latest.item_ids,
        };
      },
      async updateItem(id, patch: ItemPatch) {
        const row = data.items.find((item) => item.userId === userId && item.id === id);
        if (!row) throw new NotFoundError("Item");
        if (patch.title !== undefined) row.title = patch.title;
        if (patch.image_url !== undefined) row.image_url = patch.image_url;
        if (patch.image_urls !== undefined) row.image_urls = patch.image_urls;
        if (patch.brand_name !== undefined) row.brand_name = patch.brand_name;
        if (patch.category !== undefined) row.category = patch.category;
        if (patch.subcategory !== undefined) row.subcategory = patch.subcategory;
        if (patch.price !== undefined) row.price = patch.price;
        return stripUser(row);
      },
      async listSaves() {
        return data.saves
          .filter((row) => row.userId === userId)
          .map((row) => ({ item_id: row.item_id, created_at: row.created_at }));
      },
      async listSavesFor(ids) {
        const want = new Set(ids);
        return data.saves
          .filter((row) => row.userId === userId && want.has(row.item_id))
          .map((row) => ({ item_id: row.item_id, created_at: row.created_at }));
      },
      async listSavedPage(offset, limit) {
        const mine = data.saves
          .filter((row) => row.userId === userId)
          .sort((left, right) => right.created_at.localeCompare(left.created_at));
        return {
          rows: mine.slice(offset, offset + limit).map((row) => ({ item_id: row.item_id, created_at: row.created_at })),
          total: mine.length,
        };
      },
      async insertSave(itemId) {
        if (!data.items.some((item) => item.userId === userId && item.id === itemId)) {
          throw new NotFoundError("Item");
        }
        if (data.saves.some((row) => row.userId === userId && row.item_id === itemId)) return;
        data.saves.push({ userId, item_id: itemId, created_at: new Date().toISOString() });
      },
      async listDismissals() {
        return data.dismissals.filter((row) => row.userId === userId).map(stripUser);
      },
      async upsertDismissal(itemId, reason) {
        if (!data.items.some((item) => item.userId === userId && item.id === itemId)) {
          throw new NotFoundError("Item");
        }
        const existing = data.dismissals.find((row) => row.userId === userId && row.item_id === itemId);
        if (existing) {
          existing.reason = reason;
          return stripUser(existing);
        }
        const row = {
          id: crypto.randomUUID(),
          userId,
          item_id: itemId,
          reason,
          created_at: new Date().toISOString(),
        };
        data.dismissals.push(row);
        return stripUser(row);
      },
      async insertPurchase(itemId, note) {
        if (!data.items.some((item) => item.userId === userId && item.id === itemId)) {
          throw new NotFoundError("Item");
        }
        const row = {
          id: crypto.randomUUID(),
          userId,
          item_id: itemId,
          note,
          recorded_at: new Date().toISOString(),
          kind: "approval" as const,
        };
        data.purchases.push(row);
        return stripUser(row);
      },
      async findPurchase(id) {
        const row = data.purchases.find((purchase) => purchase.userId === userId && purchase.id === id);
        return row ? { id: row.id } : null;
      },
      async listCloset() {
        return data.closet.filter((row) => row.userId === userId).map(stripUser);
      },
      async listClosetPage(offset, limit) {
        const mine = data.closet
          .filter((row) => row.userId === userId)
          .sort((left, right) => right.created_at.localeCompare(left.created_at));
        return { items: mine.slice(offset, offset + limit).map(stripUser), total: mine.length };
      },
      async insertCloset(input: NewClosetItem) {
        if (input.item_id && !data.items.some((item) => item.userId === userId && item.id === input.item_id)) {
          throw new NotFoundError("Item");
        }
        if (
          input.purchase_record_id &&
          !data.purchases.some((row) => row.userId === userId && row.id === input.purchase_record_id)
        ) {
          throw new NotFoundError("Purchase record");
        }
        const row = {
          id: crypto.randomUUID(),
          userId,
          item_id: input.item_id,
          purchase_record_id: input.purchase_record_id,
          title: input.title,
          url: input.url,
          note: input.note,
          created_at: new Date().toISOString(),
        };
        data.closet.push(row);
        return stripUser(row);
      },
      async consumeQuota(input): Promise<QuotaSnapshot> {
        const day = new Date().toISOString().slice(0, 10);
        const saved = usage.get(userId);
        const row = saved && saved.day === day ? saved : { day, toolCalls: 0, recommendationItems: 0 };
        const calls = input.toolCalls;
        const items = input.recommendationItems;
        const callLimit = input.callLimit ?? DAILY_TOOL_CALL_LIMIT;
        const itemLimit = input.itemLimit ?? DAILY_RECOMMENDATION_ITEM_LIMIT;
        const inRange =
          Number.isInteger(calls) &&
          Number.isInteger(items) &&
          calls >= 0 &&
          items >= 0 &&
          calls <= callLimit &&
          items <= itemLimit;
        if (!inRange || row.toolCalls + calls > callLimit || row.recommendationItems + items > itemLimit) {
          return { allowed: false, toolCalls: row.toolCalls, recommendationItems: row.recommendationItems };
        }
        const next = { day, toolCalls: row.toolCalls + calls, recommendationItems: row.recommendationItems + items };
        usage.set(userId, next);
        return { allowed: true, toolCalls: next.toolCalls, recommendationItems: next.recommendationItems };
      },
      async consumeClassQuota(input): Promise<ClassQuotaSnapshot> {
        const today = new Date().toISOString().slice(0, 10);
        if (globalDay !== today) {
          globalDay = today;
          globalCalls = 0;
        }
        const key = `${userId}\n${today}\n${input.className}`;
        const used = classCounts.get(key) ?? 0;
        const limits = loadLimits();
        const decision = nextClassCount({
          used,
          globalUsed: globalCalls,
          amount: input.amount,
          limit: limits.calls[input.className],
          globalLimit: limits.mcp_calls_per_day,
        });
        if (decision.allowed && input.amount > 0) {
          classCounts.set(key, decision.used);
          globalCalls = decision.globalUsed;
        }
        return {
          allowed: decision.allowed,
          code: decision.code,
          used: decision.allowed && input.amount > 0 ? decision.used : used,
          global_used: decision.allowed && input.amount > 0 ? decision.globalUsed : globalCalls,
        };
      },
      async recordToolEvent(input) {
        if (input.kind === "setup" && toolEvents.some((row) => row.userId === userId && row.kind === "setup" && row.tool === input.tool)) {
          return;
        }
        const today = new Date().toISOString().slice(0, 10);
        const todayCount = toolEvents.filter((row) => row.userId === userId && row.createdAt.slice(0, 10) === today).length;
        if (todayCount >= toolEventDailyCap()) return;
        toolEvents.push({ ...input, userId, createdAt: new Date().toISOString() });
      },
      async countConnections() {
        const grantIds: string[] = [];
        for (const [key, row] of data.connections) {
          if (!key.startsWith(`${userId}\n`)) continue;
          if (row.disconnected_at || row.refresh_failed_at) continue;
          grantIds.push(key.slice(userId.length + 1));
        }
        return { count: grantIds.length, grantIds };
      },
      async getPendingScan() {
        const row = scans.get(userId);
        if (!row || row.fulfilled_at) return null;
        return scanView(row);
      },
      async savePendingScan(input) {
        const row: MemoryScan = {
          userId,
          requested_at: input.requested_at,
          count: input.count,
          category: input.category,
          max_price: input.max_price,
          stores: input.stores.slice(),
          note: input.note,
          fulfilled_at: null,
        };
        scans.set(userId, row);
        return scanView(row);
      },
      async fulfillPendingScan(fulfilledAt) {
        const row = scans.get(userId);
        if (!row || row.fulfilled_at) return false;
        row.fulfilled_at = fulfilledAt;
        return true;
      },
      writerGrantId() {
        return writerGrantId;
      },
      async getAccountSettings() {
        return data.accounts.get(userId) ?? null;
      },
      async saveAccountSettings(patch) {
        const current = data.accounts.get(userId) ?? emptyAccount();
        const next = parseAccountSettings({ ...current, ...patch });
        if (!next) throw new Error("bad_settings");
        data.accounts.set(userId, next);
        return next;
      },
      async getConnectionSettings(grantId) {
        return data.connections.get(connectionKey(grantId)) ?? null;
      },
      async saveConnectionSettings(grantId, patch) {
        const current = data.connections.get(connectionKey(grantId)) ?? { settings: null, paused_at: null };
        const settings = patch.settings === undefined ? current.settings : parseAgentSettings(patch.settings);
        if (patch.settings != null && settings == null) throw new Error("bad_settings");
        const next: ConnectionStored = {
          ...current,
          settings,
          paused_at: patch.paused_at === undefined ? current.paused_at : patch.paused_at,
          label: patch.label === undefined ? current.label ?? null : patch.label,
          agent_name: patch.agent_name === undefined ? current.agent_name ?? null : patch.agent_name,
        };
        data.connections.set(connectionKey(grantId), next);
        return next;
      },
      async countBotItemsSince(since) {
        return data.items.filter((row) => row.userId === userId && row.source === "bot" && row.created_at >= since).length;
      },
      async findItemByCanonical(canonical) {
        const row = data.items.find((item) => item.userId === userId && (item.canonical_url === canonical || canonicalUrl(item.url) === canonical));
        return row ? stripUser(row) : null;
      },
      async isDismissed(itemId) {
        return data.dismissals.some((row) => row.userId === userId && row.item_id === itemId);
      },
    };
  }

  function markDisconnected(userId: string, grantId: string) {
    const key = `${userId}\n${grantId}`;
    const current = data.connections.get(key) ?? { settings: null, paused_at: null };
    data.connections.set(key, { ...current, disconnected_at: new Date().toISOString() });
  }
  return { forUser, toolEvents: () => toolEvents.map((row) => ({ ...row })), markDisconnected };
}

function recommendationRow(
  userId: string,
  id: string,
  input: RecommendationWrite,
  agent: AgentStamp | null,
  grantId: string | null,
): UserItem & { userId: string; canonical_url: string | null } {
  return {
    id,
    userId,
    source: "bot",
    external_id: null,
    url: input.url,
    title: input.title,
    price: input.price,
    image_url: input.image_url,
    image_urls: input.image_urls,
    brand_name: input.brand_name,
    category: input.category,
    subcategory: input.subcategory,
    why_picked: input.why_picked,
    recommendation_source: input.recommendation_source,
    expires_at: input.expires_at,
    available_size: input.available_size ?? null,
    available_color: input.available_color ?? null,
    availability_confirmed_at: input.availability_confirmed_at ?? null,
    agent_client_id: agent?.clientId ?? null,
    agent_name: agent?.name ?? null,
    ...(grantId ? { agent_grant_id: grantId } : {}),
    canonical_url: input.canonical_url ?? null,
    created_at: new Date().toISOString(),
  };
}

function scanView(row: MemoryScan): PendingScanRow {
  return {
    requested_at: row.requested_at,
    count: row.count,
    category: row.category,
    max_price: row.max_price,
    stores: row.stores.slice(),
    note: row.note,
  };
}

function stripUser<T extends { userId: string }>(row: T): Omit<T, "userId"> {
  const { userId, ...rest } = row;
  void userId;
  if ("canonical_url" in rest) delete (rest as { canonical_url?: unknown }).canonical_url;
  return rest;
}

function stripMaybe<T extends { userId: string }>(row: T | undefined): Omit<T, "userId"> | null {
  return row ? stripUser(row) : null;
}

let stamp = 0;

function nextStamp(): string {
  stamp = Math.max(Date.now(), stamp + 1);
  return new Date(stamp).toISOString();
}

function itemExpired(expiresAt: string | null, now: number): boolean {
  if (!expiresAt) return false;
  const time = Date.parse(expiresAt);
  return !Number.isNaN(time) && time <= now;
}
