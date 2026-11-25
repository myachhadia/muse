import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { newestGrantId } from "../src/agent-identity.ts";
import { agentTypeFromClient, applyConnection, blankConnection, deriveStatus, normalizeLabel, signalFromWrite } from "../src/agent-signals.ts";
import { createAgentSignalStore } from "../src/agent-signal-store.ts";

const GRANT = "grantChatGPT01";
const CLIENT = "https://chatgpt.example/oauth/client";
const USER = "11111111-1111-4111-8111-111111111111";

describe("agent status", () => {
  it("is healthy only after an accepted write that had an image", () => {
    assert.equal(deriveStatus({ grantActive: true, refreshFailed: false, disconnected: false, imageWriteCount: 1 }), "healthy");
    assert.equal(deriveStatus({ grantActive: true, refreshFailed: false, disconnected: false, imageWriteCount: 0 }), "needs_setup");
    assert.equal(deriveStatus({ grantActive: true, refreshFailed: true, disconnected: false, imageWriteCount: 3 }), "disconnected");
    assert.equal(deriveStatus({ grantActive: false, refreshFailed: false, disconnected: false, imageWriteCount: 3 }), "disconnected");
    assert.equal(deriveStatus({ grantActive: true, refreshFailed: false, disconnected: true, imageWriteCount: 3 }), "disconnected");
  });

  it("records the grant identity and treats a missing image as an accepted write", () => {
    const bare = signalFromWrite({
      grantId: GRANT,
      clientId: CLIENT,
      agentName: "ChatGPT",
      agentType: "ChatGPT",
      tool: "add_recommendations",
      input: {
        agent_name: "Evil",
        agent_client_id: "https://evil.example/client",
        has_image: true,
        items: [{ image_url: null, title: "Tee" }],
      },
      ok: true,
    });
    assert.equal(bare.kind, "write_ok");
    assert.equal(bare.clientId, CLIENT);
    assert.equal(bare.agentName, "ChatGPT");
    assert.equal(bare.detail.has_image, false);
    assert.equal(bare.detail.tool, "add_recommendations");
    assert.equal(JSON.stringify(bare).includes("evil"), false);
    assert.equal(JSON.stringify(bare).includes("Evil"), false);

    const photo = signalFromWrite({
      grantId: GRANT,
      clientId: CLIENT,
      agentName: "ChatGPT",
      agentType: "ChatGPT",
      tool: "add_recommendations",
      input: { items: [{ image_url: "https://cdn.example/tee.jpg" }] },
      ok: true,
      itemId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    });
    assert.equal(photo.detail.has_image, true);
    assert.equal(photo.detail.item_id, "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");
    assert.equal(deriveStatus({ grantActive: true, refreshFailed: false, disconnected: false, imageWriteCount: 1 }), "healthy");

    const rejected = signalFromWrite({
      grantId: GRANT,
      clientId: CLIENT,
      agentName: "ChatGPT",
      agentType: "ChatGPT",
      tool: "add_recommendations",
      input: { items: [{ image_url: "https://cdn.example/tee.jpg" }] },
      ok: false,
    });
    assert.equal(rejected.kind, "write_rejected");
    assert.equal(rejected.detail.has_image, false);
    const afterReject = applyConnection(blankConnection(), { kind: "write_rejected", at: "2026-01-01T00:00:00.000Z", hasImage: true });
    assert.equal(afterReject.imageWriteCount, 0);
    assert.equal(afterReject.writeCount, 0);
    assert.equal(deriveStatus({
      grantActive: true,
      refreshFailed: Boolean(afterReject.refreshFailedAt),
      disconnected: Boolean(afterReject.disconnectedAt),
      imageWriteCount: afterReject.imageWriteCount,
    }), "needs_setup");

    const angles = signalFromWrite({
      grantId: GRANT,
      clientId: CLIENT,
      agentName: "ChatGPT",
      agentType: "ChatGPT",
      tool: "add_recommendations",
      input: { items: [{ image_url: null, image_urls: ["side.jpg"] }] },
      ok: true,
    });
    assert.equal(angles.detail.has_image, true);
    const healthy = applyConnection(blankConnection(), { kind: "write_ok", at: "2026-01-01T00:00:00.000Z", hasImage: true });
    assert.equal(deriveStatus({
      grantActive: true,
      refreshFailed: false,
      disconnected: false,
      imageWriteCount: healthy.imageWriteCount,
    }), "healthy");
    const plain = applyConnection(blankConnection(), { kind: "write_ok", at: "2026-01-01T00:00:00.000Z", hasImage: false });
    assert.equal(plain.imageWriteCount, 0);
    assert.equal(deriveStatus({
      grantActive: true,
      refreshFailed: false,
      disconnected: false,
      imageWriteCount: plain.imageWriteCount,
    }), "needs_setup");
  });

  it("normalizes a title and names the app from the OAuth client", () => {
    assert.deepEqual(normalizeLabel("  Work   ChatGPT "), { ok: true, label: "Work ChatGPT" });
    assert.deepEqual(normalizeLabel(""), { ok: true, label: null });
    assert.deepEqual(normalizeLabel(null), { ok: true, label: null });
    assert.deepEqual(normalizeLabel("x".repeat(41)), { ok: false });
    assert.deepEqual(normalizeLabel("Work\nChatGPT"), { ok: false });
    assert.deepEqual(normalizeLabel("<b>Work</b>"), { ok: false });
    assert.equal(agentTypeFromClient("https://chatgpt.com/oauth", "Custom GPT"), "ChatGPT");
    assert.equal(agentTypeFromClient("https://claude.ai/oauth", null), "Claude");
    assert.equal(agentTypeFromClient("https://generativelanguage.googleapis.com", "Gemini CLI"), "Gemini");
    assert.equal(agentTypeFromClient("https://github.com/copilot", "GitHub Copilot"), "Copilot");
    assert.equal(agentTypeFromClient("https://grok.example/oauth/client", "Grok Bot"), "Grok");
    assert.equal(agentTypeFromClient("https://named.example/client", "Named"), "Named");
    assert.equal(agentTypeFromClient("not-a-url", null), "Agent");
    assert.equal(agentTypeFromClient("https://x.ai/oauth", null), "Grok");
  });

  it("uses the newest grant for the client, not a name from the tool", async () => {
    const grantId = await newestGrantId(async () => ({
      items: [
        { id: "old", clientId: CLIENT, createdAt: 10 },
        { id: "new", clientId: CLIENT, createdAt: 20 },
        { id: "other", clientId: "https://claude.example/oauth", createdAt: 30 },
      ],
    }), USER, CLIENT);
    assert.equal(grantId, "new");
  });
});

