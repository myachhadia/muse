import { agentDisplayName, storedAgent } from "./agent-identity.ts";
import {
  agentTypeFromClient,
  deriveStatus,
  normalizeLabel,
  type AgentStatus,
  type SignalDetail,
  type SignalKind,
} from "./agent-signals.ts";
import { isMissingAgentStore, type StoredConnection } from "./agent-signal-store.ts";
import { allowedOrigin, bearer, corsHeaders, SCAN_MESSAGES, type ScanEnv } from "./scan-api.ts";
import { AuthTokenError, verifySupabaseAccessToken } from "./supabase-auth.ts";

/** One connected OAuth client, plus the health the rack can show. No tokens. */
export interface ConnectedAgent {
  grant_id: string;
  client_id: string;
  name: string;
  agent_type: string;
  label: string | null;
  created_at: string;
  scopes: string[];
  status: AgentStatus;
  last_write_at: string | null;
  last_write_ok: boolean;
  last_seen_at: string | null;
  write_count: number;
  signals: { kind: SignalKind; created_at: string; detail: SignalDetail }[];
}

export interface AgentGrant {
  id: string;
  clientId: string;
  userId: string;
  scope: string[];
  createdAt: number;
}

export interface AgentSignalInput {
  grantId: string;
  clientId: string;
  agentName: string;
  agentType: string;
  kind: SignalKind;
  detail: SignalDetail;
}

export interface AgentsDeps {
  verify?: typeof verifySupabaseAccessToken;
  listUserGrants: (
    userId: string,
    options?: { limit?: number; cursor?: string },
  ) => Promise<{ items: AgentGrant[]; cursor?: string }>;
  revokeGrant: (grantId: string, userId: string) => Promise<void>;
  lookupClient?: (clientId: string) => Promise<{ clientName?: string } | null>;
  loadHealth?: (accessToken: string) => Promise<StoredConnection[]>;
  recordSignal?: (accessToken: string, event: AgentSignalInput) => Promise<void>;
  setLabel?: (accessToken: string, row: {
    grantId: string;
    clientId: string;
    agentName: string;
    agentType: string;
    label: string | null;
  }) => Promise<void>;
}

const NOT_FOUND = "That connection was not found.";
const BAD_LABEL = "Use a title of 40 characters or fewer, with no special markup.";
const NOT_READY = "Connected agents are not ready yet.";

