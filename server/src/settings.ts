import writeErrors from "../../shared/write-errors.json" with { type: "json" };
import { CATEGORY_NAMES, canonicalCategory } from "./categories.ts";
import type { RecommendationItemInput } from "./schemas.ts";

export const SETTINGS_VERSION = 1;

export const WRITE_ERROR_CODES = [
  "missing_image",
  "bad_link",
  "over_budget",
  "over_daily_limit",
  "over_global_limit",
  "too_many_agents",
  "reads_off",
  "paused",
  "duplicate",
  "rack_full",
  "bad_price",
  "outside_categories",
  "over_run",
  "stale_contract",
  "not_lead",
] as const;

export type WriteErrorCode = (typeof WRITE_ERROR_CODES)[number];

const SENTENCES: Record<WriteErrorCode, string> = writeErrors;

export function writeErrorSentence(code: WriteErrorCode): string {
  return SENTENCES[code];
}

export type PriceBand = "under_100" | "100_to_300" | "over_300";
export type SetupStep = "signed_up" | "choose_app" | "connect" | "name" | "first_pick" | "preferences" | "ready";
export type Rhythm = "weekly" | "twice_weekly";
export type FieldSource = "usual" | "custom";

export interface ContextReads {
  taste: boolean;
  saves: boolean;
  passes: boolean;
  closet: boolean;
  purchases: boolean;
}

export interface AccountStored {
  weekly_budget: number | null;
  lead_grant_id: string | null;
  price_band: PriceBand | null;
  categories: string[] | null;
  brands_prefer: string[] | null;
  brands_avoid: string[] | null;
  currency: string | null;
  region: string | null;
  setup_step: SetupStep | null;
  setup_app: string | null;
  setup_updated_at: string | null;
}

export interface AgentSettings {
  version?: number;
  focus_note?: string | null;
  categories?: string[] | null;
  picks_per_run?: number | null;
  rhythm?: Rhythm | null;
  cadence_days?: number[] | null;
  context_reads?: Partial<ContextReads> | null;
}

export interface ConnectionStored {
  settings: AgentSettings | null;
  paused_at: string | null;
  label?: string | null;
  agent_name?: string | null;
  /** Set once the person removes the agent or its access ends. Such a row no longer takes an agent slot. */
  disconnected_at?: string | null;
  /** Set while the agent's sign-in cannot refresh. Such a row no longer takes an agent slot. */
  refresh_failed_at?: string | null;
}

export interface EffectiveSettings {
  version: typeof SETTINGS_VERSION;
  weekly_budget: number;
  picks_per_run: number;
  currency: string;
  region: string;
  price_band: PriceBand | null;
  preferred_categories: string[] | null;
  focus_categories: string[] | null;
  brands_prefer: string[];
  brands_avoid: string[];
  focus_note: string | null;
  rhythm: Rhythm;
  cadence_days: number[];
  paused: boolean;
  context_reads: ContextReads;
  lead_grant_id: string | null;
  field_source: {
    picks_per_run: FieldSource;
    focus_note: FieldSource;
    focus_categories: FieldSource;
    rhythm: FieldSource;
    cadence_days: FieldSource;
    context_reads: FieldSource;
    paused: FieldSource;
  };
}

export const DEFAULT_CONTEXT_READS: ContextReads = {
  taste: true,
  saves: true,
  passes: true,
  closet: false,
  purchases: false,
};

/** Null stored fields stay null so a later default still applies to people who never chose. */
export const DEFAULT_SETTINGS = {
  version: SETTINGS_VERSION,
  weekly_budget: 24,
  picks_per_run: 6,
  currency: "USD",
  region: "United States",
  price_band: null as PriceBand | null,
  preferred_categories: null as string[] | null,
  focus_categories: null as string[] | null,
  brands_prefer: [] as string[],
  brands_avoid: [] as string[],
  focus_note: null as string | null,
  rhythm: "weekly" as Rhythm,
  cadence_days: [0] as number[],
  paused: false,
  context_reads: DEFAULT_CONTEXT_READS,
  lead_grant_id: null as string | null,
} as const;

