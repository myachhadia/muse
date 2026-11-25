import type { UserDb } from "./db.ts";
import { allowedOrigin, bearer, corsHeaders, SCAN_MESSAGES, type ScanEnv } from "./scan-api.ts";
import { AuthTokenError, verifySupabaseAccessToken } from "./supabase-auth.ts";
import { readAccountUsage, type UsageSnapshot } from "./tools.ts";

export interface UsageDeps {
  verify?: typeof verifySupabaseAccessToken;
  database: (accessToken: string) => Promise<UserDb> | UserDb;
}

export function usageBody(snapshot: UsageSnapshot): UsageSnapshot {
  return {
    plan: snapshot.plan,
    upgrade: snapshot.upgrade,
    agents: snapshot.agents,
    classes: snapshot.classes,
    picks: snapshot.picks,
    resets_at: snapshot.resets_at,
  };
}

export async function handleUsageRequest(request: Request, env: ScanEnv, deps: UsageDeps): Promise<Response> {
  const headers = corsHeaders(request, env);
  headers.set("access-control-allow-methods", "GET, OPTIONS");
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
  const origin = request.headers.get("origin");
  if (origin && !allowedOrigin(origin, env)) return json({ message: SCAN_MESSAGES.unauthorized }, 403, headers);
  if (new URL(request.url).pathname !== "/usage") return json({ message: "Not found." }, 404, headers);
  if (request.method !== "GET") return json({ message: SCAN_MESSAGES.unauthorized }, 405, headers);

  const token = bearer(request);
  if (!token) return json({ message: SCAN_MESSAGES.unauthorized }, 401, headers);
  const verify = deps.verify ?? verifySupabaseAccessToken;
  try {
    await verify(token, { supabaseUrl: env.SUPABASE_URL, jwtSecret: env.SUPABASE_JWT_SECRET });
  } catch (error) {
    if (error instanceof AuthTokenError || error instanceof Error) return json({ message: SCAN_MESSAGES.unauthorized }, 401, headers);
    throw error;
  }

  const db = await deps.database(token);
  return json(usageBody(await readAccountUsage(db)), 200, headers);
}

function json(body: unknown, status: number, headers: Headers): Response {
  const next = new Headers(headers);
  next.set("content-type", "application/json");
  return new Response(JSON.stringify(body), { status, headers: next });
}