export async function handleAgentsRequest(request: Request, env: ScanEnv, deps: AgentsDeps): Promise<Response> {
  const headers = corsHeaders(request, env);
  headers.set("access-control-allow-methods", "GET, PATCH, DELETE, OPTIONS");
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
  const origin = request.headers.get("origin");
  if (origin && !allowedOrigin(origin, env)) return json({ message: SCAN_MESSAGES.unauthorized }, 403, headers);

  const url = new URL(request.url);
  const token = bearer(request);
  if (!token) return json({ message: SCAN_MESSAGES.unauthorized }, 401, headers);
  const verify = deps.verify ?? verifySupabaseAccessToken;
  let userId = "";
  try {
    const verified = await verify(token, { supabaseUrl: env.SUPABASE_URL, jwtSecret: env.SUPABASE_JWT_SECRET });
    userId = verified.userId;
  } catch (error) {
    if (error instanceof AuthTokenError || error instanceof Error) return json({ message: SCAN_MESSAGES.unauthorized }, 401, headers);
    throw error;
  }

  if (url.pathname === "/agents") {
    if (request.method !== "GET") return json({ message: SCAN_MESSAGES.unauthorized }, 405, headers);
    const grants = await listGrants(deps, userId);
    const health = await readHealth(deps, token);
    if (health === "error") return json({ message: NOT_READY }, 500, headers);
    const names = new Map<string, Promise<string>>();
    const live = new Set(grants.map((grant) => grant.id));
    const agents = await Promise.all(grants.map((grant) => presentGrant(deps, names, grant, health.get(grant.id) ?? null)));
    const gone = [...health.values()]
      .filter((row) => !live.has(row.grant_id))
      .sort((a, b) => (b.last_seen_at ?? "").localeCompare(a.last_seen_at ?? ""));
    for (const row of gone) {
      // The grant is gone from OAuth storage but the row still looks connected, so it
      // would keep taking an agent slot. Record the disconnect once. Rows seen in the
      // last few minutes are left alone, because a brand-new grant can lag the KV list.
      if (!row.disconnected_at && staleEnough(row)) {
        await noteDisconnected(deps, token, { id: row.grant_id, clientId: row.client_id, userId, scope: [], createdAt: 0 });
        row.disconnected_at = new Date().toISOString();
      }
      agents.push(presentStored(row));
    }
    return json({ agents }, 200, headers);
  }

  const match = /^\/agents\/([^/]+)$/.exec(url.pathname);
  if (!match || (request.method !== "DELETE" && request.method !== "PATCH")) return json({ message: NOT_FOUND }, 404, headers);
  let grantId = "";
  try {
    grantId = decodeURIComponent(match[1] ?? "");
  } catch {
    return json({ message: NOT_FOUND }, 404, headers);
  }
  if (!grantId || grantId.length > 200) return json({ message: NOT_FOUND }, 404, headers);
  const grants = await listGrants(deps, userId);
  const owned = grants.find((grant) => grant.id === grantId && grant.userId === userId);
  if (!owned) {
    if (request.method !== "DELETE") return json({ message: NOT_FOUND }, 404, headers);
    // No live grant, but the person's own stored row may still count against the
    // agent cap. Mark it disconnected so removing it in the storefront frees the slot.
    const health = await readHealth(deps, token);
    const stored = health === "error" ? null : health.get(grantId) ?? null;
    if (!stored) return json({ message: NOT_FOUND }, 404, headers);
    try {
      await deps.revokeGrant(grantId, userId);
    } catch {
      // Already gone from OAuth storage; nothing to revoke.
    }
    await noteDisconnected(deps, token, { id: stored.grant_id, clientId: stored.client_id, userId, scope: [], createdAt: 0 });
    return json({ revoked: true }, 200, headers);
  }

  if (request.method === "PATCH") return patchLabel(request, headers, deps, token, owned);
  await deps.revokeGrant(grantId, userId);
  await noteDisconnected(deps, token, owned);
  return json({ revoked: true }, 200, headers);
}

async function patchLabel(request: Request, headers: Headers, deps: AgentsDeps, token: string, grant: AgentGrant): Promise<Response> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ message: BAD_LABEL }, 400, headers);
  }
  if (!body || typeof body !== "object" || !("label" in body)) return json({ message: BAD_LABEL }, 400, headers);
  const parsed = normalizeLabel((body as { label: unknown }).label);
  if (!parsed.ok) return json({ message: BAD_LABEL }, 400, headers);
  const name = await resolveGrantName(deps, grant.clientId);
  const agentType = agentTypeFromClient(grant.clientId, name);
  if (!deps.setLabel) return json({ message: NOT_READY }, 500, headers);
  try {
    await deps.setLabel(token, {
      grantId: grant.id,
      clientId: grant.clientId,
      agentName: name,
      agentType,
      label: parsed.label,
    });
  } catch (error) {
    if (isMissingAgentStore(error)) return json({ message: NOT_READY }, 500, headers);
    console.error(JSON.stringify({ message: "agent label failed" }));
    return json({ message: NOT_READY }, 500, headers);
  }
  const health = await readHealth(deps, token);
  const row = health === "error" ? null : health.get(grant.id) ?? null;
  const agent = await presentGrant(deps, new Map(), grant, row ? { ...row, label: parsed.label } : {
    grant_id: grant.id,
    client_id: grant.clientId,
    agent_name: name,
    agent_type: agentType,
    label: parsed.label,
    disconnected_at: null,
    refresh_failed_at: null,
    last_seen_at: null,
    last_write_at: null,
    last_write_ok: false,
    write_count: 0,
    image_write_count: 0,
    signals: [],
  });
  return json({ agent }, 200, headers);
}

const STALE_MS = 10 * 60 * 1000;

function staleEnough(row: StoredConnection): boolean {
  const seen = Date.parse(row.last_seen_at ?? "");
  return Number.isNaN(seen) || Date.now() - seen > STALE_MS;
}

async function noteDisconnected(deps: AgentsDeps, token: string, grant: AgentGrant): Promise<void> {
  if (!deps.recordSignal) return;
  try {
    const name = await resolveGrantName(deps, grant.clientId);
    await deps.recordSignal(token, {
      grantId: grant.id,
      clientId: grant.clientId,
      agentName: name,
      agentType: agentTypeFromClient(grant.clientId, name),
      kind: "disconnected",
      detail: {},
    });
  } catch (error) {
    console.error(JSON.stringify({ message: "agent signal failed", code: error instanceof Error ? error.name : "error" }));
  }
}

