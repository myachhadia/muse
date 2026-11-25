import { agentDisplayName, storedAgent } from "./agent-identity.ts";
import { allowedOrigin, bearer, corsHeaders, SCAN_MESSAGES, type ScanEnv } from "./scan-api.ts";
import { AuthTokenError, verifySupabaseAccessToken } from "./supabase-auth.ts";

/** One connected OAuth client. No access token, refresh token, or grant props. */
export interface ConnectedAgent {
  grant_id: string;
  client_id: string;
  name: string;
  created_at: string;
  scopes: string[];
}

export interface AgentGrant {
  id: string;
  clientId: string;
  userId: string;
  scope: string[];
  createdAt: number;
}

export interface AgentsDeps {
  verify?: typeof verifySupabaseAccessToken;
  listUserGrants: (
    userId: string,
    options?: { limit?: number; cursor?: string },
  ) => Promise<{ items: AgentGrant[]; cursor?: string }>;
  revokeGrant: (grantId: string, userId: string) => Promise<void>;
  lookupClient?: (clientId: string) => Promise<{ clientName?: string } | null>;
}

const NOT_FOUND = "That connection was not found.";

export async function handleAgentsRequest(request: Request, env: ScanEnv, deps: AgentsDeps): Promise<Response> {
  const headers = corsHeaders(request, env);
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
    const names = new Map<string, Promise<string>>();
    const agents = await Promise.all(grants.map(async (grant) => ({
      grant_id: grant.id,
      client_id: grant.clientId,
      name: await clientName(deps, names, grant.clientId),
      created_at: createdAtIso(grant.createdAt),
      scopes: grant.scope,
    } satisfies ConnectedAgent)));
    return json({ agents }, 200, headers);
  }

  const match = /^\/agents\/([^/]+)$/.exec(url.pathname);
  if (!match || request.method !== "DELETE") return json({ message: NOT_FOUND }, 404, headers);
  let grantId = "";
  try {
    grantId = decodeURIComponent(match[1] ?? "");
  } catch {
    return json({ message: NOT_FOUND }, 404, headers);
  }
  if (!grantId || grantId.length > 200) return json({ message: NOT_FOUND }, 404, headers);
  const grants = await listGrants(deps, userId);
  const owned = grants.find((grant) => grant.id === grantId && grant.userId === userId);
  if (!owned) return json({ message: NOT_FOUND }, 404, headers);
  await deps.revokeGrant(grantId, userId);
  return json({ revoked: true }, 200, headers);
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
  const pending = resolveName(deps, clientId);
  names.set(clientId, pending);
  return pending;
}

async function resolveName(deps: AgentsDeps, clientId: string): Promise<string> {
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