describe("agent signal store", () => {
  it("posts the grant identity with the user token and drops secret detail keys", async () => {
    const calls: { url: string; authorization: string; body: string }[] = [];
    const fetchImpl: typeof fetch = async (input, init) => {
      const headers = new Headers(init?.headers);
      calls.push({
        url: String(input),
        authorization: headers.get("authorization") ?? "",
        body: typeof init?.body === "string" ? init.body : "",
      });
      if (String(input).includes("agent_signals")) {
        return new Response(JSON.stringify([{
          grant_id: GRANT,
          kind: "write_ok",
          created_at: "2026-11-25T12:00:00.000Z",
          detail: { tool: "add_recommendations", has_image: true, token: "secret-token", refresh_token: "nope" },
        }]), { status: 200, headers: { "content-type": "application/json" } });
      }
      if (String(input).includes("agent_connections")) {
        return new Response(JSON.stringify([{
          grant_id: GRANT,
          client_id: CLIENT,
          agent_name: "ChatGPT",
          agent_type: "ChatGPT",
          label: "Work ChatGPT",
          disconnected_at: null,
          refresh_failed_at: null,
          last_seen_at: "2026-11-25T12:00:00.000Z",
          last_write_at: "2026-11-25T12:00:00.000Z",
          last_write_ok: true,
          write_count: 1,
          image_write_count: 1,
        }]), { status: 200, headers: { "content-type": "application/json" } });
      }
      return new Response(null, { status: 204 });
    };
    const store = createAgentSignalStore({
      supabaseUrl: "https://project.supabase.co",
      anonKey: "anon-public-key",
      fetchImpl,
    });
    const event = signalFromWrite({
      grantId: GRANT,
      clientId: CLIENT,
      agentName: "ChatGPT",
      agentType: "ChatGPT",
      tool: "add_recommendations",
      input: { agent_name: "Evil", agent_client_id: "https://evil.example/client", items: [{ image_urls: ["https://cdn.example/a.jpg"] }] },
      ok: true,
    });
    await store.record("user-access-token", event);
    const posted = calls[0];
    assert.ok(posted);
    assert.match(posted.url, /\/rpc\/record_agent_signal$/);
    assert.equal(posted.authorization, "Bearer user-access-token");
    assert.equal(posted.body.includes("sb_secret"), false);
    assert.equal(posted.body.includes("service_role"), false);
    assert.equal(posted.body.includes("evil"), false);
    const payload = JSON.parse(posted.body) as { p_client_id: string; p_agent_name: string; p_kind: string; p_detail: { has_image: boolean } };
    assert.equal(payload.p_client_id, CLIENT);
    assert.equal(payload.p_agent_name, "ChatGPT");
    assert.equal(payload.p_kind, "write_ok");
    assert.equal(payload.p_detail.has_image, true);

    const loaded = await store.load("user-access-token");
    assert.equal(loaded.length, 1);
    assert.equal(loaded[0]?.signals[0]?.detail.has_image, true);
    assert.equal(JSON.stringify(loaded).includes("secret-token"), false);
    assert.equal(JSON.stringify(loaded).includes("refresh_token"), false);
  });
});