const PRICE_BANDS = new Set<PriceBand>(["under_100", "100_to_300", "over_300"]);
const SETUP_STEPS = new Set<SetupStep>(["signed_up", "choose_app", "connect", "name", "first_pick", "preferences", "ready"]);
const RHYTHMS = new Set<Rhythm>(["weekly", "twice_weekly"]);
const READ_KEYS = ["taste", "saves", "passes", "closet", "purchases"] as const;
const TRACKING = new Set([
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
  "utm_id",
  "fbclid",
  "gclid",
  "gbraid",
  "wbraid",
  "mc_cid",
  "mc_eid",
  "igshid",
  "_ga",
  "ref",
  "ref_src",
]);

export function emptyAccount(): AccountStored {
  return {
    weekly_budget: null,
    lead_grant_id: null,
    price_band: null,
    categories: null,
    brands_prefer: null,
    brands_avoid: null,
    currency: null,
    region: null,
    setup_step: null,
    setup_app: null,
    setup_updated_at: null,
  };
}

export function canonicalUrl(value: string): string | null {
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    return null;
  }
  if ((url.protocol !== "http:" && url.protocol !== "https:") || !url.hostname) return null;
  url.hostname = url.hostname.toLowerCase();
  url.hash = "";
  url.username = "";
  url.password = "";
  const kept = new URLSearchParams();
  for (const [key, item] of url.searchParams) {
    if (TRACKING.has(key.toLowerCase())) continue;
    kept.append(key, item);
  }
  const query = kept.toString();
  url.search = query ? `?${query}` : "";
  if (url.pathname.length > 1 && url.pathname.endsWith("/")) url.pathname = url.pathname.replace(/\/+$/, "");
  const text = url.toString();
  if (text.length > 2000) return null;
  return text;
}

export function hasHttpsImage(input: { image_url?: string | null; image_urls?: string[] | null }): boolean {
  const urls = [input.image_url, ...(input.image_urls ?? [])];
  return urls.some((value) => {
    if (!value) return false;
    try {
      const url = new URL(value);
      return url.protocol === "https:" && !url.username && !url.password;
    } catch {
      return false;
    }
  });
}

function cleanLabel(value: string): string | null {
  const text = value.trim().replace(/\s+/g, " ");
  if (!text || text.length > 80) return null;
  if (/[<>]/.test(text) || /[\u0000-\u001F\u007F]/.test(text)) return null;
  return text;
}

function categoryList(value: unknown): string[] | null {
  if (value == null) return null;
  if (!Array.isArray(value)) return null;
  const names: string[] = [];
  for (const entry of value) {
    if (typeof entry !== "string") return null;
    const canonical = canonicalCategory(entry);
    if (!canonical || !CATEGORY_NAMES.includes(canonical)) return null;
    if (!names.includes(canonical)) names.push(canonical);
  }
  if (names.length > 10) return null;
  return names.length ? names : null;
}

function labelList(value: unknown): string[] | null {
  if (value == null) return null;
  if (!Array.isArray(value)) return null;
  const names: string[] = [];
  for (const entry of value) {
    if (typeof entry !== "string") return null;
    const label = cleanLabel(entry);
    if (!label) return null;
    if (!names.some((name) => name.toLowerCase() === label.toLowerCase())) names.push(label);
  }
  if (names.length > 20) return null;
  return names.length ? names : null;
}

