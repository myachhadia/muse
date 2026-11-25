import type { ToolEventWrite, UserDb } from "./db.ts";

const OUTCOMES = new Set([
  "ok",
  "reads_off",
  "over_daily_limit",
  "over_global_limit",
  "too_many_agents",
  "validation",
  "internal",
  "not_lead",
]);

/** Map a thrown error to a short code. Never returns the message. */
export function outcomeCode(error: unknown): string {
  if (error instanceof Error) {
    const code = (error as Error & { code?: unknown }).code;
    if (typeof code === "string" && OUTCOMES.has(code)) return code;
    if (error.name === "ReadClosedError") return "reads_off";
    if (error.name === "ZodError") return "validation";
    if (error.name === "DailyLimitError") return "over_daily_limit";
    if (error.name === "NotLeadError") return "not_lead";
  }
  return "internal";
}

/** Write one row. A telemetry failure is ignored. */
export async function noteEvent(db: UserDb, event: ToolEventWrite): Promise<void> {
  try {
    await db.recordToolEvent(event);
  } catch {
    // A missed row must not fail the tool call.
  }
}

/** Run a tool, then record ok or the outcome code. The original result or error is unchanged. */
export async function callAndRecord<T>(
  db: UserDb,
  meta: { tool: string; grantId: string | null },
  fn: () => Promise<T>,
): Promise<T> {
  const started = Date.now();
  try {
    const value = await fn();
    await noteEvent(db, {
      ...meta,
      kind: "tool",
      outcome: "ok",
      durationMs: Date.now() - started,
      once: false,
    });
    return value;
  } catch (error) {
    await noteEvent(db, {
      ...meta,
      kind: "tool",
      outcome: outcomeCode(error),
      durationMs: Math.max(0, Date.now() - started),
      once: false,
    });
    throw error;
  }
}

export function acceptedPhotoPick(value: unknown): boolean {
  if (!value || typeof value !== "object" || !("items" in value)) return false;
  const items = (value as { items?: unknown }).items;
  if (!Array.isArray(items)) return false;
  return items.some((item) => {
    if (!item || typeof item !== "object") return false;
    const image = (item as { image_url?: unknown }).image_url;
    return typeof image === "string" && image.startsWith("https://");
  });
}

/** Record a setup step from a request that has a user token. Failures are ignored. */
export async function recordToolEventQuietly(
  env: { SUPABASE_URL?: string; SUPABASE_ANON_KEY?: string },
  accessToken: string,
  event: ToolEventWrite,
): Promise<void> {
  try {
    if (!env.SUPABASE_URL || !env.SUPABASE_ANON_KEY || !accessToken) return;
    await globalThis.fetch.call(globalThis, new URL("/rest/v1/rpc/record_tool_event", env.SUPABASE_URL), {
      method: "POST",
      headers: {
        apikey: env.SUPABASE_ANON_KEY,
        authorization: `Bearer ${accessToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        p_grant_id: event.grantId,
        p_tool: event.tool,
        p_outcome: event.outcome,
        p_duration_ms: event.durationMs,
        p_kind: event.kind,
        p_once: event.once === true,
      }),
    });
  } catch {
    // A missed row must not fail the request.
  }
}
