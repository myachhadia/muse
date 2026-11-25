import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";
import { createSupabaseDb } from "../src/supabase-db.ts";
import { addRecommendations, getStorefront, listFeedback } from "../src/tools.ts";

const require = createRequire(import.meta.url);
const account = require("../../rack/account-client.js") as {
  create: (config: Record<string, string>, deps: { fetch: typeof fetch; storage: Storage }) => RackApi;
  storageKey: string;
  recommendationPiece: (item: { id: string }) => { id: string };
};

interface Storage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  dump(): Record<string, string>;
}

interface RackApi {
  signIn(email: string, password: string): Promise<{ userId: string }>;
  dismissItem(input: { item_id: string; reason: string; reasons: string[]; note: string }): Promise<{ item_id: string }>;
  recordFeedback(input: { item_id: string; action: string; note: string }): Promise<{ item_id: string; action: string }>;
  recordPurchase(input: { item_id: string; note: string }): Promise<{ item_id: string; order_placed: false; payment_captured: false }>;
  listState(): Promise<{ items: { id: string; source: string; title: string }[]; events: { action: string; item_id: string; reason_chips: string[] }[] }>;
}

function memoryStorage(): Storage {
  const data: Record<string, string> = {};
  return {
    getItem(key) {
      return Object.prototype.hasOwnProperty.call(data, key) ? data[key] : null;
    },
    setItem(key, value) {
      data[key] = String(value);
    },
    removeItem(key) {
      delete data[key];
    },
    dump() {
      return data;
    },
  };
}

describe("two people, one rack", () => {
  it("shows A's recommendations only to A, then returns A's rack reactions", async () => {
    const server = await startFixture();
    try {
      const origin = `http://127.0.0.1:${server.port}`;
      const a = await signIn(origin, "a@example.com");
      const b = await signIn(origin, "b@example.com");
      const dbA = createSupabaseDb({
        supabaseUrl: origin,
        anonKey: "fixture-anon",
        accessToken: a.token,
      });
      const dbB = createSupabaseDb({
        supabaseUrl: origin,
        anonKey: "fixture-anon",
        accessToken: b.token,
      });

      const written = await addRecommendations(dbA, {
        items: [{
          url: "https://shop.example/cobalt-tee",
          title: "Cobalt mock neck",
          brand: "Vuori",
          price: { amount: "48.00", currency: "USD" },
          category: "Tops",
          why_picked: "The cobalt is the one she wears.",
          source: "nightly",
          image_url: "https://cdn.example/tee.jpg",
        }],
      });
      const itemId = written.items[0]?.id;
      assert.ok(itemId);
      const again = await addRecommendations(dbA, {
        items: [{
          url: "https://shop.example/cobalt-tee",
          title: "Cobalt mock neck",
          brand: "Vuori",
          category: "Tops",
          why_picked: "The cobalt is the one she wears.",
          source: "nightly",
          image_url: "https://cdn.example/tee.jpg",
        }],
      });
      assert.equal(again.rejected[0]?.code, "duplicate");
      assert.equal(account.recommendationPiece({ id: itemId }).id, itemId);

      const storeA = await getStorefront(dbA);
      const storeB = await getStorefront(dbB);
      assert.deepEqual(storeA.items.map((item) => item.id), [itemId]);
      assert.equal(storeA.items[0]?.source, "bot");
      assert.equal(storeB.empty, true);
      assert.deepEqual(storeB.items, []);

      const state = await a.api.listState();
      assert.deepEqual(state.items.map((item) => item.id), [itemId]);
      assert.equal(state.items[0]?.source, "bot");
      const dismissed = await a.api.dismissItem({
        item_id: itemId,
        reason: "Too expensive. Not this blue",
        reasons: ["Too expensive"],
        note: "Not this blue",
      });
      assert.equal(dismissed.item_id, itemId);
      const liked = await a.api.recordFeedback({ item_id: itemId, action: "like", note: "The neckline, not the price" });
      assert.equal(liked.item_id, itemId);
      const purchase = await a.api.recordPurchase({ item_id: itemId, note: "Approved on the retailer site" });
      assert.equal(purchase.item_id, itemId);
      assert.equal(purchase.order_placed, false);
      assert.equal(purchase.payment_captured, false);

      const after = await getStorefront(dbA);
      assert.equal(after.empty, true);
      const feedbackA = await listFeedback(dbA);
      const feedbackB = await listFeedback(dbB);
      assert.deepEqual(feedbackB.events, []);
      const dismiss = feedbackA.events.find((event) => event.action === "dismiss");
      assert.equal(dismiss?.item_id, itemId);
      assert.deepEqual(dismiss?.reasons, ["Too expensive"]);
      assert.equal(dismiss?.note, "Not this blue");
      assert.equal(feedbackA.events.some((event) => event.action === "like" && event.item_id === itemId), true);
      assert.equal(feedbackA.events.some((event) => event.action === "purchase" && event.item_id === itemId), true);
      assert.equal(feedbackA.events.every((event) => event.item_id === itemId), true);
      const bState = await b.api.listState();
      assert.deepEqual(bState.items, []);
      assert.deepEqual(bState.events, []);
    } finally {
      server.stop();
    }
  });
});

async function signIn(origin: string, email: string): Promise<{ api: RackApi; token: string }> {
  const storage = memoryStorage();
  const api = account.create({
    mode: "fixture",
    supabaseUrl: origin,
    anonKey: "fixture-anon",
    payments: "not_configured",
    affiliate_feed: "not_configured",
  }, { fetch, storage });
  await api.signIn(email, "not-stored-by-muse");
  const stored = JSON.parse(storage.dump()[account.storageKey] ?? "{}") as { accessToken?: string };
  assert.equal(typeof stored.accessToken, "string");
  return { api, token: stored.accessToken as string };
}

function startFixture(): Promise<{ port: number; stop: () => void }> {
  const child: ChildProcess = spawn("python3", ["-c", [
    "import serve",
    "server = serve.make_server('missing-local.json', '.', None, 0)",
    "print(server.server_address[1], flush=True)",
    "server.serve_forever()",
  ].join("\n")], {
    cwd: fileURLToPath(new URL("../../rack/", import.meta.url)),
    env: { ...process.env, SUPABASE_URL: "", SUPABASE_ANON_KEY: "" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  return new Promise((resolve, reject) => {
    let port = "";
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error("fixture did not start"));
    }, 8000);
    child.stdout?.setEncoding("utf8");
    child.stdout?.on("data", (chunk: string) => {
      port += chunk;
      const line = port.split("\n")[0]?.trim();
      if (line && /^\d+$/.test(line)) {
        clearTimeout(timer);
        resolve({
          port: Number(line),
          stop() {
            child.kill();
          },
        });
      }
    });
    child.once("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.once("exit", (code) => {
      if (!port) {
        clearTimeout(timer);
        reject(new Error(`fixture exited ${code ?? "unknown"}`));
      }
    });
  });
}
