import { AsyncLocalStorage } from "node:async_hooks";
import { boundFetch } from "./bound-fetch.ts";
import { dailyCapsEnabled } from "./quota.ts";

export const PLATFORM_BUSY_MESSAGE = "Muse is busy today. Try again tomorrow.";
export const SITE_WORKER_REQUEST_CEILING = 70_000;
export const SITE_KV_WRITE_CEILING = 700;

export class PlatformBusyError extends Error {
  constructor() {
    super(PLATFORM_BUSY_MESSAGE);
    this.name = "PlatformBusyError";
  }
}

export class PlatformAuthError extends Error {
  constructor() {
    super("Supabase session is no longer valid");
    this.name = "PlatformAuthError";
  }
}

interface PlatformTokenContext {
  token: string | undefined;
}

const tokenStore = new AsyncLocalStorage<PlatformTokenContext>();

export function runWithPlatformToken<T>(fn: () => T): T {
  return tokenStore.run({ token: undefined }, fn);
}

export function rememberPlatformToken(accessToken: string): void {
  const context = tokenStore.getStore();
  if (!context) throw new Error("platform token store is missing");
  context.token = accessToken;
}

interface QuotaBody {
  allowed?: boolean;
}

/**
 * Increment today's site-wide counters. A missing function fails open so Muse
 * still runs before the migration is applied. allowed: false is the ceiling.
 */
export async function consumePlatformQuota(
  env: Env,
  accessToken: string,
  input: { requests: number; kvWrites: number },
): Promise<boolean> {
  if (!dailyCapsEnabled(env.DAILY_CAPS_ENABLED)) return true;
  if (!accessToken || !env.SUPABASE_URL || !env.SUPABASE_ANON_KEY) return true;
  let response: Response;
  try {
    response = await boundFetch()(new URL("/rest/v1/rpc/consume_platform_quota", env.SUPABASE_URL), {
      method: "POST",
      headers: {
        apikey: env.SUPABASE_ANON_KEY,
        authorization: `Bearer ${accessToken}`,
        accept: "application/json",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        p_requests: input.requests,
        p_kv_writes: input.kvWrites,
      }),
      signal: AbortSignal.timeout(8_000),
    });
  } catch (error) {
    console.error(JSON.stringify({ message: "platform quota unreachable", error: error instanceof Error ? error.message : "error" }));
    return true;
  }
  if (response.status === 404) return true;
  if (response.status === 401) {
    console.error(JSON.stringify({ message: "platform quota unauthorized", status: response.status }));
    throw new PlatformAuthError();
  }
  if (!response.ok) {
    console.error(JSON.stringify({ message: "platform quota rejected", status: response.status }));
    return false;
  }
  const body = (await response.json()) as QuotaBody | null;
  return body?.allowed === true;
}

/** Count each KV put while a signed-in token is remembered. Reads stay on the real namespace. */
export function guardKvWrites(env: Env): Env {
  const kv = env.OAUTH_KV;
  if (!kv) return env;
  const guarded = new Proxy(kv, {
    get(target, prop, _receiver) {
      const value = Reflect.get(target, prop, target);
      if (typeof value !== "function") return value;
      if (prop === "put") {
        const put = value as KVNamespace["put"];
        return (async (key: string, stored: Parameters<KVNamespace["put"]>[1], options?: Parameters<KVNamespace["put"]>[2]) => {
          const token = tokenStore.getStore()?.token;
          if (token) {
            const allowed = await consumePlatformQuota(env, token, { requests: 0, kvWrites: 1 });
            if (!allowed) throw new PlatformBusyError();
          }
          return put.call(target, key, stored, options);
        }) as KVNamespace["put"];
      }
      return (value as (...args: unknown[]) => unknown).bind(target);
    },
  });
  return { ...env, OAUTH_KV: guarded };
}