export function parseAccountSettings(value: unknown): AccountStored | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  const account = emptyAccount();
  if ("weekly_budget" in row && row.weekly_budget != null) {
    if (typeof row.weekly_budget !== "number" || !Number.isInteger(row.weekly_budget)) return null;
    if (row.weekly_budget < 1 || row.weekly_budget > 500) return null;
    account.weekly_budget = row.weekly_budget;
  }
  if ("lead_grant_id" in row && row.lead_grant_id != null) {
    if (typeof row.lead_grant_id !== "string") return null;
    const grant = row.lead_grant_id.trim();
    if (!grant || grant.length > 200) return null;
    account.lead_grant_id = grant;
  }
  if ("price_band" in row && row.price_band != null) {
    if (typeof row.price_band !== "string" || !PRICE_BANDS.has(row.price_band as PriceBand)) return null;
    account.price_band = row.price_band as PriceBand;
  }
  if ("categories" in row) {
    if (row.categories == null) account.categories = null;
    else {
      const categories = categoryList(row.categories);
      if (row.categories != null && categories == null && Array.isArray(row.categories) && row.categories.length > 0) return null;
      account.categories = categories;
    }
  }
  if ("brands_prefer" in row && row.brands_prefer != null) {
    const brands = labelList(row.brands_prefer);
    if (brands == null) return null;
    account.brands_prefer = brands;
  }
  if ("brands_avoid" in row && row.brands_avoid != null) {
    const brands = labelList(row.brands_avoid);
    if (brands == null) return null;
    account.brands_avoid = brands;
  }
  if ("currency" in row && row.currency != null) {
    if (typeof row.currency !== "string" || !/^[A-Z]{3}$/.test(row.currency)) return null;
    account.currency = row.currency;
  }
  if ("region" in row && row.region != null) {
    if (typeof row.region !== "string") return null;
    const region = row.region.trim().replace(/\s+/g, " ");
    if (!region || region.length > 80) return null;
    account.region = region;
  }
  if ("setup_step" in row && row.setup_step != null) {
    if (typeof row.setup_step !== "string" || !SETUP_STEPS.has(row.setup_step as SetupStep)) return null;
    account.setup_step = row.setup_step as SetupStep;
  }
  if ("setup_app" in row && row.setup_app != null) {
    if (typeof row.setup_app !== "string") return null;
    const app = row.setup_app.trim();
    if (!app || app.length > 40) return null;
    account.setup_app = app;
  }
  if ("setup_updated_at" in row && row.setup_updated_at != null) {
    if (typeof row.setup_updated_at !== "string") return null;
    account.setup_updated_at = row.setup_updated_at;
  }
  return account;
}

