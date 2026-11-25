import { clientIdHost } from "./agent-identity.ts";

/** What GET /agents reports. Derived, never stored as a free-form string from the client. */
export type AgentStatus = "healthy" | "needs_setup" | "disconnected";

export type SignalKind =
  | "grant_created"
  | "token_refreshed"
  | "refresh_failed"
  | "write_ok"
  | "write_rejected"
  | "disconnected";

export interface SignalDetail {
  tool?: string;
  has_image?: boolean;
  item_id?: string;
}

export interface SignalEvent {
  grantId: string;
  clientId: string;
  agentName: string;
  agentType: string;
  kind: SignalKind;
  detail: SignalDetail;
}

const APP_TYPES: { type: string; needles: string[] }[] = [
  { type: "ChatGPT", needles: ["chatgpt", "openai"] },
  { type: "Claude", needles: ["claude", "anthropic"] },
  { type: "Gemini", needles: ["gemini"] },
  { type: "Copilot", needles: ["copilot"] },
  { type: "Grok", needles: ["grok", "x.ai", "xai"] },
];

const CONTROL = /[\u0000-\u001F\u007F]/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Counters on one connection. record_agent_signal applies the same transitions. */
export interface ConnectionSnapshot {
  disconnectedAt: string | null;
  refreshFailedAt: string | null;
  lastSeenAt: string | null;
  lastWriteAt: string | null;
  lastWriteOk: boolean;
  writeCount: number;
  imageWriteCount: number;
}

export function blankConnection(): ConnectionSnapshot {
  return {
    disconnectedAt: null,
    refreshFailedAt: null,
    lastSeenAt: null,
    lastWriteAt: null,
    lastWriteOk: false,
    writeCount: 0,
    imageWriteCount: 0,
  };
}

export function deriveStatus(input: {
  grantActive: boolean;
  refreshFailed: boolean;
  disconnected: boolean;
  imageWriteCount: number;
}): AgentStatus {
  if (!input.grantActive || input.refreshFailed || input.disconnected) return "disconnected";
  if (input.imageWriteCount > 0) return "healthy";
  return "needs_setup";
}

/** App name from the OAuth client id and registered client name. */
export function agentTypeFromClient(clientId: string, clientName?: string | null): string {
  const hay = `${clientIdHost(clientId)} ${clientId} ${clientName ?? ""}`.toLowerCase();
  for (const entry of APP_TYPES) {
    if (entry.needles.some((needle) => hay.includes(needle))) return entry.type;
  }
  const named = (clientName ?? "").replace(/\s+/g, " ").trim();
  if (named) return named.slice(0, 40);
  return "Agent";
}

export function normalizeLabel(value: unknown): { ok: true; label: string | null } | { ok: false } {
  if (value == null) return { ok: true, label: null };
  if (typeof value !== "string") return { ok: false };
  if (CONTROL.test(value) || /[<>]/.test(value)) return { ok: false };
  const collapsed = value.replace(/\s+/g, " ").trim();
  if (!collapsed) return { ok: true, label: null };
  if (collapsed.length > 40) return { ok: false };
  return { ok: true, label: collapsed };
}

/** https image_url, or any non-empty image_urls entry. A client has_image flag is ignored. */
export function payloadHasImage(input: unknown): boolean {
  if (!input || typeof input !== "object") return false;
  if (Array.isArray(input)) return input.some((item) => payloadHasImage(item));
  const record = input as Record<string, unknown>;
  if (httpsUrl(record.image_url)) return true;
  if (Array.isArray(record.image_urls) && record.image_urls.some((entry) => typeof entry === "string" && entry.trim().length > 0)) {
    return true;
  }
  if (Array.isArray(record.items) && record.items.some((item) => payloadHasImage(item))) return true;
  return false;
}

export function applyConnection(
  row: ConnectionSnapshot,
  event: { kind: SignalKind; at: string; hasImage?: boolean },
): ConnectionSnapshot {
  const next: ConnectionSnapshot = { ...row, lastSeenAt: event.at };
  switch (event.kind) {
    case "write_ok":
      next.lastWriteAt = event.at;
      next.lastWriteOk = true;
      next.writeCount += 1;
      if (event.hasImage === true) next.imageWriteCount += 1;
      return next;
    case "write_rejected":
      next.lastWriteAt = event.at;
      next.lastWriteOk = false;
      return next;
    case "disconnected":
      next.disconnectedAt = event.at;
      return next;
    case "refresh_failed":
      next.refreshFailedAt = event.at;
      return next;
    case "token_refreshed":
    case "grant_created":
      next.refreshFailedAt = null;
      return next;
    default: {
      const unreachable: never = event.kind;
      return unreachable;
    }
  }
}

export function signalFromWrite(input: {
  grantId: string;
  clientId: string;
  agentName: string;
  agentType: string;
  tool: string;
  input: unknown;
  ok: boolean;
  itemId?: string | null;
}): SignalEvent {
  const detail: SignalDetail = {};
  const tool = input.tool.trim().slice(0, 80);
  if (tool) detail.tool = tool;
  if (input.ok) {
    detail.has_image = payloadHasImage(input.input);
    if (input.itemId && UUID.test(input.itemId)) detail.item_id = input.itemId;
  } else {
    detail.has_image = false;
  }
  return {
    grantId: input.grantId,
    clientId: input.clientId,
    agentName: input.agentName,
    agentType: input.agentType,
    kind: input.ok ? "write_ok" : "write_rejected",
    detail,
  };
}

/** The one uuid on a tool result. Several uuids are ambiguous, so none is stored. */
export function itemIdFromValue(value: unknown): string | null {
  const found = new Set<string>();
  collectIds(value, found, 0);
  if (found.size !== 1) return null;
  const [only] = found;
  return only ?? null;
}

function collectIds(value: unknown, found: Set<string>, depth: number): void {
  if (depth > 6 || !value || typeof value !== "object") return;
  if (Array.isArray(value)) {
    for (const item of value) collectIds(item, found, depth + 1);
    return;
  }
  const record = value as Record<string, unknown>;
  for (const key of ["id", "item_id"]) {
    const id = record[key];
    if (typeof id === "string" && UUID.test(id)) found.add(id.toLowerCase());
  }
  for (const nested of Object.values(record)) {
    if (nested && typeof nested === "object") collectIds(nested, found, depth + 1);
  }
}

export function sanitizeDetail(value: unknown): SignalDetail {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const record = value as Record<string, unknown>;
  const detail: SignalDetail = {};
  if (typeof record.tool === "string") {
    const tool = record.tool.trim().slice(0, 80);
    if (tool) detail.tool = tool;
  }
  if (typeof record.has_image === "boolean") detail.has_image = record.has_image;
  if (typeof record.item_id === "string" && UUID.test(record.item_id)) detail.item_id = record.item_id;
  return detail;
}

function httpsUrl(value: unknown): boolean {
  return typeof value === "string" && value.startsWith("https://");
}
