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
import { storedAgent, type AgentStamp } from "./agent-identity.ts";
import {
  emptyAccount,
  parseAccountSettings,
  parseAgentSettings,
  type ConnectionStored,
} from "./settings.ts";
import { boundFetch } from "./bound-fetch.ts";
import {
  NotFoundError,
  QueryError,
  type ClassQuotaSnapshot,
  type ToolEventWrite,
  type ItemPatch,
  type NewFeedback,
  type NewItem,
  type RecommendationWrite,
  type UserDb,
} from "./db.ts";

interface ItemRow {
  id: string;
  source: "user" | "affiliate" | "bot";
  external_id: string | null;
  url: string;
  title: string;
  price_amount: string | number | null;
  price_currency: string | null;
  image_url: string | null;
  image_urls?: string[] | null;
  brand_name: string | null;
  category?: string | null;
  subcategory?: string | null;
  why_picked?: string | null;
  recommendation_source?: string | null;
  expires_at?: string | null;
  available_size?: string | null;
  available_color?: string | null;
  availability_confirmed_at?: string | null;
  agent_client_id?: string | null;
  agent_name?: string | null;
  agent_grant_id?: string | null;
  canonical_url?: string | null;
  created_at: string;
}

interface FeedbackRow {
  id: string;
  item_id: string | null;
  action: FeedbackAction;
  reason: string;
  note: string;
  reason_chips: string[] | null;
  created_at: string;
  updated_at?: string | null;
  agent_read_at?: string | null;
    agent_grant_id?: string | null;
  actor_grant_id?: string | null;
}

const itemSelect =
  "id,source,external_id,url,title,price_amount,price_currency,image_url,image_urls,brand_name,category,subcategory,why_picked,recommendation_source,expires_at,created_at,available_size,available_color,availability_confirmed_at,agent_client_id,agent_name,agent_grant_id,canonical_url";

/** Columns added after the first deploy. A missing one is dropped so older databases still read and write. */
const LEGACY_ITEM_COLUMNS = ["image_urls", "subcategory"] as const;
const AVAILABILITY_COLUMNS = ["available_size", "available_color", "availability_confirmed_at"] as const;
const AGENT_COLUMNS = ["agent_client_id", "agent_name"] as const;
const GRANT_COLUMNS = ["agent_grant_id", "canonical_url"] as const;
const OPTIONAL_ITEM_COLUMNS = [...LEGACY_ITEM_COLUMNS, ...AVAILABILITY_COLUMNS, ...AGENT_COLUMNS, ...GRANT_COLUMNS] as const;

/** PostgREST and Postgres codes for a column or table that Mya has not migrated yet. */
const MISSING_RELATION = new Set(["PGRST204", "PGRST205", "42P01", "42703"]);

function columnPresent(path: string, body: unknown, column: string): boolean {
  if (path.includes(`,${column}`)) return true;
  return body != null && typeof body === "object" && column in body;
}

/** Drop the optional group named by a missing-column error. An unnamed error drops every optional column still present. */
function columnsToDrop(path: string, body: unknown, detail: string): string[] {
  const present = OPTIONAL_ITEM_COLUMNS.filter((column) => columnPresent(path, body, column));
  if (!present.length) return [];
  const named = present.filter((column) => detail.includes(column));
  if (!named.length) return [...present];
  const drop = new Set<string>(named);
  for (const group of [LEGACY_ITEM_COLUMNS, AVAILABILITY_COLUMNS, AGENT_COLUMNS, GRANT_COLUMNS]) {
    if (!named.some((column) => (group as readonly string[]).includes(column))) continue;
    for (const column of group) {
      if (present.includes(column)) drop.add(column);
    }
  }
  return [...drop];
}

function withoutItemColumns(path: string, body: unknown, columns: readonly string[]): { path: string; body: unknown } {
  const drop = new Set<string>(columns);
  let nextPath = path;
  for (const column of columns) nextPath = nextPath.replace(`,${column}`, "");
  if (body == null || typeof body !== "object") return { path: nextPath, body };
  return {
    path: nextPath,
    body: Object.fromEntries(Object.entries(body).filter(([key]) => !drop.has(key))),
  };
}

function itemSelectVariants(): string[] {
  const withoutAvailability = withoutItemColumns(itemSelect, undefined, AVAILABILITY_COLUMNS).path;
  const withoutAgent = withoutItemColumns(itemSelect, undefined, AGENT_COLUMNS).path;
  const withoutAgentAndAvailability = withoutItemColumns(withoutAgent, undefined, AVAILABILITY_COLUMNS).path;
  return [
    itemSelect,
    withoutAvailability,
    withoutAgent,
    withoutAgentAndAvailability,
    withoutItemColumns(itemSelect, undefined, OPTIONAL_ITEM_COLUMNS).path,
  ];
}

function missingRelation(error: unknown): boolean {
  return error instanceof QueryError && MISSING_RELATION.has(error.code);
}

const feedbackSelect = "id,item_id,action,reason,note,reason_chips,created_at";

export interface SupabaseDbOptions {
  supabaseUrl: string;
  anonKey: string;
  accessToken: string;
  fetchImpl?: typeof fetch;
  /** From the OAuth grant. Tool arguments cannot set this. */
  agent?: { clientId: string; name?: string | null; grantId?: string | null } | null;
}