async function readHealth(deps: AgentsDeps, token: string): Promise<Map<string, StoredConnection> | "error"> {
  if (!deps.loadHealth) return new Map();
  try {
    const rows = await deps.loadHealth(token);
    return new Map(rows.map((row) => [row.grant_id, row]));
  } catch (error) {
    if (isMissingAgentStore(error)) {
      console.error(JSON.stringify({ message: "agent health table missing" }));
      return new Map();
    }
    console.error(JSON.stringify({ message: "agent health failed" }));
    return "error";
  }
}

async function presentGrant(
  deps: AgentsDeps,
  names: Map<string, Promise<string>>,
  grant: AgentGrant,
  row: StoredConnection | null,
): Promise<ConnectedAgent> {
  const name = await clientName(deps, names, grant.clientId);
  return buildAgent({
    grantId: grant.id,
    clientId: grant.clientId,
    name,
    createdAt: createdAtIso(grant.createdAt),
    scopes: grant.scope,
    grantActive: true,
    row,
  });
}

function presentStored(row: StoredConnection): ConnectedAgent {
  return buildAgent({
    grantId: row.grant_id,
    clientId: row.client_id,
    name: row.agent_name,
    createdAt: "",
    scopes: [],
    grantActive: false,
    row,
  });
}

function buildAgent(input: {
  grantId: string;
  clientId: string;
  name: string;
  createdAt: string;
  scopes: string[];
  grantActive: boolean;
  row: StoredConnection | null;
}): ConnectedAgent {
  const row = input.row;
  const agentType = row?.agent_type || agentTypeFromClient(input.clientId, input.name);
  return {
    grant_id: input.grantId,
    client_id: input.clientId,
    name: input.name,
    agent_type: agentType,
    label: row?.label ?? null,
    created_at: input.createdAt,
    scopes: input.scopes,
    status: deriveStatus({
      grantActive: input.grantActive,
      refreshFailed: Boolean(row?.refresh_failed_at),
      disconnected: Boolean(row?.disconnected_at),
      imageWriteCount: row?.image_write_count ?? 0,
    }),
    last_write_at: row?.last_write_at ?? null,
    last_write_ok: row?.last_write_ok ?? false,
    last_seen_at: row?.last_seen_at ?? null,
    write_count: row?.write_count ?? 0,
    signals: (row?.signals ?? []).slice(0, 5).map((signal) => ({
      kind: signal.kind,
      created_at: signal.created_at,
      detail: signal.detail,
    })),
  };
}

async function listGrants(deps: AgentsDeps, userId: string): Promise<AgentGrant[]> {
  const items: AgentGrant[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 20; page += 1) {
    const result = await deps.listUserGrants(userId, { limit: 100, cursor });
    for (const grant of result.items) {
      if (grant.userId === userId) items.push(grant);
    }
    if (!result.cursor || result.items.length === 0) break;
    cursor = result.cursor;
  }
  return items;
}

function clientName(deps: AgentsDeps, names: Map<string, Promise<string>>, clientId: string): Promise<string> {
  const cached = names.get(clientId);
  if (cached) return cached;
  const pending = resolveGrantName(deps, clientId);
  names.set(clientId, pending);
  return pending;
}

async function resolveGrantName(deps: AgentsDeps, clientId: string): Promise<string> {
  let clientNameText: string | undefined;
  if (deps.lookupClient) {
    try {
      clientNameText = (await deps.lookupClient(clientId))?.clientName;
    } catch {
      clientNameText = undefined;
    }
  }
  return storedAgent({ clientId, name: clientNameText })?.name ?? agentDisplayName(clientId, null);
}

function createdAtIso(createdAt: number): string {
  if (!Number.isFinite(createdAt)) return new Date(0).toISOString();
  const ms = createdAt < 1e12 ? createdAt * 1000 : createdAt;
  return new Date(ms).toISOString();
}

function json(body: unknown, status: number, headers: Headers): Response {
  const next = new Headers(headers);
  next.set("content-type", "application/json");
  return new Response(JSON.stringify(body), { status, headers: next });
}