export function parseAgentSettings(value: unknown): AgentSettings | null {
  if (value == null) return null;
  if (typeof value !== "object" || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  const settings: AgentSettings = {};
  if ("version" in row && row.version != null) {
    if (row.version !== SETTINGS_VERSION) return null;
    settings.version = SETTINGS_VERSION;
  }
  if ("focus_note" in row) {
    if (row.focus_note == null) settings.focus_note = null;
    else if (typeof row.focus_note === "string") {
      const note = row.focus_note.trim().replace(/\s+/g, " ");
      if (note.length > 80 || /[<>]/.test(note) || /[\u0000-\u001F\u007F]/.test(note)) return null;
      settings.focus_note = note || null;
    } else return null;
  }
  if ("categories" in row) {
    if (row.categories == null) settings.categories = null;
    else {
      const categories = categoryList(row.categories);
      if (categories == null && Array.isArray(row.categories) && row.categories.length > 0) return null;
      settings.categories = categories;
    }
  }
  if ("picks_per_run" in row) {
    if (row.picks_per_run == null) settings.picks_per_run = null;
    else if (typeof row.picks_per_run !== "number" || !Number.isInteger(row.picks_per_run)) return null;
    else if (row.picks_per_run < 1 || row.picks_per_run > 25) return null;
    else settings.picks_per_run = row.picks_per_run;
  }
  if ("rhythm" in row) {
    if (row.rhythm == null) settings.rhythm = null;
    else if (typeof row.rhythm !== "string" || !RHYTHMS.has(row.rhythm as Rhythm)) return null;
    else settings.rhythm = row.rhythm as Rhythm;
  }
  if ("cadence_days" in row) {
    if (row.cadence_days == null) settings.cadence_days = null;
    else if (!Array.isArray(row.cadence_days)) return null;
    else {
      const days: number[] = [];
      for (const day of row.cadence_days) {
        if (typeof day !== "number" || !Number.isInteger(day) || day < 0 || day > 6) return null;
        if (!days.includes(day)) days.push(day);
      }
      settings.cadence_days = days.length ? days : null;
    }
  }
  if ("context_reads" in row) {
    if (row.context_reads == null) settings.context_reads = null;
    else if (typeof row.context_reads !== "object" || Array.isArray(row.context_reads)) return null;
    else {
      const reads: Partial<ContextReads> = {};
      const source = row.context_reads as Record<string, unknown>;
      for (const key of Object.keys(source)) {
        if (!READ_KEYS.includes(key as (typeof READ_KEYS)[number])) return null;
      }
      for (const key of READ_KEYS) {
        if (!(key in source) || source[key] == null) continue;
        if (typeof source[key] !== "boolean") return null;
        reads[key] = source[key] as boolean;
      }
      settings.context_reads = reads;
    }
  }
  return settings;
}

function chosen<T>(value: T | null | undefined, fallback: T): { value: T; source: FieldSource } {
  if (value == null) return { value: fallback, source: "usual" };
  return { value, source: "custom" };
}

/** Default, then the account row, then this agent's override. Null means the previous layer. */
export function effectiveSettings(input: {
  account: AccountStored | null;
  agent: AgentSettings | null;
  pausedAt?: string | null;
}): EffectiveSettings {
  const account = input.account ?? emptyAccount();
  const agent = input.agent ?? {};
  const picks = chosen(agent.picks_per_run, DEFAULT_SETTINGS.picks_per_run);
  const note = chosen(agent.focus_note, DEFAULT_SETTINGS.focus_note);
  const focus = chosen(agent.categories, DEFAULT_SETTINGS.focus_categories);
  const rhythm = chosen(agent.rhythm, DEFAULT_SETTINGS.rhythm);
  const days = chosen(agent.cadence_days, [...DEFAULT_SETTINGS.cadence_days]);
  const reads = chosen(agent.context_reads, null);
  const paused = Boolean(input.pausedAt);
  return {
    version: SETTINGS_VERSION,
    weekly_budget: account.weekly_budget ?? DEFAULT_SETTINGS.weekly_budget,
    picks_per_run: picks.value,
    currency: account.currency ?? DEFAULT_SETTINGS.currency,
    region: account.region ?? DEFAULT_SETTINGS.region,
    price_band: account.price_band,
    preferred_categories: account.categories,
    focus_categories: focus.value,
    brands_prefer: account.brands_prefer ?? [],
    brands_avoid: account.brands_avoid ?? [],
    focus_note: note.value,
    rhythm: rhythm.value,
    cadence_days: days.value,
    paused,
    context_reads: { ...DEFAULT_CONTEXT_READS, ...(reads.value ?? {}) },
    lead_grant_id: account.lead_grant_id,
    field_source: {
      picks_per_run: picks.source,
      focus_note: note.source,
      focus_categories: focus.source,
      rhythm: rhythm.source,
      cadence_days: days.source,
      context_reads: reads.source,
      paused: paused ? "custom" : "usual",
    },
  };
}

/** Problems that can be decided from the item and the merged settings, before the rack is read. */
export function itemWriteCode(
  item: Pick<RecommendationItemInput, "url" | "image_url" | "image_urls" | "price" | "category">,
  settings: EffectiveSettings,
): WriteErrorCode | null {
  if (!canonicalUrl(item.url)) return "bad_link";
  if (!hasHttpsImage(item)) return "missing_image";
  if (item.price && item.price.currency !== settings.currency) return "bad_price";
  if (settings.focus_categories && !settings.focus_categories.includes(item.category)) return "outside_categories";
  return null;
}