export function createSupabaseDb(options: SupabaseDbOptions): UserDb {
  const base = options.supabaseUrl.replace(/\/$/, "");
  const fetchImpl = boundFetch(options.fetchImpl);
  const agent: AgentStamp | null = storedAgent(options.agent);
  const writerGrantId = options.agent?.grantId?.trim() || null;

  async function rest<T>(path: string, init: { method?: string; body?: unknown; prefer?: string } = {}, retries = 4): Promise<T> {
    const headers = new Headers();
    headers.set("apikey", options.anonKey);
    headers.set("authorization", `Bearer ${options.accessToken}`);
    headers.set("accept", "application/json");
    if (init.body !== undefined) headers.set("content-type", "application/json");
    if (init.prefer) headers.set("prefer", init.prefer);
    const response = await fetchImpl(new URL(`/rest/v1/${path}`, base), {
      method: init.method ?? (init.body === undefined ? "GET" : "POST"),
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal: AbortSignal.timeout(10_000),
    });
    const text = await response.text();
    if (!response.ok) {
      let code = `http_${response.status}`;
      let detail = "";
      if (text) {
        try {
          const payload = JSON.parse(text) as { message?: string; code?: string };
          if (payload.message === "item_not_found") throw new NotFoundError("Item");
          if (payload.message === "purchase_not_found") throw new NotFoundError("Purchase record");
          if (typeof payload.message === "string") detail = payload.message.slice(0, 500);
          if (typeof payload.code === "string" && payload.code.length < 40) code = payload.code;
        } catch (error) {
          if (error instanceof NotFoundError) throw error;
        }
      }
      console.error(JSON.stringify({ message: "supabase query failed", status: response.status, code }));
      if (retries > 0 && (code === "PGRST204" || code === "42703")) {
        const drop = columnsToDrop(path, init.body, detail);
        if (drop.length) {
          const next = withoutItemColumns(path, init.body, drop);
          return rest(next.path, { ...init, body: next.body }, retries - 1);
        }
      }
      throw new QueryError(response.status, code);
    }
    return (text ? JSON.parse(text) : null) as T;
  }

  async function restPage<T>(path: string, init: { method?: string; body?: unknown; prefer?: string } = {}): Promise<{ rows: T[]; range: string | null }> {
    const headers = new Headers();
    headers.set("apikey", options.anonKey);
    headers.set("authorization", `Bearer ${options.accessToken}`);
    headers.set("accept", "application/json");
    if (init.prefer) headers.set("prefer", init.prefer);
    const response = await fetchImpl(new URL(`/rest/v1/${path}`, base), {
      method: "GET",
      headers,
      signal: AbortSignal.timeout(10_000),
    });
    const text = await response.text();
    if (!response.ok) {
      let code = `http_${response.status}`;
      if (text) {
        try {
          const payload = JSON.parse(text) as { code?: string };
          if (typeof payload.code === "string" && payload.code.length < 40) code = payload.code;
        } catch {
          // The page error is still a failed query.
        }
      }
      throw new QueryError(response.status, code);
    }
    const rows = (text ? JSON.parse(text) : []) as T[];
    return { rows: Array.isArray(rows) ? rows : [], range: response.headers.get("content-range") };
  }

  async function listAll<T>(path: string): Promise<T[]> {
    const pageSize = 1000;
    const rows: T[] = [];
    let offset = 0;
    for (;;) {
      const sep = path.includes("?") ? "&" : "?";
      const page = await restPage<T>(`${path}${sep}limit=${pageSize}&offset=${offset}`, { prefer: "count=exact" });
      rows.push(...page.rows);
      const end = /^(\d+)-(\d+)/.exec(page.range ?? "");
      const total = /\/(\d+)$/.exec(page.range ?? "");
      const more = total && end ? Number(end[2]) + 1 < Number(total[1]) : page.rows.length >= pageSize;
      if (!more || page.rows.length === 0 || offset > 20000) return rows;
      offset += page.rows.length;
    }
  }

  function parseTotal(range: string | null): number {
  const match = /\/(\d+)$/.exec(range ?? "");
  return match ? Number(match[1]) : 0;
}

function one<T>(rows: T[]): T {
    const row = rows[0];
    if (!row) throw new QueryError(502, "empty_result");
    return row;
  }

  async function learnedEventIds(clientId: string): Promise<Set<string>> {
    const ids = new Set<string>();
    let offset = 0;
    for (let page = 0; page < 10; page += 1) {
      const rows = await rest<{ event_id: string }[]>(
        `feedback_agent_reads?select=event_id&client_id=eq.${encodeURIComponent(clientId)}&order=event_id.asc&limit=200&offset=${offset}`,
      );
      for (const row of rows) if (row.event_id) ids.add(row.event_id);
      if (rows.length < 200) break;
      offset += rows.length;
    }
    return ids;
  }

  async function fetchFeedbackRows(since: string | null, unreadOnly: boolean, before: string | null = null): Promise<FeedbackRow[]> {
    const unread = unreadOnly ? "&agent_read_at=is.null" : "";
    const sinceClause = since
      ? `&or=(created_at.gt.${encodeURIComponent(since)},updated_at.gt.${encodeURIComponent(since)})`
      : "";
    const beforeClause = before ? `&created_at=lt.${encodeURIComponent(before)}` : "";
    try {
      return await rest<FeedbackRow[]>(
        `feedback_events?select=${feedbackSelect},updated_at,agent_read_at,agent_grant_id,actor_grant_id&action=neq.context&order=created_at.asc${sinceClause}${beforeClause}${unread}&limit=101`,
      );
    } catch (error) {
      if (!(error instanceof QueryError)) throw error;
      const legacySince = since ? `&created_at=gt.${encodeURIComponent(since)}` : "";
      try {
        return await rest<FeedbackRow[]>(
          `feedback_events?select=${feedbackSelect}${unreadOnly ? ",agent_read_at" : ""}&action=neq.context&order=created_at.asc${legacySince}${unread}&limit=101`,
        );
      } catch (again) {
        if (!unreadOnly || !(again instanceof QueryError)) throw again;
        return rest<FeedbackRow[]>(
          `feedback_events?select=${feedbackSelect}&action=neq.context&order=created_at.asc${legacySince}&limit=101`,
        );
      }
    }
  }

  async function fetchUnreadForAgent(since: string | null, learned: Set<string>): Promise<FeedbackRow[]> {
    const collected: FeedbackRow[] = [];
    const seen = new Set<string>();
    let cursor = since;
    for (let round = 0; round < 8 && collected.length <= 100; round += 1) {
      const rows = await fetchFeedbackRows(cursor, false, null);
      if (!rows.length) break;
      for (const row of rows) {
        if (seen.has(row.id) || learned.has(row.id)) continue;
        seen.add(row.id);
        collected.push(row);
      }
      if (rows.length <= 100) break;
      const last = rows[rows.length - 1];
      if (!last || last.created_at === cursor) break;
      cursor = last.created_at;
    }
    return collected.slice(0, 101);
  }

  async function markForAgent(
    clientId: string,
    learned: Set<string>,
    input: { ids?: string[]; until?: string; learnedAt: string },
  ): Promise<{ marked: number; event_ids: string[]; item_ids: string[]; learned_at: string | null }> {
    const filters: string[] = [];
    if (input.ids?.length) filters.push(`id=in.(${input.ids.join(",")})`);
    if (input.until) filters.push(`created_at=lte.${encodeURIComponent(input.until)}`);
    if (!filters.length) return { marked: 0, event_ids: [], item_ids: [], learned_at: null };
    const found = await rest<{ id: string; item_id: string | null }[]>(
      `feedback_events?select=id,item_id&${filters.join("&")}&limit=100`,
    );
    const fresh = found.filter((row) => row.id && !learned.has(row.id));
    if (!fresh.length) return { marked: 0, event_ids: [], item_ids: [], learned_at: null };
    const ids = fresh.map((row) => row.id);
    await rest("feedback_agent_reads", {
      body: fresh.map((row) => ({
        event_id: row.id,
        client_id: clientId,
        learned_at: input.learnedAt,
      })),
      prefer: "return=minimal",
    });
    const itemIds = fresh.flatMap((row) => (row.item_id ? [row.item_id] : []));
    await rest("learning_batches", {
      body: {
        learned_at: input.learnedAt,
        event_count: ids.length,
        event_ids: ids,
        item_ids: itemIds,
      },
      prefer: "return=minimal",
    });
    return { marked: ids.length, event_ids: ids, item_ids: itemIds, learned_at: input.learnedAt };
  }

  async function markSharedRead(input: {
    ids?: string[];
    until?: string;
    learnedAt: string;
  }): Promise<{ marked: number; event_ids: string[]; item_ids: string[]; learned_at: string | null }> {
    const filters = ["agent_read_at=is.null"];
    if (input.ids?.length) filters.push(`id=in.(${input.ids.join(",")})`);
    if (input.until) filters.push(`created_at=lte.${encodeURIComponent(input.until)}`);
    const found = await rest<{ id: string; item_id: string | null }[]>(
      `feedback_events?select=id,item_id&${filters.join("&")}&limit=100`,
    );
    if (!found.length) return { marked: 0, event_ids: [], item_ids: [], learned_at: null };
    const ids = found.map((row) => row.id);
    const patched = await rest<{ id: string; item_id: string | null }[]>(
      `feedback_events?id=in.(${ids.join(",")})&agent_read_at=is.null`,
      {
        method: "PATCH",
        body: { agent_read_at: input.learnedAt },
        prefer: "return=representation",
      },
    );
    if (!patched.length) return { marked: 0, event_ids: [], item_ids: [], learned_at: null };
    const eventIds = patched.map((row) => row.id);
    const itemIds = patched.flatMap((row) => (row.item_id ? [row.item_id] : []));
    await rest("learning_batches", {
      body: {
        learned_at: input.learnedAt,
        event_count: eventIds.length,
        event_ids: eventIds,
        item_ids: itemIds,
      },
      prefer: "return=minimal",
    });
    return { marked: eventIds.length, event_ids: eventIds, item_ids: itemIds, learned_at: input.learnedAt };
  }

  return {
    async getProfile() {
      try {
        const rows = await rest<{ taste_summary: string; own_words?: string | null; updated_at: string }[]>(
          "profiles?select=taste_summary,own_words,updated_at",
        );
        const row = rows[0];
        return row ? { taste_summary: row.taste_summary, own_words: row.own_words ?? null, updated_at: row.updated_at } : null;
      } catch (error) {
        if (!missingRelation(error)) throw error;
        const rows = await rest<{ taste_summary: string; updated_at: string }[]>("profiles?select=taste_summary,updated_at");
        const row = rows[0];
        return row ? { ...row, own_words: null } : null;
      }
    },
    async upsertProfile(summary) {
      const rows = await rest<{ taste_summary: string; own_words?: string | null; updated_at: string }[]>(
        "profiles?on_conflict=user_id",
        {
          body: { taste_summary: summary },
          prefer: "resolution=merge-duplicates,return=representation",
        },
      );
      const row = one(rows);
      return { taste_summary: row.taste_summary, own_words: row.own_words ?? null, updated_at: row.updated_at };
    },
    async saveOwnWords(words) {
      const rows = await rest<{ own_words?: string | null }[]>("profiles?on_conflict=user_id", {
        body: { own_words: words, taste_summary: (await this.getProfile())?.taste_summary ?? "" },
        prefer: "resolution=merge-duplicates,return=representation",
      });
      return one(rows).own_words ?? null;
    },
    async listBrands() {
      return rest<Brand[]>("brands?select=id,name,created_at&order=name.asc");
    },
    async insertBrand(name) {
      const actor = writerGrantId;
      const body: Record<string, unknown> = { name };
      if (actor) body.actor_grant_id = actor;
      try {
        return one(await rest<Brand[]>("brands", { body, prefer: "return=representation" }));
      } catch (error) {
        if (!actor || !missingRelation(error)) throw error;
        return one(await rest<Brand[]>("brands", { body: { name }, prefer: "return=representation" }));
      }
    },
    async deleteBrand(id) {
      const rows = await rest<Brand[]>(`brands?id=eq.${encodeURIComponent(id)}`, {
        method: "DELETE",
        prefer: "return=representation",
      });
      return rows.length > 0;
    },
    async listStyles() {
      return rest<Style[]>("styles?select=id,name,created_at&order=name.asc");
    },
    async insertStyle(name) {
      const actor = writerGrantId;
      const body: Record<string, unknown> = { name };
      if (actor) body.actor_grant_id = actor;
      try {
        return one(await rest<Style[]>("styles", { body, prefer: "return=representation" }));
      } catch (error) {
        if (!actor || !missingRelation(error)) throw error;
        return one(await rest<Style[]>("styles", { body: { name }, prefer: "return=representation" }));
      }
    },
    async deleteStyle(id) {
      const rows = await rest<Style[]>(`styles?id=eq.${encodeURIComponent(id)}`, {
        method: "DELETE",
        prefer: "return=representation",
      });
      return rows.length > 0;
    },
    async listItems() {
      let lastError: QueryError | null = null;
      for (const select of itemSelectVariants()) {
        try {
          const rows = await listAll<ItemRow>(`items?select=${select}&order=created_at.desc`);
          return rows.map(toItem);
        } catch (error) {
          if (!(error instanceof QueryError) || (error.code !== "PGRST204" && error.code !== "42703")) throw error;
          lastError = error;
        }
      }
      throw lastError ?? new QueryError(500, "missing_column");
    },
    async listActiveItems(limit) {
      const now = new Date().toISOString();
      const filter = `or=(source.eq.user,and(source.eq.bot,or(expires_at.is.null,expires_at.gt.${encodeURIComponent(now)})))`;
      let page: { rows: ItemRow[]; range: string | null } | null = null;
      let lastError: QueryError | null = null;
      for (const select of itemSelectVariants()) {
        try {
          page = await restPage<ItemRow>(
            `items?select=${select}&${filter}&order=created_at.desc&limit=${limit}`,
            { prefer: "count=exact" },
          );
          break;
        } catch (error) {
          if (!(error instanceof QueryError) || (error.code !== "PGRST204" && error.code !== "42703")) throw error;
          lastError = error;
        }
      }
      if (!page) throw lastError ?? new QueryError(500, "missing_column");
      const ids = page.rows.map((row) => row.id);
      const dismissed = ids.length
        ? await rest<{ item_id: string }[]>(`dismissals?select=item_id&item_id=in.(${ids.join(",")})`)
        : [];
      const dismissedIds = new Set(dismissed.map((row) => row.item_id));
      const dismissalCount = parseTotal(
        (await restPage<{ item_id: string }>("dismissals?select=item_id&limit=1", { prefer: "count=exact" })).range,
      );
      const activeCount = parseTotal(page.range);
      return {
        items: page.rows.filter((row) => !dismissedIds.has(row.id)).map(toItem),
        totalActive: Math.max(0, activeCount - dismissalCount),
      };
    },
    async findItemsByIds(ids) {
      const unique = [...new Set(ids)].slice(0, 100);
      if (!unique.length) return [];
      const rows = await rest<ItemRow[]>(`items?select=${itemSelect}&id=in.(${unique.join(",")})`);
      return rows.map(toItem);
    },
    async countBotItems() {
      const page = await restPage<{ id: string }>("items?select=id&source=eq.bot&limit=1", { prefer: "count=exact" });
      return parseTotal(page.range);
    },
    async listPrunableDismissed(limit) {
      const bounded = Math.min(Math.max(limit, 0), 100);
      if (!bounded) return [];
      const dismissals = await rest<{ item_id: string }[]>(
        `dismissals?select=item_id&order=created_at.asc&limit=${bounded}`,
      );
      const ids = dismissals.map((row) => row.item_id);
      if (!ids.length) return [];
      const list = ids.join(",");
      const [items, saves, closet] = await Promise.all([
        rest<{ id: string }[]>(`items?select=id&source=eq.bot&id=in.(${list})`),
        rest<{ item_id: string }[]>(`saves?select=item_id&item_id=in.(${list})`),
        rest<{ item_id: string | null }[]>(`closet_items?select=item_id&item_id=in.(${list})`),
      ]);
      const bot = new Set(items.map((row) => row.id));
      const saved = new Set(saves.map((row) => row.item_id));
      const kept = new Set(closet.map((row) => row.item_id).filter((id): id is string => Boolean(id)));
      return ids.filter((id) => bot.has(id) && !saved.has(id) && !kept.has(id));
    },
    async deleteItems(ids) {
      const unique = [...new Set(ids)].slice(0, 100);
      if (!unique.length) return 0;
      const rows = await rest<{ id: string }[]>(`items?id=in.(${unique.join(",")})`, {
        method: "DELETE",
        prefer: "return=representation",
      });
      return rows.length;
    },
    async findItemById(id) {
      const rows = await rest<ItemRow[]>(`items?select=${itemSelect}&id=eq.${encodeURIComponent(id)}`);
      return rows[0] ? toItem(rows[0]) : null;
    },
    async findItemByUrl(url) {
      const rows = await rest<ItemRow[]>(`items?select=${itemSelect}&url=eq.${encodeURIComponent(url)}`);
      return rows[0] ? toItem(rows[0]) : null;
    },
    async insertItem(input) {
      const rows = await rest<ItemRow[]>("items", {
        body: itemBody(input),
        prefer: "return=representation",
      });
      return toItem(one(rows));
    },
    async updateItem(id, patch) {
      const rows = await rest<ItemRow[]>(`items?id=eq.${encodeURIComponent(id)}`, {
        method: "PATCH",
        body: patchBody(patch),
        prefer: "return=representation",
      });
      return toItem(one(rows));
    },
    async insertRecommendation(input) {
      const rows = await rest<ItemRow[]>("items", {
        body: recommendationBody(input, agent, writerGrantId),
        prefer: "return=representation",
      });
      return toItem(one(rows));
    },
    async updateRecommendation(id, input) {
      const rows = await rest<ItemRow[]>(`items?id=eq.${encodeURIComponent(id)}`, {
        method: "PATCH",
        body: recommendationBody(input, agent, writerGrantId),
        prefer: "return=representation",
      });
      return toItem(one(rows));
    },
    async clearRecommendations(expiresAt) {
      const rows = await rest<ItemRow[]>("items?source=eq.bot", {
        method: "PATCH",
        body: { expires_at: expiresAt },
        prefer: "return=representation",
      });
      return rows.length;
    },
    async insertFeedback(input: NewFeedback) {
      if (input.action === "context") throw new NotFoundError("Feedback");
      const body: Record<string, unknown> = {
        item_id: input.item_id,
        action: input.action,
        reason: input.reason,
        note: input.note,
        reason_chips: input.reasons,
      };
      if (input.agent_grant_id) body.agent_grant_id = input.agent_grant_id;
      if (input.actor_grant_id) body.actor_grant_id = input.actor_grant_id;
      try {
        const rows = await rest<FeedbackRow[]>("feedback_events", {
          body,
          prefer: "return=representation",
        });
        return toFeedback(one(rows));
      } catch (error) {
        if ((!input.agent_grant_id && !input.actor_grant_id) || !missingRelation(error)) throw error;
        delete body.agent_grant_id;
        delete body.actor_grant_id;
        const rows = await rest<FeedbackRow[]>("feedback_events", {
          body,
          prefer: "return=representation",
        });
        return toFeedback(one(rows));
      }
    },
    async updateFeedbackReason(id, reason) {
      const text = reason.replace(/\s+/g, " ").trim();
      if (text.length > 500) throw new QueryError(400, "reason");
      const rows = await rest<FeedbackRow[]>(`feedback_events?id=eq.${encodeURIComponent(id)}`, {
        method: "PATCH",
        body: { reason: text, note: text, reason_chips: [], agent_read_at: null },
        prefer: "return=representation",
      });
      try {
        await rest(`feedback_agent_reads?event_id=eq.${encodeURIComponent(id)}`, {
          method: "DELETE",
          prefer: "return=minimal",
        });
      } catch (error) {
        if (!missingRelation(error)) throw error;
      }
      return toFeedback(one(rows));
    },
    async listAgentTitles() {
      try {
        const rows = await rest<{ grant_id: string; label?: string | null; agent_name?: string | null }[]>(
          "agent_connections?select=grant_id,label,agent_name",
        );
        return rows.map((row) => ({
          grant_id: row.grant_id,
          label: row.label ?? null,
          agent_name: row.agent_name ?? "",
        }));
      } catch (error) {
        if (missingRelation(error) || (error instanceof QueryError && error.status === 404)) return [];
        throw error;
      }
    },
    async listFeedbackEvents(since, unreadOnly = false, before = null) {
      if (unreadOnly && agent) {
        let learned: Set<string> | null = null;
        try {
          learned = await learnedEventIds(agent.clientId);
        } catch (error) {
          if (!missingRelation(error)) throw error;
        }
        if (learned) {
          const rows = await fetchUnreadForAgent(since, learned);
          return rows.map(toFeedback);
        }
      }
      return (await fetchFeedbackRows(since, unreadOnly, before)).map(toFeedback);
    },
    async markFeedbackLearned(input) {
      if (agent) {
        let learned: Set<string> | null = null;
        try {
          learned = await learnedEventIds(agent.clientId);
        } catch (error) {
          if (!missingRelation(error)) throw error;
        }
        if (learned) {
          try {
            return await markForAgent(agent.clientId, learned, input);
          } catch (error) {
            if (!missingRelation(error)) throw error;
          }
        }
      }
      return markSharedRead(input);
    },
    async latestLearningBatch() {
      const rows = await rest<{ learned_at: string; event_count: number; event_ids: string[]; item_ids: string[] }[]>(
        "learning_batches?select=learned_at,event_count,event_ids,item_ids&order=learned_at.desc&limit=1",
      );
      return rows[0] ?? null;
    },
    listSaves() {
      return rest<{ item_id: string; created_at: string }[]>("saves?select=item_id,created_at");
    },
    async listSavesFor(ids) {
      const unique = [...new Set(ids)].slice(0, 120);
      if (!unique.length) return [];
      return rest<{ item_id: string; created_at: string }[]>(
        `saves?select=item_id,created_at&item_id=in.(${unique.join(",")})`,
      );
    },
    async listSavedPage(offset, limit) {
      const page = await restPage<{ item_id: string; created_at: string }>(
        `saves?select=item_id,created_at&order=created_at.desc&limit=${limit}&offset=${offset}`,
        { prefer: "count=exact" },
      );
      return { rows: page.rows, total: parseTotal(page.range) || page.rows.length };
    },
    async insertSave(itemId) {
      try {
        await rest("saves", { body: { item_id: itemId }, prefer: "return=minimal" });
      } catch (error) {
        if (error instanceof QueryError && error.status === 409) return;
        throw error;
      }
    },
    listDismissals() {
      return rest<Dismissal[]>("dismissals?select=id,item_id,reason,created_at");
    },
    async upsertDismissal(itemId, reason) {
      const existing = await rest<Dismissal[]>(
        `dismissals?select=id,item_id,reason,created_at&item_id=eq.${encodeURIComponent(itemId)}`,
      );
      if (existing[0]) {
        const rows = await rest<Dismissal[]>(`dismissals?id=eq.${encodeURIComponent(existing[0].id)}`, {
          method: "PATCH",
          body: { reason },
          prefer: "return=representation",
        });
        return one(rows);
      }
      return one(
        await rest<Dismissal[]>("dismissals", {
          body: { item_id: itemId, reason },
          prefer: "return=representation",
        }),
      );
    },
    async insertPurchase(itemId, note) {
      return one(
        await rest<PurchaseRecordRow[]>("purchase_records", {
          body: { item_id: itemId, note, kind: "approval" },
          prefer: "return=representation",
        }),
      );
    },
    async findPurchase(id) {
      const rows = await rest<{ id: string }[]>(`purchase_records?select=id&id=eq.${encodeURIComponent(id)}`);
      return rows[0] ?? null;
    },
    listCloset() {
      return rest<ClosetItem[]>(
        "closet_items?select=id,item_id,purchase_record_id,title,url,note,created_at&order=created_at.desc",
      );
    },
    async listClosetPage(offset, limit) {
      const page = await restPage<ClosetItem>(
        `closet_items?select=id,item_id,purchase_record_id,title,url,note,created_at&order=created_at.desc&limit=${limit}&offset=${offset}`,
        { prefer: "count=exact" },
      );
      return { items: page.rows, total: parseTotal(page.range) || page.rows.length };
    },
    async insertCloset(input) {
      return one(
        await rest<ClosetItem[]>("closet_items", {
          body: {
            title: input.title,
            url: input.url,
            note: input.note,
            item_id: input.item_id,
            purchase_record_id: input.purchase_record_id,
          },
          prefer: "return=representation",
        }),
      );
    },
    async consumeQuota(input) {
      const payload = await rest<{
        allowed?: boolean;
        tool_calls?: number;
        recommendation_items?: number;
      }>("rpc/consume_daily_quota", {
        method: "POST",
        body: {
          p_tool_calls: input.toolCalls,
          p_recommendation_items: input.recommendationItems,
          p_call_limit: input.callLimit,
          p_item_limit: input.itemLimit,
        },
      });
      return {
        allowed: payload?.allowed === true,
        toolCalls: Number(payload?.tool_calls ?? 0),
        recommendationItems: Number(payload?.recommendation_items ?? 0),
      };
    },
    async consumeClassQuota(input): Promise<ClassQuotaSnapshot> {
      try {
        const payload = await rest<{
          allowed?: boolean;
          code?: string | null;
          used?: number;
          global_used?: number;
        }>("rpc/consume_class_quota", {
          method: "POST",
          body: {
            p_class: input.className,
            p_amount: input.amount,
          },
        });
        const code = payload?.code === "over_daily_limit" || payload?.code === "over_global_limit" ? payload.code : null;
        return {
          allowed: payload?.allowed !== false,
          code,
          used: Number(payload?.used ?? 0),
          global_used: Number(payload?.global_used ?? 0),
        };
      } catch (error) {
        if (missingRelation(error) || (error instanceof QueryError && error.status === 404)) {
          return { allowed: true, code: null, used: 0, global_used: 0 };
        }
        throw error;
      }
    },
    async recordToolEvent(input: ToolEventWrite) {
      await rest("rpc/record_tool_event", {
        method: "POST",
        body: {
          p_grant_id: input.grantId,
          p_tool: input.tool,
          p_outcome: input.outcome,
          p_duration_ms: input.durationMs,
          p_kind: input.kind,
          p_once: input.once === true,
        },
      });
    },
    async countConnections() {
      try {
        // Only live connections take a slot: a removed agent (disconnected_at) or one whose
        // sign-in cannot refresh (refresh_failed_at) frees its slot for a new agent.
        const rows = await rest<{ grant_id: string }[]>(
          "agent_connections?select=grant_id&disconnected_at=is.null&refresh_failed_at=is.null",
        );
        const grantIds = rows.map((row) => row.grant_id).filter((id) => typeof id === "string" && id.length > 0);
        return { count: grantIds.length, grantIds };
      } catch (error) {
        if (error instanceof QueryError) return { count: 0, grantIds: [] };
        throw error;
      }
    },
    async getPendingScan() {
      try {
        const rows = await rest<ScanRequestRow[]>(
          "scan_requests?select=requested_at,count,category,max_price,stores,note,fulfilled_at&fulfilled_at=is.null&limit=1",
        );
        const row = rows[0];
        if (!row || row.fulfilled_at) return null;
        return scanRequestView(row);
      } catch (error) {
        if (error instanceof QueryError) return null;
        throw error;
      }
    },
    async savePendingScan(input) {
      const rows = await rest<ScanRequestRow[]>("scan_requests?on_conflict=user_id", {
        body: {
          requested_at: input.requested_at,
          count: input.count,
          category: input.category,
          max_price: input.max_price,
          stores: input.stores,
          note: input.note,
          fulfilled_at: null,
        },
        prefer: "resolution=merge-duplicates,return=representation",
      });
      return scanRequestView(one(rows));
    },
    async fulfillPendingScan(fulfilledAt) {
      try {
        const rows = await rest<ScanRequestRow[]>("scan_requests?fulfilled_at=is.null", {
          method: "PATCH",
          body: { fulfilled_at: fulfilledAt },
          prefer: "return=representation",
        });
        return rows.length > 0;
      } catch (error) {
        if (error instanceof QueryError) return false;
        throw error;
      }
    },
    writerGrantId() {
      return writerGrantId;
    },
    async getAccountSettings() {
      try {
        const rows = await rest<Record<string, unknown>[]>("account_settings?select=weekly_budget,lead_grant_id,price_band,categories,brands_prefer,brands_avoid,currency,region,setup_step,setup_app,setup_updated_at&limit=1");
        return rows[0] ? parseAccountSettings(rows[0]) : null;
      } catch (error) {
        if (missingSettingsStore(error)) return null;
        throw error;
      }
    },
    async saveAccountSettings(patch) {
      const current = (await this.getAccountSettings()) ?? emptyAccount();
      const next = parseAccountSettings({ ...current, ...patch });
      if (!next) throw new QueryError(400, "bad_settings");
      try {
        await rest("account_settings?on_conflict=user_id", {
          body: next,
          prefer: "resolution=merge-duplicates,return=minimal",
        });
      } catch (error) {
        if (missingSettingsStore(error)) return current;
        throw error;
      }
      return next;
    },
    async getConnectionSettings(grantId) {
      try {
        const rows = await rest<{ settings?: unknown; paused_at?: string | null }[]>(
          `agent_connections?select=settings,paused_at&grant_id=eq.${encodeURIComponent(grantId)}&limit=1`,
        );
        const row = rows[0];
        if (!row) return null;
        return { settings: parseAgentSettings(row.settings), paused_at: row.paused_at ?? null };
      } catch (error) {
        if (missingSettingsStore(error)) return null;
        throw error;
      }
    },
    async saveConnectionSettings(grantId, patch) {
      const current = (await this.getConnectionSettings(grantId)) ?? { settings: null, paused_at: null };
      const settings = patch.settings === undefined ? current.settings : parseAgentSettings(patch.settings);
      if (patch.settings != null && settings == null) throw new QueryError(400, "bad_settings");
      const next: ConnectionStored = {
        settings,
        paused_at: patch.paused_at === undefined ? current.paused_at : patch.paused_at,
      };
      try {
        await rest(`agent_connections?grant_id=eq.${encodeURIComponent(grantId)}`, {
          method: "PATCH",
          body: { settings: next.settings, paused_at: next.paused_at },
          prefer: "return=minimal",
        });
      } catch (error) {
        if (missingSettingsStore(error)) return current;
        throw error;
      }
      return next;
    },
    async countBotItemsSince(since) {
      const page = await restPage<{ id: string }>(
        `items?select=id&source=eq.bot&created_at=gte.${encodeURIComponent(since)}&limit=1`,
        { prefer: "count=exact" },
      );
      return parseTotal(page.range);
    },
    async findItemByCanonical(canonical) {
      try {
        const rows = await rest<ItemRow[]>(`items?select=${itemSelect}&canonical_url=eq.${encodeURIComponent(canonical)}&limit=1`);
        return rows[0] ? toItem(rows[0]) : null;
      } catch (error) {
        if (missingSettingsStore(error)) return null;
        throw error;
      }
    },
    async isDismissed(itemId) {
      const rows = await rest<{ item_id: string }[]>(`dismissals?select=item_id&item_id=eq.${encodeURIComponent(itemId)}&limit=1`);
      return rows.length > 0;
    },
  };
}

