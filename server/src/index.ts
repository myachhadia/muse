import {
  AuthorizationError,
  insufficientScope,
  OAuthAuthorizationServer,
  OAuthError,
  OAuthResourceServer,
} from "@cloudflare/workers-oauth-provider";
import { handleAuthorize, handleCallback, handleLogin } from "./auth-pages.ts";
import { currentAgent, newestGrantId, runWithAgentRequest, storedAgent } from "./agent-identity.ts";
import { handleAgentsRequest } from "./agents-api.ts";
import { handleUsageRequest } from "./usage-api.ts";
import { agentTypeFromClient, itemIdFromValue, signalFromWrite } from "./agent-signals.ts";
import { createAgentSignalStore, recordAgentSignalQuietly } from "./agent-signal-store.ts";
import { mcpHandler, needsWrite, runWithEnv, writeToolCalls } from "./mcp.ts";
import { consumePlatformQuota, guardKvWrites, PLATFORM_BUSY_MESSAGE, PlatformAuthError, PlatformBusyError, rememberPlatformToken, runWithPlatformToken } from "./platform.ts";
import { dailyCapsEnabled } from "./quota.ts";
import { handleScanRequest } from "./scan-api.ts";
import { affiliateFeed, paymentProvider } from "./seams.ts";
import { assertSupabaseConfigured, refreshSupabaseSession, type AuthProps } from "./supabase-auth.ts";
import { createSupabaseDb } from "./supabase-db.ts";

const SCOPES = ["muse:read", "muse:write", "offline_access"];
let servers: { auth: OAuthAuthorizationServer<Env>; resource: OAuthResourceServer<Env, AuthProps> } | undefined;

function getServers(env: Env): { auth: OAuthAuthorizationServer<Env>; resource: OAuthResourceServer<Env, AuthProps> } {
  if (servers) return servers;
  const auth = new OAuthAuthorizationServer<Env>({
    issuer: env.ISSUER,
    resources: [env.MCP_SERVER_URL],
    scopesSupported: SCOPES,
    clientIdMetadataDocumentEnabled: true,
    clientRegistrationEndpoint: "/oauth/register",
    accessTokenTTL: 10 * 60,
    allowPrivateUseRedirectUris: true,
    tokenExchangeCallback: async (options) => {
      let props = options.props as AuthProps;
      if (options.grantType === "refresh_token") {
        try {
          assertSupabaseConfigured(options.env);
          props = await refreshSupabaseSession({
            supabaseUrl: options.env.SUPABASE_URL,
            anonKey: options.env.SUPABASE_ANON_KEY,
            jwtSecret: options.env.SUPABASE_JWT_SECRET,
            props,
          });
          await noteRefresh(options, props.supabaseAccessToken, "token_refreshed");
        } catch (error) {
          if (!(error instanceof OAuthError)) {
            await noteRefresh(options, props.supabaseAccessToken, "refresh_failed");
          }
          if (error instanceof OAuthError) throw error;
          console.error(JSON.stringify({ message: "supabase refresh failed", error: error instanceof Error ? error.message : "error" }));
          throw new OAuthError("invalid_grant", { description: "Supabase session is no longer valid" });
        }
      }
      if (props?.supabaseAccessToken) rememberPlatformToken(props.supabaseAccessToken);
      if (props !== options.props) return { newProps: props };
    },
  });
  const resource = new OAuthResourceServer<Env, AuthProps>({
    resourceMetadata: {
      resource: env.MCP_SERVER_URL,
      authorization_servers: [env.ISSUER],
    },
    requiredScopes: ["muse:read"],
    validateToken: (workerEnv) => (resourceUrl, token) => auth.validateToken(resourceUrl, token, workerEnv),
    handler: {
      async fetch(request, workerEnv, ctx) {
        if (!ctx.auth.scope.includes("muse:read")) return insufficientScope(ctx.auth, ["muse:read"]);
        const props = ctx.props;
        if (props?.supabaseAccessToken && dailyCapsEnabled(workerEnv.DAILY_CAPS_ENABLED)) {
          const allowed = await consumePlatformQuota(workerEnv, props.supabaseAccessToken, { requests: 1, kvWrites: 0 });
          if (!allowed) return busyResponse();
        }
        let writeCalls: { id: unknown; name: string; args: unknown }[] = [];
        if (request.method === "POST") {
          const body = await readLimitedJson(request);
          if (body === "too-big") return new Response("Payload too large", { status: 413 });
          writeCalls = writeToolCalls(body);
          if (needsWrite(body) && !ctx.auth.scope.includes("muse:write")) {
            return insufficientScope(ctx.auth, ["muse:read", "muse:write"]);
          }
        }
        const clientId = ctx.auth.clientId;
        let grantId: string | undefined;
        if (writeCalls.length > 0 && ctx.auth.userId && clientId) {
          try {
            grantId = (await newestGrantId(
              (userId, options) => auth.getOAuthApi(workerEnv).listUserGrants(userId, options),
              ctx.auth.userId,
              clientId,
            )) ?? undefined;
          } catch {
            console.error(JSON.stringify({ message: "agent grant lookup failed" }));
          }
        }
        const accessToken = props?.supabaseAccessToken;
        return runWithEnv(workerEnv, () =>
          runWithAgentRequest(
            {
              clientId,
              grantId,
              lookupClient: (id) => auth.getOAuthApi(workerEnv).lookupClient(id),
            },
            async () => {
              const response = await mcpHandler(request, workerEnv, ctx);
              if (writeCalls.length > 0 && accessToken && grantId && clientId) {
                try {
                  await noteWrites(workerEnv, accessToken, grantId, clientId, writeCalls, response.clone());
                } catch {
                  console.error(JSON.stringify({ message: "agent signal failed" }));
                }
              }
              return response;
            },
          ),
        );
      },
    },
  });
  servers = { auth, resource };
  return servers;
}

