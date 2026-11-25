import { boundFetch } from "./bound-fetch.ts";
import { recordToolEventQuietly } from "./telemetry.ts";
import { dailyCallCap, dailyCapsEnabled, dailyItemCap, expectedAccounts } from "./quota.ts";
import { AuthTokenError, verifySupabaseAccessToken } from "./supabase-auth.ts";
import { decryptWebhookKey, encryptWebhookKey, WebhookKeyError } from "./webhook-crypto.ts";

const DEFAULT_HOSTS = ["api2.cursor.sh"];
const DEFAULT_ORIGINS = [
  "https://muse-app.mya-chhadia.workers.dev",
  "http://127.0.0.1:8765",
  "http://localhost:8765",
];
const DEFAULT_COOLDOWN_SECONDS = 600;
const WEBHOOK_TIMEOUT_MS = 8000;

export const SCAN_MESSAGES = {
  woken: "Your bot is looking for new picks.",
  pending: "No webhook is connected. Your request is waiting until the next time your bot runs.",
  webhookFailed: "Your bot didn't start a scan. Your request is saved; check with your bot for its status.",
  routineOff: "Your bot's routine is off or couldn't start. Check with your bot and turn its routine on, then try again.",
  senderKey: "Your bot didn't accept the sender key. Paste the URL and key from the same routine in About.",
  allowlist: "Your bot's team blocks outside requests (IP allowlist). Check your bot's team settings.",
  unreachable: "Couldn't reach your bot. Check with your bot to see its status, then try again.",
  redirected: "Your bot's webhook address redirected. Copy the URL again from the routine in About and paste it exactly.",
  cooldown: "You can ask again in a few minutes.",
  cooldownWorking: "Your bot is already working on your last request. Check with your bot for progress.",
  cap: "You've reached today's Muse limit. Try again tomorrow.",
  unavailable: "Scan isn't available yet. Try again after the account update.",
  rejected: "Use the https webhook URL and sender key from your bot.",
  unauthorized: "Sign in, then try again.",
} as const;

interface WebhookAttempt {
  ok: boolean;
  status?: number;
  errorName?: string;
}

export interface ScanEnv {
  SUPABASE_URL: string;
  SUPABASE_ANON_KEY: string;
  SUPABASE_JWT_SECRET?: string;
  DAILY_CAPS_ENABLED?: string;
  EXPECTED_ACCOUNTS?: string;
  WEBHOOK_ENC_KEY?: string;
  SCAN_COOLDOWN_SECONDS?: string;
  WEBHOOK_HOSTS?: string;
  SCAN_ALLOWED_ORIGINS?: string;
}

export interface ScanRequestRow {
  requested_at: string;
  count: number;
  category: string;
  max_price: number | null;
  stores: string[];
  note: string;
  fulfilled_at: string | null;
  last_attempt_at: string | null;
}

export interface ScanWebhookRow {
  webhook_url: string;
  key_ciphertext: string;
  key_iv: string;
}

export interface ScanRepository {
  readRequest(): Promise<ScanRequestRow | null>;
  writeRequest(row: ScanRequestRow): Promise<void>;
  readWebhook(): Promise<ScanWebhookRow | null>;
  writeWebhook(row: ScanWebhookRow): Promise<void>;
  deleteWebhook(): Promise<void>;
  reserveScanCall(): Promise<boolean>;
}

export interface ScanDeps {
  fetch?: typeof fetch;
  now?: () => Date;
  verify?: typeof verifySupabaseAccessToken;
  repository?: (user: { userId: string; accessToken: string }) => ScanRepository;
}

interface ScanBody {
  count?: unknown;
  category?: unknown;
  max_price?: unknown;
  stores?: unknown;
  note?: unknown;
}