function missingSettingsStore(error: unknown): boolean {
  return error instanceof QueryError && (MISSING_RELATION.has(error.code) || error.status === 404);
}

interface ScanRequestRow {
  requested_at: string;
  count: number;
  category: string;
  max_price: string | number | null;
  stores: string[] | null;
  note: string | null;
  fulfilled_at?: string | null;
}

function scanRequestView(row: ScanRequestRow): {
  requested_at: string;
  count: number;
  category: string;
  max_price: number | null;
  stores: string[];
  note: string;
} {
  const amount = row.max_price == null || row.max_price === "" ? null : Number(row.max_price);
  return {
    requested_at: row.requested_at,
    count: Number.isFinite(Number(row.count)) ? Number(row.count) : 5,
    category: row.category ?? "",
    max_price: amount != null && Number.isFinite(amount) ? amount : null,
    stores: Array.isArray(row.stores) ? row.stores.filter((store) => typeof store === "string") : [],
    note: row.note ?? "",
  };
}

function itemBody(input: NewItem): Record<string, unknown> {
  return {
    source: "user",
    external_id: null,
    url: input.url,
    title: input.title,
    image_url: input.image_url,
    ...(input.image_urls ? { image_urls: input.image_urls } : {}),
    brand_name: input.brand_name,
    category: input.category ?? null,
    subcategory: input.subcategory ?? null,
    why_picked: null,
    recommendation_source: null,
    expires_at: null,
    ...priceColumns(input.price),
  };
}

