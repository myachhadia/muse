import { boundFetch } from "./bound-fetch.ts";
import {
  sanitizeDetail,
  type SignalDetail,
  type SignalEvent,
  type SignalKind,
} from "./agent-signals.ts";

const MISSING_RELATION = new Set(["PGRST204", "PGRST205", "42P01", "42703"]);
const KINDS = new Set<SignalKind>([
  "grant_created",
  "token_refreshed",
  "refresh_failed",
  "write_ok",
  "write_rejected",
  "disconnected",
]);

export class AgentStoreError extends Error {
  constructor(readonly status: number, readonly code: string) {
    super(code);
  }
}

export function isMissingAgentStore(error: unknown): boolean {
  return error instanceof AgentStoreError && MISSING_RELATION.has(error.code);
}

export interface StoredSignal {
  kind: SignalKind;
  created_at: string;
  detail: SignalDetail;
}

export interface StoredConnection {
  grant_id: string;
  client_id: string;
  agent_name: string;
  agent_type: string;
  label: string | null;
  disconnected_at: string | null;
  refresh_failed_at: string | null;
  last_seen_at: string | null;
  last_write_at: string | null;
  last_write_ok: boolean;
  write_count: number;
  image_write_count: number;
  signals: StoredSignal[];
}

interface ConnectionRow {
  grant_id?: unknown;
  client_id?: unknown;
  agent_name?: unknown;
  agent_type?: unknown;
  label?: unknown;
  disconnected_at?: unknown;
  refresh_failed_at?: unknown;
  last_seen_at?: unknown;
  last_write_at?: unknown;
  last_write_ok?: unknown;
  write_count?: unknown;
  image_write_count?: unknown;
}

interface SignalRow {
  grant_id?: unknown;
  kind?: unknown;
  created_at?: unknown;
  detail?: unknown;
}

const CONNECTION_SELECT = "grant_id,client_id,agent_name,agent_type,label,disconnected_at,refresh_failed_at,last_seen_at,last_write_at,last_write_ok,write_count,image_write_count";

export function createAgentSignalStore(options: {
  supabaseUrl: string;
  anonKey: string;
  fetchImpl?: typeof fetch;
}) {
  const base = options.supabaseUrl.replace(/\/$/, "");
  const fetchImpl = boundFetch(options.fetchImpl);

  async function rest<T>(accessToken: string, path: string, init: { method?: string; body?: unknown; prefer?: string } = {}): Promise<T> {
    const headers = new Headers();
    headers.set("apikey", options.anonKey);
    headers.set("authorization", `Bearer ${accessToken}`);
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
      if (text) {
        try {
          const payload = JSON.parse(text) as { code?: string };
          if (typeof payload.code === "string" && payload.code.length < 40) code = payload.code;
        } catch {
          code = `http_${response.status}`;
        }
      }
      throw new AgentStoreError(response.status, code);
    }
    return (text ? JSON.parse(text) : null) as T;
  }

  return {
    async load(accessToken: string): Promise<StoredConnection[]> {
      const connections = await rest<ConnectionRow[] | null>(
        accessToken,
        `agent_connections?select=${CONNECTION_SELECT}`,
      );
      const signals = await rest<SignalRow[] | null>(
        accessToken,
        "agent_signals?select=grant_id,kind,created_at,detail&order=created_at.desc&limit=100",
      );
      return groupConnections(
        Array.isArray(connections) ? connections : [],
        Array.isArray(signals) ? signals : [],
      );
    },
    async record(accessToken: string, event: SignalEvent): Promise<void> {
      await rest(accessToken, "rpc/record_agent_signal", {
        body: {
          p_grant_id: event.grantId,
          p_client_id: event.clientId,
          p_agent_name: event.agentName,
          p_agent_type: event.agentType,
          p_kind: event.kind,
          p_detail: event.detail,
        },
        prefer: "return=minimal",
      });
    },
    async setLabel(accessToken: string, row: {
      grantId: string;
      clientId: string;
      agentName: string;
      agentType: string;
      label: string | null;
    }): Promise<void> {
      await rest(accessToken, "agent_connections?on_conflict=user_id,grant_id", {
        body: {
          grant_id: row.grantId,
          client_id: row.clientId,
          agent_name: row.agentName,
          agent_type: row.agentType,
          label: row.label,
        },
        prefer: "resolution=merge-duplicates,return=minimal",
      });
    },
  };
}

export async function recordAgentSignalQuietly(
  env: { SUPABASE_URL?: string; SUPABASE_ANON_KEY?: string },
  accessToken: string,
  event: SignalEvent,
): Promise<void> {
  if (!env.SUPABASE_URL || !env.SUPABASE_ANON_KEY || !accessToken) return;
  try {
    await createAgentSignalStore({ supabaseUrl: env.SUPABASE_URL, anonKey: env.SUPABASE_ANON_KEY }).record(accessToken, event);
  } catch (error) {
    const code = error instanceof AgentStoreError ? error.code : "error";
    console.error(JSON.stringify({ message: "agent signal failed", code }));
  }
}

function groupConnections(connections: ConnectionRow[], signals: SignalRow[]): StoredConnection[] {
  const byGrant = new Map<string, StoredConnection>();
  for (const row of connections) {
    const parsed = parseConnection(row);
    if (parsed) byGrant.set(parsed.grant_id, parsed);
  }
  for (const row of signals) {
    const signal = parseSignal(row);
    if (!signal) continue;
    const grantId = typeof row.grant_id === "string" ? row.grant_id : "";
    const host = byGrant.get(grantId);
    if (!host || host.signals.length >= 5) continue;
    host.signals.push(signal);
  }
  return [...byGrant.values()];
}

function parseConnection(row: ConnectionRow): StoredConnection | null {
  if (typeof row.grant_id !== "string" || typeof row.client_id !== "string") return null;
  if (typeof row.agent_name !== "string" || typeof row.agent_type !== "string") return null;
  return {
    grant_id: row.grant_id,
    client_id: row.client_id,
    agent_name: row.agent_name,
    agent_type: row.agent_type,
    label: typeof row.label === "string" ? row.label : null,
    disconnected_at: typeof row.disconnected_at === "string" ? row.disconnected_at : null,
    refresh_failed_at: typeof row.refresh_failed_at === "string" ? row.refresh_failed_at : null,
    last_seen_at: typeof row.last_seen_at === "string" ? row.last_seen_at : null,
    last_write_at: typeof row.last_write_at === "string" ? row.last_write_at : null,
    last_write_ok: row.last_write_ok === true,
    write_count: numberOrZero(row.write_count),
    image_write_count: numberOrZero(row.image_write_count),
    signals: [],
  };
}

function parseSignal(row: SignalRow): StoredSignal | null {
  if (typeof row.kind !== "string" || !KINDS.has(row.kind as SignalKind)) return null;
  if (typeof row.created_at !== "string") return null;
  return { kind: row.kind as SignalKind, created_at: row.created_at, detail: sanitizeDetail(row.detail) };
}

function numberOrZero(value: unknown): number {
  const number = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(number) || number < 0) return 0;
  return Math.floor(number);
}