export async function handleScanRequest(request: Request, env: ScanEnv, deps: ScanDeps = {}): Promise<Response> {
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

  const fetchImpl = boundFetch(deps.fetch);
  const repository = (deps.repository ?? ((user) => createSupabaseScanRepository({ ...user, env, fetch: fetchImpl })))({
    userId,
    accessToken: token,
  });
  const now = deps.now ?? (() => new Date());

  try {
    if (url.pathname === "/scan-webhook") return await webhookRoute(request, env, repository, headers);
    if (url.pathname === "/scan" && request.method === "POST") return await scanRoute(request, env, repository, fetchImpl, now, headers);
    return json({ message: SCAN_MESSAGES.unauthorized }, 404, headers);
  } catch (error) {
    if (error instanceof ScanStoreError) return json({ message: SCAN_MESSAGES.unavailable }, 503, headers);
    throw error;
  }
}

async function webhookRoute(request: Request, env: ScanEnv, repository: ScanRepository, headers: Headers): Promise<Response> {
  if (request.method === "GET") {
    const row = await repository.readWebhook();
    return json(publicWebhook(row), 200, headers);
  }
  if (request.method === "DELETE") {
    await repository.deleteWebhook();
    return json({ connected: false, webhook_url: null }, 200, headers);
  }
  if (request.method !== "PUT") return json({ message: SCAN_MESSAGES.rejected }, 405, headers);
  const body = await readJson(request);
  const webhookUrl = validateWebhookUrl(body?.webhook_url, webhookHosts(env));
  const key = validateSenderKey(body?.key);
  if (!webhookUrl || !key) return json({ message: SCAN_MESSAGES.rejected }, 400, headers);
  if (!env.WEBHOOK_ENC_KEY) return json({ message: SCAN_MESSAGES.unavailable }, 503, headers);
  let encrypted: { key_iv: string; key_ciphertext: string };
  try {
    encrypted = await encryptWebhookKey(key, env.WEBHOOK_ENC_KEY);
  } catch (error) {
    if (error instanceof WebhookKeyError) return json({ message: SCAN_MESSAGES.unavailable }, 503, headers);
    throw error;
  }
  await repository.writeWebhook({ webhook_url: webhookUrl, ...encrypted });
  const token = bearer(request);
  if (token) {
    await recordToolEventQuietly(env, token, {
      grantId: null,
      tool: "connector_added",
      outcome: "ok",
      durationMs: 0,
      kind: "setup",
      once: true,
    });
  }
  return json({ connected: true, webhook_url: webhookUrl }, 200, headers);
}

async function scanRoute(
  request: Request,
  env: ScanEnv,
  repository: ScanRepository,
  fetchImpl: typeof fetch,
  now: () => Date,
  headers: Headers,
): Promise<Response> {
  const body = (await readJson(request)) ?? {};
  const fields = scanFields(body);
  const current = await repository.readRequest();
  const at = now();
  const cooldownMs = cooldownSeconds(env) * 1000;
  const last = current?.last_attempt_at ? Date.parse(current.last_attempt_at) : Number.NaN;
  if (!Number.isNaN(last) && at.getTime() - last < cooldownMs) {
    const message = scanAccepted(current) ? SCAN_MESSAGES.cooldownWorking : SCAN_MESSAGES.cooldown;
    return json({ status: "cooldown", message }, 200, headers);
  }
  const allowed = dailyCapsEnabled(env.DAILY_CAPS_ENABLED) ? await repository.reserveScanCall() : true;
  if (!allowed) return json({ status: "cap", message: SCAN_MESSAGES.cap }, 200, headers);

  const requestedAt = at.toISOString();
  const row: ScanRequestRow = {
    requested_at: requestedAt,
    count: fields.count,
    category: fields.category,
    max_price: fields.max_price,
    stores: fields.stores,
    note: fields.note,
    fulfilled_at: null,
    last_attempt_at: requestedAt,
  };
  await repository.writeRequest(row);
  const webhook = await repository.readWebhook();
  if (!webhook) {
    return json({ status: "pending", woken: false, message: SCAN_MESSAGES.pending, requested_at: requestedAt }, 200, headers);
  }
  const attempt = await postWebhook(webhook, row, env, fetchImpl);
  if (attempt.ok) {
    await rememberAcceptedScan(repository, row);
    return json({ status: "woken", woken: true, message: SCAN_MESSAGES.woken, requested_at: requestedAt }, 200, headers);
  }
  return json({ status: "pending", woken: false, message: webhookFailureMessage(attempt), requested_at: requestedAt }, 200, headers);
}