function recommendationBody(input: RecommendationWrite, agent: AgentStamp | null, grantId: string | null): Record<string, unknown> {
  return {
    source: "bot",
    external_id: null,
    url: input.url,
    title: input.title,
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
    ...(agent ? { agent_client_id: agent.clientId, agent_name: agent.name } : {}),
    ...(grantId ? { agent_grant_id: grantId } : {}),
    ...(input.canonical_url ? { canonical_url: input.canonical_url } : {}),
    ...priceColumns(input.price),
  };
}

function patchBody(patch: ItemPatch): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  if (patch.title !== undefined) body.title = patch.title;
  if (patch.image_url !== undefined) body.image_url = patch.image_url;
  if (patch.image_urls !== undefined) body.image_urls = patch.image_urls;
  if (patch.brand_name !== undefined) body.brand_name = patch.brand_name;
  if (patch.category !== undefined) body.category = patch.category;
  if (patch.subcategory !== undefined) body.subcategory = patch.subcategory;
  if (patch.price !== undefined) Object.assign(body, priceColumns(patch.price));
  return body;
}

function priceColumns(price: Money | null): { price_amount: string | null; price_currency: string | null } {
  if (price === null) return { price_amount: null, price_currency: null };
  return { price_amount: price.amount, price_currency: price.currency };
}