async function noteRefresh(
  options: { env: Env; clientId: string; grantId: string },
  accessToken: string | undefined,
  kind: "token_refreshed" | "refresh_failed",
): Promise<void> {
  if (!accessToken) return;
  try {
    const client = await getServers(options.env).auth.getOAuthApi(options.env).lookupClient(options.clientId);
    const stamp = storedAgent({ clientId: options.clientId, name: client?.clientName });
    if (!stamp) return;
    await recordAgentSignalQuietly(options.env, accessToken, {
      grantId: options.grantId,
      clientId: stamp.clientId,
      agentName: stamp.name,
      agentType: agentTypeFromClient(stamp.clientId, client?.clientName),
      kind,
      detail: {},
    });
  } catch {
    console.error(JSON.stringify({ message: "agent signal failed" }));
  }
}

async function noteWrites(
  env: Env,
  accessToken: string,
  grantId: string,
  clientId: string,
  calls: { id: unknown; name: string; args: unknown }[],
  response: Response,
): Promise<void> {
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    return;
  }
  const messages = Array.isArray(payload) ? payload : [payload];
  const lone = calls.length === 1 && messages.length === 1 ? messages[0] : undefined;
  const agent = await currentAgent();
  const stamp = agent ?? storedAgent({ clientId, name: null });
  if (!stamp) return;
  for (const call of calls) {
    const message = lone ?? messages.find((item) => {
      const id = rpcId(item);
      return id !== undefined && id === call.id;
    });
    const outcome = toolOutcome(message);
    if (!outcome) continue;
    await recordAgentSignalQuietly(env, accessToken, signalFromWrite({
      grantId,
      clientId: stamp.clientId,
      agentName: stamp.name,
      agentType: agentTypeFromClient(stamp.clientId, stamp.name),
      tool: call.name,
      input: call.args,
      ok: outcome.ok,
      itemId: outcome.itemId,
    }));
  }
}

function toolOutcome(message: unknown): { ok: boolean; itemId: string | null } | null {
  if (!message || typeof message !== "object") return null;
  const record = message as { error?: unknown; result?: { isError?: boolean; structuredContent?: unknown } };
  if ("error" in record && record.error) return { ok: false, itemId: null };
  if (!record.result) return null;
  if (record.result.isError) return { ok: false, itemId: null };
  return { ok: true, itemId: itemIdFromValue(record.result.structuredContent) };
}

function rpcId(message: unknown): string | number | undefined {
  if (!message || typeof message !== "object" || !("id" in message)) return undefined;
  const id = (message as { id?: unknown }).id;
  if (typeof id === "string" || typeof id === "number") return id;
  return undefined;
}

