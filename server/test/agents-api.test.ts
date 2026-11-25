import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { currentAgent, runWithAgentRequest } from "../src/agent-identity.ts";
import { handleAgentsRequest, type AgentGrant } from "../src/agents-api.ts";
import { AuthTokenError } from "../src/supabase-auth.ts";
import type { ScanEnv } from "../src/scan-api.ts";
import worker from "../src/index.ts";

const USER_A = "11111111-1111-4111-8111-111111111111";
const USER_B = "22222222-2222-4222-8222-222222222222";
const ORIGIN = "https://muse-app.mya-chhadia.workers.dev";
const GROK = "https://grok.example/oauth/client";
const CLAUDE = "https://claude.example/oauth/client";

function env(): ScanEnv {
  return {
    SUPABASE_URL: "https://project.supabase.co",
    SUPABASE_ANON_KEY: "anon-public-key",
    SCAN_ALLOWED_ORIGINS: ORIGIN,
  };
}

function grants(): AgentGrant[] {
  return [
    {
      id: "grant-grok",
      clientId: GROK,
      userId: USER_A,
      scope: ["muse:read", "muse:write"],
      createdAt: 1_700_000_000,
    },
    {
      id: "grant-claude",
      clientId: CLAUDE,
      userId: USER_B,
      scope: ["muse:read"],
      createdAt: 1_700_000_100,
    },
  ];
}

function verify(token: string): Promise<{ userId: string; expiresAt: number }> {
  if (token === "token-a") return Promise.resolve({ userId: USER_A, expiresAt: 9_999_999_999 });
  if (token === "token-b") return Promise.resolve({ userId: USER_B, expiresAt: 9_999_999_999 });
  return Promise.reject(new AuthTokenError("rejected"));
}

describe("connected agents", () => {
  it("lists only the caller's grants and does not return tokens", async () => {
    const seen: string[] = [];
    const response = await handleAgentsRequest(new Request("https://muse-mcp.example/agents", {
      headers: { authorization: "Bearer token-a", origin: ORIGIN },
    }), env(), {
      verify,
      listUserGrants: async (userId) => {
        seen.push(userId);
        return { items: grants().filter((grant) => grant.userId === userId) };
      },
      revokeGrant: async () => {
        throw new Error("revoke should not run");
      },
      lookupClient: async (clientId) => (clientId === GROK ? { clientName: "Grok Bot" } : null),
    });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("access-control-allow-origin"), ORIGIN);
    assert.deepEqual(seen, [USER_A]);
    const body = await response.json() as { agents: { grant_id: string; client_id: string; name: string; created_at: string; scopes: string[] }[] };
    assert.deepEqual(body.agents, [{
      grant_id: "grant-grok",
      client_id: GROK,
      name: "Grok Bot",
      created_at: "2023-11-14T22:13:20.000Z",
      scopes: ["muse:read", "muse:write"],
    }]);
    const text = JSON.stringify(body);
    assert.equal(text.includes("token"), false);
    assert.equal(text.includes("refresh"), false);
    assert.equal(text.includes(USER_B), false);
    assert.equal(text.includes("grant-claude"), false);
  });

  it("refuses to revoke another user's grant", async () => {
    const revoked: string[] = [];
    const response = await handleAgentsRequest(new Request("https://muse-mcp.example/agents/grant-claude", {
      method: "DELETE",
      headers: { authorization: "Bearer token-a", origin: ORIGIN },
    }), env(), {
      verify,
      listUserGrants: async (userId) => ({ items: grants().filter((grant) => grant.userId === userId) }),
      revokeGrant: async (grantId, userId) => {
        revoked.push(`${userId}:${grantId}`);
      },
      lookupClient: async () => null,
    });
    assert.equal(response.status === 404 || response.status === 403, true);
    assert.deepEqual(revoked, []);
    const own = await handleAgentsRequest(new Request("https://muse-mcp.example/agents/grant-grok", {
      method: "DELETE",
      headers: { authorization: "Bearer token-a" },
    }), env(), {
      verify,
      listUserGrants: async (userId) => ({ items: grants().filter((grant) => grant.userId === userId) }),
      revokeGrant: async (grantId, userId) => {
        revoked.push(`${userId}:${grantId}`);
      },
      lookupClient: async () => null,
    });
    assert.equal(own.status, 200);
    assert.deepEqual(revoked, [`${USER_A}:grant-grok`]);
  });

  it("uses the same origin rule as the storefront", async () => {
    const blocked = await handleAgentsRequest(new Request("https://muse-mcp.example/agents", {
      headers: { authorization: "Bearer token-a", origin: "https://evil.example" },
    }), env(), {
      verify,
      listUserGrants: async () => ({ items: [] }),
      revokeGrant: async () => undefined,
    });
    assert.equal(blocked.status, 403);
    const options = await handleAgentsRequest(new Request("https://muse-mcp.example/agents", {
      method: "OPTIONS",
      headers: { origin: ORIGIN },
    }), env(), {
      verify,
      listUserGrants: async () => ({ items: [] }),
      revokeGrant: async () => undefined,
    });
    assert.equal(options.status, 204);
    assert.equal(options.headers.get("access-control-allow-origin"), ORIGIN);
    assert.match(options.headers.get("access-control-allow-methods") ?? "", /DELETE/);
  });

  it("caches the client name for the request and falls back to the host", async () => {
    let calls = 0;
    const named = await runWithAgentRequest({
      clientId: GROK,
      lookupClient: async () => {
        calls += 1;
        return { clientName: "Grok Bot" };
      },
    }, async () => {
      const first = await currentAgent();
      const second = await currentAgent();
      return [first, second];
    });
    assert.equal(calls, 1);
    assert.equal(named[0]?.clientId, GROK);
    assert.equal(named[0]?.name, "Grok Bot");
    assert.equal(named[1]?.name, "Grok Bot");

    const host = await runWithAgentRequest({
      clientId: CLAUDE,
      lookupClient: async () => {
        throw new Error("metadata unavailable");
      },
    }, () => currentAgent());
    assert.equal(host?.name, "claude.example");
    assert.equal(host?.clientId, CLAUDE);
  });
});

describe("agents route", () => {
  it("answers GET /agents on the worker without a session", async () => {
    const response = await worker.fetch(new Request("https://muse-mcp.example/agents"), {
      ISSUER: "https://muse-mcp.example",
      MCP_SERVER_URL: "https://muse-mcp.example/mcp",
      SUPABASE_URL: "https://project.supabase.co",
      SUPABASE_ANON_KEY: "anon-public-key",
    } as Env, { waitUntil() {}, passThroughOnException() {} } as ExecutionContext);
    assert.equal(response.status, 401);
  });
});