/** A 2xx webhook is recorded by setting last_attempt_at 1ms after requested_at. No new column. */
async function rememberAcceptedScan(repository: ScanRepository, row: ScanRequestRow): Promise<void> {
  const requestedMs = Date.parse(row.requested_at);
  if (Number.isNaN(requestedMs)) return;
  try {
    await repository.writeRequest({ ...row, last_attempt_at: new Date(requestedMs + 1).toISOString() });
  } catch (error) {
    if (!(error instanceof ScanStoreError)) throw error;
  }
}

function scanAccepted(row: ScanRequestRow | null): boolean {
  if (!row?.last_attempt_at || !row.requested_at) return false;
  const last = Date.parse(row.last_attempt_at);
  const requested = Date.parse(row.requested_at);
  return Number.isFinite(last) && Number.isFinite(requested) && last > requested && last - requested <= 5000;
}

async function postWebhook(webhook: ScanWebhookRow, row: ScanRequestRow, env: ScanEnv, fetchImpl: typeof fetch): Promise<WebhookAttempt> {
  if (!env.WEBHOOK_ENC_KEY) return { ok: false };
  let key = "";
  try {
    key = await decryptWebhookKey(webhook, env.WEBHOOK_ENC_KEY);
  } catch (error) {
    if (error instanceof WebhookKeyError) return { ok: false };
    throw error;
  }
  const target = validateWebhookUrl(webhook.webhook_url, webhookHosts(env));
  if (!target) return { ok: false };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), WEBHOOK_TIMEOUT_MS);
  try {
    const response = await fetchImpl(target, {
      method: "POST",
      redirect: "manual",
      headers: {
        authorization: `Bearer ${key}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        source: "muse",
        action: "scan_for_more",
        requested_at: row.requested_at,
        count: row.count,
        category: row.category,
        max_price: row.max_price,
        stores: row.stores,
        note: row.note,
      }),
      signal: controller.signal,
    });
    await response.body?.cancel().catch(() => undefined);
    const responseType = String(response.type);
    const redirected = responseType === "opaqueredirect" || response.status === 0 || (response.status >= 300 && response.status < 400);
    const attempt: WebhookAttempt = redirected
      ? { ok: false, status: response.status }
      : { ok: response.ok, status: response.status };
    logWebhook(attempt);
    return attempt;
  } catch (error) {
    const attempt = {
      ok: false,
      errorName: error instanceof Error && error.name ? error.name : "Error",
    };
    logWebhook(attempt, redactWebhookError(error instanceof Error ? error.message : "", target, key));
    return attempt;
  } finally {
    clearTimeout(timer);
    key = "";
  }
}

function webhookFailureMessage(attempt: WebhookAttempt): string {
  if (attempt.status === 400) return SCAN_MESSAGES.routineOff;
  if (attempt.status === 401) return SCAN_MESSAGES.senderKey;
  if (attempt.status === 403) return SCAN_MESSAGES.allowlist;
  if (attempt.status === 0 || (typeof attempt.status === "number" && attempt.status >= 300 && attempt.status < 400)) {
    return SCAN_MESSAGES.redirected;
  }
  if (attempt.errorName) return SCAN_MESSAGES.unreachable;
  return SCAN_MESSAGES.webhookFailed;
}

function logWebhook(attempt: WebhookAttempt, errorMessage?: string): void {
  if (attempt.errorName) {
    console.log(JSON.stringify({ message: "scan webhook", error: attempt.errorName, detail: errorMessage ?? "" }));
    return;
  }
  console.log(JSON.stringify({ message: "scan webhook", status: attempt.status }));
}

function redactWebhookError(message: string, webhookUrl: string, key: string): string {
  let text = message;
  const secrets: string[] = [];
  if (webhookUrl) secrets.push(webhookUrl);
  if (key) secrets.push(key);
  try {
    const parsed = new URL(webhookUrl);
    if (parsed.pathname && parsed.pathname !== "/") secrets.push(parsed.pathname);
    const pathId = parsed.pathname.split("/").filter(Boolean).pop();
    if (pathId) secrets.push(pathId);
  } catch {
    // The stored URL was already checked before the request.
  }
  secrets.filter((secret) => secret.length >= 3).sort((left, right) => right.length - left.length).forEach((secret) => {
    text = text.split(secret).join("");
  });
  text = text.replace(/bearer/gi, "");
  text = text.replace(/\s+/g, " ").trim();
  return text.length > 200 ? text.slice(0, 200) : text;
}

export function createSupabaseScanRepository(options: {
  env: ScanEnv;
  accessToken: string;
  fetch: typeof fetch;
}): ScanRepository {
  const base = options.env.SUPABASE_URL.replace(/\/$/, "");

  async function rest<T>(path: string, init: { method?: string; body?: unknown; prefer?: string } = {}): Promise<T> {
    const headers = new Headers();
    headers.set("apikey", options.env.SUPABASE_ANON_KEY);
    headers.set("authorization", `Bearer ${options.accessToken}`);
    headers.set("accept", "application/json");
    if (init.body !== undefined) headers.set("content-type", "application/json");
    if (init.prefer) headers.set("prefer", init.prefer);
    const response = await options.fetch(new URL(`/rest/v1/${path}`, base), {
      method: init.method ?? (init.body === undefined ? "GET" : "POST"),
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal: AbortSignal.timeout(10_000),
    });
    const text = await response.text();
    if (!response.ok) throw new ScanStoreError(response.status);
    return (text ? JSON.parse(text) : null) as T;
  }

  return {
    async readRequest() {
      const rows = await rest<ScanRequestRow[] | null>(
        "scan_requests?select=requested_at,count,category,max_price,stores,note,fulfilled_at,last_attempt_at&limit=1",
      );
      const row = Array.isArray(rows) ? rows[0] : undefined;
      return row ? normalizeRequest(row) : null;
    },
    async writeRequest(row) {
      await rest("scan_requests?on_conflict=user_id", {
        body: {
          requested_at: row.requested_at,
          count: row.count,
          category: row.category,
          max_price: row.max_price,
          stores: row.stores,
          note: row.note,
          fulfilled_at: null,
          last_attempt_at: row.last_attempt_at,
        },
        prefer: "resolution=merge-duplicates,return=minimal",
      });
    },
    async readWebhook() {
      const rows = await rest<ScanWebhookRow[] | null>("scan_webhooks?select=webhook_url,key_ciphertext,key_iv&limit=1");
      const row = Array.isArray(rows) ? rows[0] : undefined;
      if (!row?.webhook_url || !row.key_ciphertext || !row.key_iv) return null;
      return { webhook_url: row.webhook_url, key_ciphertext: row.key_ciphertext, key_iv: row.key_iv };
    },
    async writeWebhook(row) {
      await rest("scan_webhooks?on_conflict=user_id", {
        body: {
          webhook_url: row.webhook_url,
          key_ciphertext: row.key_ciphertext,
          key_iv: row.key_iv,
        },
        prefer: "resolution=merge-duplicates,return=minimal",
      });
    },
    async deleteWebhook() {
      await rest("scan_webhooks", { method: "DELETE", prefer: "return=minimal" });
    },
    async reserveScanCall() {
      const accounts = expectedAccounts(options.env.EXPECTED_ACCOUNTS);
      const payload = await rest<{ allowed?: boolean }>("rpc/consume_daily_quota", {
        method: "POST",
        body: {
          p_tool_calls: 1,
          p_recommendation_items: 0,
          p_call_limit: dailyCallCap(accounts),
          p_item_limit: dailyItemCap(accounts),
        },
      });
      return payload?.allowed === true;
    },
  };
}

class ScanStoreError extends Error {
  constructor(readonly status: number) {
    super("scan_store");
    this.name = "ScanStoreError";
  }
}

function publicWebhook(row: ScanWebhookRow | null): { connected: boolean; webhook_url: string | null } {
  if (!row) return { connected: false, webhook_url: null };
  return { connected: true, webhook_url: row.webhook_url };
}

function normalizeRequest(row: ScanRequestRow): ScanRequestRow {
  const amount = row.max_price == null ? null : Number(row.max_price);
  return {
    requested_at: String(row.requested_at),
    count: clampCount(row.count),
    category: typeof row.category === "string" ? row.category : "",
    max_price: amount != null && Number.isFinite(amount) ? amount : null,
    stores: Array.isArray(row.stores) ? row.stores.filter((store) => typeof store === "string") : [],
    note: typeof row.note === "string" ? row.note : "",
    fulfilled_at: row.fulfilled_at ?? null,
    last_attempt_at: row.last_attempt_at ?? null,
  };
}

function scanFields(body: ScanBody): { count: number; category: string; max_price: number | null; stores: string[]; note: string } {
  const price = typeof body.max_price === "number" ? body.max_price : body.max_price == null ? null : Number(body.max_price);
  const stores: string[] = [];
  if (Array.isArray(body.stores)) {
    for (const store of body.stores) {
      if (typeof store !== "string") continue;
      const name = store.trim();
      if (!name || name.length > 80 || stores.length >= 8 || stores.includes(name)) continue;
      stores.push(name);
    }
  }
  return {
    count: clampCount(body.count),
    category: clip(body.category, 80),
    max_price: price != null && Number.isFinite(price) && price >= 0 && price <= 100000 ? price : null,
    stores,
    note: clip(body.note, 160),
  };
}

function clampCount(value: unknown): number {
  const count = Number(value);
  if (!Number.isFinite(count)) return 5;
  return Math.max(1, Math.min(8, Math.round(count)));
}

function clip(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  return value.replace(/\s+/g, " ").trim().slice(0, max);
}

export function validateWebhookUrl(value: unknown, hosts: string[]): string | null {
  if (typeof value !== "string" || value.length > 300) return null;
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;
  if (url.username || url.password || url.search || url.hash) return null;
  if (!hosts.includes(url.hostname.toLowerCase())) return null;
  if (!url.pathname || url.pathname === "/") return null;
  return url.toString();
}

function validateSenderKey(value: unknown): string | null {
  if (typeof value !== "string") return null;
  let key = value.trim();
  if (/^Bearer\s+/i.test(key)) key = key.replace(/^Bearer\s+/i, "").trim();
  if (key.length < 8 || key.length > 256) return null;
  if (/[\u0000-\u001F\u007F]/.test(key) || /\s/.test(key)) return null;
  return key;
}

function webhookHosts(env: ScanEnv): string[] {
  return listSetting(env.WEBHOOK_HOSTS, DEFAULT_HOSTS);
}

function cooldownSeconds(env: ScanEnv): number {
  const parsed = Number(env.SCAN_COOLDOWN_SECONDS);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 86_400) return DEFAULT_COOLDOWN_SECONDS;
  return parsed;
}

export function allowedOrigin(origin: string, env: ScanEnv): boolean {
  return listSetting(env.SCAN_ALLOWED_ORIGINS, DEFAULT_ORIGINS).includes(origin.toLowerCase());
}

function listSetting(value: string | undefined, fallback: string[]): string[] {
  if (!value || !value.trim()) return fallback;
  const items = value
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
  return items.length ? items : fallback;
}

export function corsHeaders(request: Request, env: ScanEnv): Headers {
  const headers = new Headers();
  headers.set("cache-control", "no-store");
  const origin = request.headers.get("origin");
  if (origin && allowedOrigin(origin, env)) {
    headers.set("access-control-allow-origin", origin);
    headers.set("vary", "origin");
    headers.set("access-control-allow-headers", "authorization, content-type");
    headers.set("access-control-allow-methods", "GET, PUT, POST, DELETE, OPTIONS");
  }
  return headers;
}

export function bearer(request: Request): string | null {
  const header = request.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(\S+)$/i.exec(header);
  return match ? match[1] : null;
}

async function readJson(request: Request): Promise<Record<string, unknown> | null> {
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > 8192) return null;
  const text = await request.text();
  if (!text || text.length > 8192) return null;
  try {
    const payload = JSON.parse(text) as unknown;
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;
    return payload as Record<string, unknown>;
  } catch {
    return null;
  }
}

function json(body: unknown, status: number, headers: Headers): Response {
  const next = new Headers(headers);
  next.set("content-type", "application/json");
  return new Response(JSON.stringify(body), { status, headers: next });
}