function busyResponse(): Response {
  return new Response(JSON.stringify({
    jsonrpc: "2.0",
    id: null,
    error: { code: -32000, message: PLATFORM_BUSY_MESSAGE },
  }), {
    status: 503,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

async function route(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;
  console.log(JSON.stringify({ message: "request", method: request.method, path }));
  const guarded = guardKvWrites(env);
  const { auth, resource } = getServers(env);
  if (path === "/scan" || path === "/scan-webhook") {
    return handleScanRequest(request, env);
  }
  if (path === "/usage") {
    return handleUsageRequest(request, env, {
      database: (accessToken) => createSupabaseDb({
        supabaseUrl: env.SUPABASE_URL,
        anonKey: env.SUPABASE_ANON_KEY,
        accessToken,
      }),
    });
  }
  if (path === "/agents" || path.startsWith("/agents/")) {
    const store = createAgentSignalStore({ supabaseUrl: env.SUPABASE_URL, anonKey: env.SUPABASE_ANON_KEY });
    return handleAgentsRequest(request, env, {
      listUserGrants: (userId, options) => auth.getOAuthApi(guarded).listUserGrants(userId, options),
      revokeGrant: (grantId, userId) => auth.getOAuthApi(guarded).revokeGrant(grantId, userId),
      lookupClient: (clientId) => auth.getOAuthApi(guarded).lookupClient(clientId),
      loadHealth: (accessToken) => store.load(accessToken),
      recordSignal: (accessToken, event) => store.record(accessToken, event),
      setLabel: (accessToken, row) => store.setLabel(accessToken, row),
    });
  }
  if (path === "/mcp" || path.startsWith("/.well-known/oauth-protected-resource")) {
    return resource.fetch(request, guarded, ctx);
  }
  if (path === "/" && request.method === "GET") {
    return Response.json(
      {
        name: "muse-mcp",
        mcp: "/mcp",
        payments: paymentProvider() === null ? "not_configured" : "configured",
        affiliate_feed: affiliateFeed() === null ? "not_configured" : "configured",
      },
      { headers: { "cache-control": "no-store" } },
    );
  }
  const oauth = auth.getOAuthApi(guarded);
  if (path === "/authorize") return handleAuthorize(request, guarded, oauth);
  if (path === "/login") return handleLogin(request, guarded);
  if (path === "/callback") return handleCallback(request, guarded, oauth);
  return auth.fetch(request, guarded, ctx);
}

async function readLimitedJson(request: Request): Promise<unknown | "too-big"> {
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > 262_144) return "too-big";
  const text = await request.clone().text();
  if (text.length > 262_144) return "too-big";
  if (!text) return undefined;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

export default {
  async fetch(request, env, ctx) {
    try {
      return await runWithPlatformToken(() => route(request, env, ctx));
    } catch (error) {
      if (error instanceof PlatformBusyError) {
        return new Response(PLATFORM_BUSY_MESSAGE, { status: 503, headers: { "cache-control": "no-store" } });
      }
      if (error instanceof PlatformAuthError) {
        if (new URL(request.url).pathname === "/oauth/token") {
          return Response.json({
            error: "invalid_grant",
            error_description: "Supabase session is no longer valid",
          }, { status: 400, headers: { "cache-control": "no-store" } });
        }
        return new Response("Supabase session is no longer valid", { status: 401, headers: { "cache-control": "no-store" } });
      }
      if (error instanceof AuthorizationError) {
        if (error.redirectTo) return Response.redirect(error.redirectTo, 302);
        return new Response(error.description, { status: 400, headers: { "cache-control": "no-store" } });
      }
      console.error(JSON.stringify({ message: "request failed", error: error instanceof Error ? error.message : "error" }));
      return new Response("Something went wrong", { status: 500, headers: { "cache-control": "no-store" } });
    }
  },
  async scheduled(controller, env, ctx) {
    ctx.waitUntil(
      (async () => {
        try {
          const result = await getServers(env).auth.purgeExpiredData(env);
          console.log(JSON.stringify({
            message: "purged oauth storage",
            cron: controller.cron,
            grantsChecked: result.grantsChecked,
            grantsPurged: result.grantsPurged,
            tokensChecked: result.tokensChecked,
            tokensPurged: result.tokensPurged,
            done: result.done,
          }));
        } catch (error) {
          console.error(JSON.stringify({ message: "oauth purge failed", error: error instanceof Error ? error.message : "error" }));
        }
      })(),
    );
  },
} satisfies ExportedHandler<Env>;
