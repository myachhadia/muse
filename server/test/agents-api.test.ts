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
    const body = await response.json() as { agents: { grant_id: string; client_id: string; name: string; agent_type: string; label: string | null; created_at: string; scopes: string[]; status: string; write_count: number; signals: unknown[] }[] };
    assert.deepEqual(body.agents, [{
      grant_id: "grant-grok",
      client_id: GROK,
      name: "Grok Bot",
      agent_type: "Grok",
      label: null,
      created_at: "2023-11-14T22:13:20.000Z",
      scopes: ["muse:read", "muse:write"],
      status: "needs_setup",
      last_write_at: null,
      last_write_ok: false,
      last_seen_at: null,
      write_count: 0,
      signals: [],
    }]);
    const text = JSON.stringify(body);
    assert.equal(text.includes("token"), false);
    assert.equal(text.includes("refresh"), false);
    assert.equal(text.includes(USER_B), false);
    assert.equal(text.includes("grant-claude"), false);
  });

  it("refuses to revoke another user's grant and records disconnect for its own", async () => {
    const revoked: string[] = [];
    const signals: { grantId: string; clientId: string; agentName: string; kind: string }[] = [];
    const response = await handleAgentsRequest(new Request("https://muse-mcp.example/agents/grant-claude", {
      method: "DELETE",
      headers: { authorization: "Bearer token-a", origin: ORIGIN },
    }), env(), {
      verify,
      listUserGrants: async (userId) => ({ items: grants().filter((grant) => grant.userId === userId) }),
      revokeGrant: async (grantId, userId) => {
        revoked.push(`${userId}:${grantId}`);
      },
      recordSignal: async (_token, event) => {
        signals.push({ grantId: event.grantId, clientId: event.clientId, agentName: event.agentName, kind: event.kind });
      },
      lookupClient: async (clientId) => (clientId === GROK ? { clientName: "Grok Bot" } : null),
    });
    assert.equal(response.status === 404 || response.status === 403, true);
    assert.deepEqual(revoked, []);
    assert.deepEqual(signals, []);
    const own = await handleAgentsRequest(new Request("https://muse-mcp.example/agents/grant-grok", {
      method: "DELETE",
      headers: { authorization: "Bearer token-a" },
    }), env(), {
      verify,
      listUserGrants: async (userId) => ({ items: grants().filter((grant) => grant.userId === userId) }),
      revokeGrant: async (grantId, userId) => {
        revoked.push(`${userId}:${grantId}`);
      },
      recordSignal: async (_token, event) => {
        signals.push({ grantId: event.grantId, clientId: event.clientId, agentName: event.agentName, kind: event.kind });
      },
      lookupClient: async (clientId) => (clientId === GROK ? { clientName: "Grok Bot" } : null),
    });
    assert.equal(own.status, 200);
    assert.deepEqual(revoked, [`${USER_A}:grant-grok`]);
    assert.deepEqual(signals, [{
      grantId: "grant-grok",
      clientId: GROK,
      agentName: "Grok Bot",
      kind: "disconnected",
    }]);
    assert.equal(JSON.stringify(signals).includes("evil"), false);
  });

  it("frees the slot of a stored agent whose grant is already gone", async () => {
    const signals: { grantId: string; kind: string }[] = [];
    const stored = {
      grant_id: "grant-gone",
      client_id: CLAUDE,
      agent_name: "Claude",
      agent_type: "Claude",
      label: null,
      disconnected_at: null,
      refresh_failed_at: null,
      last_seen_at: "2026-11-20T00:00:00.000Z",
      last_write_at: null,
      last_write_ok: false,
      write_count: 0,
      image_write_count: 0,
      signals: [],
    };
    const deps = {
      verify,
      listUserGrants: async (userId: string) => ({ items: grants().filter((grant) => grant.userId === userId) }),
      revokeGrant: async () => {
        throw new Error("no such grant");
      },
      recordSignal: async (_token: string, event: { grantId: string; kind: string }) => {
        signals.push({ grantId: event.grantId, kind: event.kind });
      },
      lookupClient: async () => ({ clientName: "Claude" }),
      loadHealth: async () => [{ ...stored }],
    };
    const removed = await handleAgentsRequest(new Request("https://muse-mcp.example/agents/grant-gone", {
      method: "DELETE",
      headers: { authorization: "Bearer token-a", origin: ORIGIN },
    }), env(), deps);
    assert.equal(removed.status, 200);
    assert.deepEqual(signals, [{ grantId: "grant-gone", kind: "disconnected" }]);

    const missing = await handleAgentsRequest(new Request("https://muse-mcp.example/agents/grant-nobody", {
      method: "DELETE",
      headers: { authorization: "Bearer token-a", origin: ORIGIN },
    }), env(), deps);
    assert.equal(missing.status, 404);
    assert.equal(signals.length, 1);
  });

  it("marks a long-gone stored agent disconnected when the list loads, but not a fresh one", async () => {
    const signals: string[] = [];
    const base = {
      client_id: CLAUDE,
      agent_name: "Claude",
      agent_type: "Claude",
      label: null,
      disconnected_at: null,
      refresh_failed_at: null,
      last_write_at: null,
      last_write_ok: false,
      write_count: 0,
      image_write_count: 0,
      signals: [],
    };
    const response = await handleAgentsRequest(new Request("https://muse-mcp.example/agents", {
      headers: { authorization: "Bearer token-a", origin: ORIGIN },
    }), env(), {
      verify,
      listUserGrants: async (userId) => ({ items: grants().filter((grant) => grant.userId === userId) }),
      revokeGrant: async () => undefined,
      recordSignal: async (_token, event) => {
        signals.push(`${event.grantId}:${event.kind}`);
      },
      lookupClient: async () => ({ clientName: "Claude" }),
      loadHealth: async () => [
        { ...base, grant_id: "grant-stale", last_seen_at: "2026-11-20T00:00:00.000Z" },
        { ...base, grant_id: "grant-fresh", last_seen_at: new Date().toISOString() },
        { ...base, grant_id: "grant-done", last_seen_at: "2026-11-20T00:00:00.000Z", disconnected_at: "2026-11-21T00:00:00.000Z" },
      ],
    });
    assert.equal(response.status, 200);
    assert.deepEqual(signals, ["grant-stale:disconnected"]);
    const body = await response.json() as { agents: { grant_id: string; status: string }[] };
    assert.equal(body.agents.find((agent) => agent.grant_id === "grant-stale")?.status, "disconnected");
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
    assert.match(options.headers.get("access-control-allow-methods") ?? "", /PATCH/);
  });

  it("returns health from the store and ignores a missing table", async () => {
    const response = await handleAgentsRequest(new Request("https://muse-mcp.example/agents", {
      headers: { authorization: "Bearer token-a", origin: ORIGIN },
    }), env(), {
      verify,
      listUserGrants: async (userId) => ({ items: grants().filter((grant) => grant.userId === userId) }),
      revokeGrant: async () => undefined,
      lookupClient: async () => ({ clientName: "Grok Bot" }),
      loadHealth: async () => [{
        grant_id: "grant-grok",
        client_id: GROK,
        agent_name: "Grok Bot",
        agent_type: "Grok",
        label: "Work Grok",
        disconnected_at: null,
        refresh_failed_at: null,
        last_seen_at: "2026-11-25T12:00:00.000Z",
        last_write_at: "2026-11-25T12:04:00.000Z",
        last_write_ok: true,
        write_count: 2,
        image_write_count: 1,
        signals: [{
          kind: "write_ok",
          created_at: "2026-11-25T12:04:00.000Z",
          detail: { tool: "add_recommendations", has_image: true, item_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" },
        }],
      }, {
        grant_id: "grant-old",
        client_id: "https://chatgpt.example/client",
        agent_name: "ChatGPT",
        agent_type: "ChatGPT",
        label: null,
        disconnected_at: "2026-11-24T00:00:00.000Z",
        refresh_failed_at: null,
        last_seen_at: "2026-11-24T00:00:00.000Z",
        last_write_at: null,
        last_write_ok: false,
        write_count: 0,
        image_write_count: 0,
        signals: [],
      }],
    });
    assert.equal(response.status, 200);
    const body = await response.json() as { agents: { grant_id: string; status: string; label: string | null; write_count: number }[] };
    assert.deepEqual(body.agents.map((agent) => ({
      grant_id: agent.grant_id,
      status: agent.status,
      label: agent.label,
      write_count: agent.write_count,
    })), [
      { grant_id: "grant-grok", status: "healthy", label: "Work Grok", write_count: 2 },
      { grant_id: "grant-old", status: "disconnected", label: null, write_count: 0 },
    ]);
    assert.equal(JSON.stringify(body).includes("token"), false);
  });

  it("sets a label for the caller's grant and rejects another user's grant", async () => {
    const saved: { grantId: string; label: string | null; clientId: string }[] = [];
    const denied = await handleAgentsRequest(new Request("https://muse-mcp.example/agents/grant-claude", {
      method: "PATCH",
      headers: { authorization: "Bearer token-a", origin: ORIGIN, "content-type": "application/json" },
      body: JSON.stringify({ label: "Nope" }),
    }), env(), {
      verify,
      listUserGrants: async (userId) => ({ items: grants().filter((grant) => grant.userId === userId) }),
      revokeGrant: async () => undefined,
      setLabel: async (_token, row) => {
        saved.push({ grantId: row.grantId, label: row.label, clientId: row.clientId });
      },
    });
    assert.equal(denied.status, 404);
    assert.deepEqual(saved, []);
    const updated = await handleAgentsRequest(new Request("https://muse-mcp.example/agents/grant-grok", {
      method: "PATCH",
      headers: { authorization: "Bearer token-a", "content-type": "application/json" },
      body: JSON.stringify({ label: "  Work   Grok " }),
    }), env(), {
      verify,
      listUserGrants: async (userId) => ({ items: grants().filter((grant) => grant.userId === userId) }),
      revokeGrant: async () => undefined,
      lookupClient: async () => ({ clientName: "Grok Bot" }),
      setLabel: async (_token, row) => {
        saved.push({ grantId: row.grantId, label: row.label, clientId: row.clientId });
      },
      loadHealth: async () => [],
    });
    assert.equal(updated.status, 200);
    const body = await updated.json() as { agent: { label: string; agent_type: string; name: string; client_id: string } };
    assert.equal(body.agent.label, "Work Grok");
    assert.equal(body.agent.agent_type, "Grok");
    assert.equal(body.agent.name, "Grok Bot");
    assert.equal(body.agent.client_id, GROK);
    assert.deepEqual(saved, [{ grantId: "grant-grok", label: "Work Grok", clientId: GROK }]);
    const tooLong = await handleAgentsRequest(new Request("https://muse-mcp.example/agents/grant-grok", {
      method: "PATCH",
      headers: { authorization: "Bearer token-a", "content-type": "application/json" },
      body: JSON.stringify({ label: "x".repeat(41) }),
    }), env(), {
      verify,
      listUserGrants: async (userId) => ({ items: grants().filter((grant) => grant.userId === userId) }),
      revokeGrant: async () => undefined,
      setLabel: async () => {
        throw new Error("should not save");
      },
    });
    assert.equal(tooLong.status, 400);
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
