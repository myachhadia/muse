import { createRemoteJWKSet, customFetch, decodeJwt, decodeProtectedHeader, jwtVerify, type JWTPayload } from "jose";
import { boundFetch } from "./bound-fetch.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const jwksCache = new Map<string, ReturnType<typeof createRemoteJWKSet>>();

export interface AuthProps {
  userId: string;
  supabaseAccessToken: string;
  supabaseRefreshToken: string;
  supabaseAccessTokenExpiresAt: number;
}

export interface VerifiedSupabaseToken {
  userId: string;
  expiresAt: number;
}

export class AuthConfigError extends Error {}
export class AuthTokenError extends Error {}

export function assertSupabaseConfigured(env: { SUPABASE_URL?: string; SUPABASE_ANON_KEY?: string }): void {
  if (!env.SUPABASE_URL || !isAllowedSupabaseUrl(env.SUPABASE_URL)) {
    throw new AuthConfigError("unconfigured");
  }
  if (!env.SUPABASE_ANON_KEY || env.SUPABASE_ANON_KEY === "your-anon-key" || env.SUPABASE_ANON_KEY === "replace-with-anon-key") {
    throw new AuthConfigError("unconfigured");
  }
}

export function isAllowedSupabaseUrl(value: string): boolean {
  try {
    const url = new URL(value);
    if (url.username || url.password) return false;
    if (url.protocol === "https:") return true;
    if (url.protocol !== "http:") return false;
    return url.hostname === "127.0.0.1" || url.hostname === "localhost" || url.hostname === "[::1]";
  } catch {
    return false;
  }
}

export function cleanFirstName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const text = value.replace(/\s+/g, " ").trim();
  if (!text || text.length > 40) return null;
  if (/[<>]/.test(text) || /[\u0000-\u001F\u007F]/.test(text)) return null;
  return text;
}

/** Read first_name from an access token this server already accepted. */
export function firstNameFromAccessToken(token: string): string | null {
  try {
    const payload = decodeJwt(token);
    const meta = payload.user_metadata;
    if (!meta || typeof meta !== "object") return null;
    return cleanFirstName((meta as { first_name?: unknown }).first_name);
  } catch {
    return null;
  }
}

export function supabaseIssuer(supabaseUrl: string): string {
  return `${supabaseUrl.replace(/\/$/, "")}/auth/v1`;
}

export async function verifySupabaseAccessToken(
  token: string,
  options: { supabaseUrl: string; jwtSecret?: string },
): Promise<VerifiedSupabaseToken> {
  const header = decodeProtectedHeader(token);
  const issuer = supabaseIssuer(options.supabaseUrl);
  const audience = "authenticated";
  let payload: JWTPayload;
  if (header.alg === "HS256") {
    if (!options.jwtSecret) throw new AuthTokenError("hs256_unconfigured");
    payload = (
      await jwtVerify(token, new TextEncoder().encode(options.jwtSecret), {
        algorithms: ["HS256"],
        issuer,
        audience,
        clockTolerance: 5,
      })
    ).payload;
  } else if (header.alg === "RS256" || header.alg === "ES256") {
    const jwks = jwksFor(options.supabaseUrl);
    payload = (
      await jwtVerify(token, jwks, {
        algorithms: [header.alg],
        issuer,
        audience,
        clockTolerance: 5,
      })
    ).payload;
  } else {
    throw new AuthTokenError("unsupported_alg");
  }
  if (payload.role !== "authenticated") throw new AuthTokenError("rejected_role");
  if (typeof payload.sub !== "string" || !UUID.test(payload.sub)) throw new AuthTokenError("rejected_subject");
  if (typeof payload.exp !== "number") throw new AuthTokenError("rejected_expiry");
  return { userId: payload.sub, expiresAt: payload.exp };
}

export async function refreshSupabaseSession(options: {
  supabaseUrl: string;
  anonKey: string;
  jwtSecret?: string;
  props: AuthProps;
  fetchImpl?: typeof fetch;
  now?: number;
}): Promise<AuthProps> {
  const now = options.now ?? Math.floor(Date.now() / 1000);
  if (options.props.supabaseAccessTokenExpiresAt > now + 15 * 60) return options.props;
  const fetchImpl = boundFetch(options.fetchImpl);
  const response = await fetchImpl(new URL("/auth/v1/token?grant_type=refresh_token", options.supabaseUrl), {
    method: "POST",
    headers: {
      "content-type": "application/json",
      apikey: options.anonKey,
    },
    body: JSON.stringify({
      refresh_token: options.props.supabaseRefreshToken,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new AuthTokenError("refresh_failed");
  const payload = (await response.json()) as { access_token?: string; refresh_token?: string };
  if (!payload.access_token || !payload.refresh_token) throw new AuthTokenError("refresh_failed");
  const verified = await verifySupabaseAccessToken(payload.access_token, {
    supabaseUrl: options.supabaseUrl,
    jwtSecret: options.jwtSecret,
  });
  if (verified.userId !== options.props.userId) throw new AuthTokenError("refresh_subject_changed");
  return {
    userId: options.props.userId,
    supabaseAccessToken: payload.access_token,
    supabaseRefreshToken: payload.refresh_token,
    supabaseAccessTokenExpiresAt: verified.expiresAt,
  };
}

function jwksFor(supabaseUrl: string): ReturnType<typeof createRemoteJWKSet> {
  const url = new URL("/auth/v1/.well-known/jwks.json", supabaseUrl.endsWith("/") ? supabaseUrl : `${supabaseUrl}/`);
  const key = url.toString();
  const cached = jwksCache.get(key);
  if (cached) return cached;
  const jwks = createRemoteJWKSet(url, { [customFetch]: boundFetch() });
  jwksCache.set(key, jwks);
  return jwks;
}