export function formatAmount(value: string | number): string {
  const text = String(value);
  const match = /^(\d+)(?:\.(\d+))?$/.exec(text);
  if (!match) throw new QueryError(502, "bad_price");
  const fraction = match[2] ?? "";
  if (fraction.length > 2 && /[1-9]/.test(fraction.slice(2))) throw new QueryError(502, "bad_price");
  return `${match[1]}.${fraction.padEnd(2, "0").slice(0, 2)}`;
}

function toItem(row: ItemRow): UserItem {
  const price =
    row.price_amount == null || row.price_currency == null
      ? null
      : { amount: formatAmount(row.price_amount), currency: row.price_currency };
  const source = row.source === "bot" || row.source === "affiliate" ? row.source : "user";
  return {
    id: row.id,
    source,
    external_id: row.external_id,
    url: row.url,
    title: row.title,
    price,
    image_url: row.image_url,
    image_urls: Array.isArray(row.image_urls) ? row.image_urls.filter((url) => typeof url === "string") : [],
    brand_name: row.brand_name,
    category: row.category ?? null,
    subcategory: row.subcategory ?? null,
    why_picked: row.why_picked ?? null,
    recommendation_source: row.recommendation_source ?? null,
    expires_at: row.expires_at ?? null,
    available_size: row.available_size ?? null,
    available_color: row.available_color ?? null,
    availability_confirmed_at: row.availability_confirmed_at ?? null,
    agent_client_id: row.agent_client_id ?? null,
    agent_name: row.agent_name ?? null,
    agent_grant_id: row.agent_grant_id ?? null,
    created_at: row.created_at,
  };
}

function toFeedback(row: FeedbackRow): FeedbackEvent {
  return {
    id: row.id,
    item_id: row.item_id,
    action: row.action,
    reason: row.reason ?? "",
    reasons: Array.isArray(row.reason_chips) ? row.reason_chips : [],
    note: row.note ?? "",
    created_at: row.created_at,
    updated_at: row.updated_at ?? null,
    agent_read_at: row.agent_read_at ?? null,
    agent_grant_id: row.agent_grant_id ?? null,
    actor_grant_id: row.actor_grant_id ?? null,
  };
}
