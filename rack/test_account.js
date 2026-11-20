const assert = require("node:assert/strict");
const test = require("node:test");
const account = require("./account-client.js");

const PASSWORD = "not-stored-by-muse";

function memoryStorage() {
  const data = {};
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

function memoryApi() {
  const tables = { items: [], saves: [], dismissals: [], purchase_records: [], closet_items: [], feedback_events: [] };
  const calls = [];
  let user = null;

  function rowsFor(table, url) {
    const params = url.searchParams;
    return tables[table].filter((row) => {
      for (const [key, value] of params.entries()) {
        if (key === "select" || key === "order") continue;
        if (value.startsWith("eq.") && String(row[key]) !== value.slice(3)) return false;
      }
      return true;
    });
  }

  function fetchImpl(url, init) {
    const target = new URL(url);
    const method = (init && init.method) || "GET";
    calls.push({ url: target.toString(), method, init });
    if (target.pathname === "/auth/v1/token") {
      const body = init.body;
      const text = typeof body === "string" ? body : body.toString();
      const form = new URLSearchParams(text);
      assert.equal(form.get("password"), PASSWORD);
      assert.equal(target.searchParams.get("grant_type"), "password");
      user = { id: "11111111-1111-4111-8111-111111111111", email: form.get("email") };
      return jsonResponse(200, {
        access_token: "access-token-value",
        refresh_token: "refresh-token-value",
        expires_in: 3600,
        user,
      });
    }
    assert.equal(init.headers.apikey, "anon-test");
    assert.equal(init.headers.authorization, "Bearer access-token-value");
    const table = target.pathname.split("/")[3];
    const body = init.body ? JSON.parse(init.body) : null;
    if (body) {
      assert.equal(Object.hasOwn(body, "password"), false);
      assert.equal(Object.hasOwn(body, "stripe"), false);
      assert.equal(Object.hasOwn(body, "order_placed"), false);
      assert.equal(Object.hasOwn(body, "payment_captured"), false);
    }
    if (method === "GET") return jsonResponse(200, rowsFor(table, target));
    if (method === "POST") {
      const row = Object.assign({
        id: `${table}-${tables[table].length + 1}`,
        created_at: "2026-11-20T00:00:00Z",
        recorded_at: "2026-11-20T00:00:00Z",
      }, body);
      const duplicate = tables[table].some((existing) => {
        if (table === "saves" || table === "dismissals") return existing.item_id === row.item_id;
        if (table === "items") return existing.url === row.url;
        return false;
      });
      if (duplicate) return jsonResponse(409, { code: "23505" });
      tables[table].push(row);
      const prefer = init.headers.prefer || "";
      return jsonResponse(201, prefer.includes("return=representation") ? [row] : []);
    }
    if (method === "PATCH") {
      const id = target.searchParams.get("id");
      const itemId = target.searchParams.get("item_id");
      tables[table].forEach((row) => {
        if ((id && row.id === id.slice(3)) || (itemId && row.item_id === itemId.slice(3))) Object.assign(row, body);
      });
      return jsonResponse(200, rowsFor(table, target));
    }
    if (method === "DELETE") {
      const id = target.searchParams.get("id");
      const itemId = target.searchParams.get("item_id");
      tables[table] = tables[table].filter((row) => {
        if (id) return row.id !== id.slice(3);
        if (itemId) return row.item_id !== itemId.slice(3);
        return true;
      });
      return jsonResponse(200, []);
    }
    return jsonResponse(405, {});
  }

  return { fetchImpl, calls, tables };
}

function jsonResponse(status, payload) {
  return Promise.resolve({
    ok: status < 400,
    status,
    json: () => Promise.resolve(payload),
    text: () => Promise.resolve(JSON.stringify(payload)),
  });
}

function signedIn() {
  const storage = memoryStorage();
  const backend = memoryApi();
  const api = account.create({
    mode: "supabase",
    supabaseUrl: "http://fixture.test",
    anonKey: "anon-test",
    payments: "not_configured",
    affiliate_feed: "not_configured",
  }, { fetch: backend.fetchImpl, storage });
  return api.signIn("muse@example.com", PASSWORD).then(() => ({ api, storage, backend }));
}

test("sign-in sends the password only to the auth endpoint and does not store it", async () => {
  const storage = memoryStorage();
  const backend = memoryApi();
  const api = account.create({
    supabaseUrl: "http://fixture.test",
    anonKey: "anon-test",
  }, { fetch: backend.fetchImpl, storage });
  const session = await api.signIn("muse@example.com", PASSWORD);
  assert.equal(session.email, "muse@example.com");
  assert.equal(Object.hasOwn(session, "password"), false);
  assert.equal(Object.hasOwn(api.session(), "password"), false);
  const stored = storage.dump()[account.storageKey];
  assert.equal(stored.includes(PASSWORD), false);
  assert.equal(stored.includes("password"), false);
  const call = backend.calls[0];
  assert.equal(call.url, "http://fixture.test/auth/v1/token?grant_type=password");
  assert.equal(call.method, "POST");
  assert.equal(call.init.headers.apikey, "anon-test");
  assert.equal(String(call.init.body).includes("password=" + encodeURIComponent(PASSWORD)), true);
});

test("a refused sign-in leaves no session", async () => {
  const storage = memoryStorage();
  const api = account.create({
    supabaseUrl: "http://fixture.test",
    anonKey: "anon-test",
  }, {
    fetch: () => jsonResponse(400, { error: "invalid_grant" }),
    storage,
  });
  await assert.rejects(() => api.signIn("muse@example.com", PASSWORD));
  assert.equal(api.session(), null);
  assert.equal(storage.dump()[account.storageKey], undefined);
});

test("save, dismiss, purchase note, and closet use the user tables", async () => {
  const { api, backend } = await signedIn();
  const saved = await api.saveItem({
    url: "https://shop.example/tee",
    title: "Blue tee",
    price: { amount: "22.5", currency: "USD" },
    image_url: "https://images.example/tee.jpg",
    brand_name: "Example",
  });
  assert.equal(saved.saved, true);
  assert.equal(saved.item.source, "user");
  assert.equal(saved.item.external_id, null);
  assert.equal(saved.item.price.amount, "22.50");
  assert.equal(backend.tables.items[0].source, "user");
  assert.equal(backend.tables.saves.length, 1);

  const dismissed = await api.dismissItem({
    url: "https://shop.example/skirt",
    title: "Skirt",
    reason: "The color",
  });
  assert.equal(dismissed.dismissed, true);
  assert.equal(dismissed.reason, "The color");
  const updated = await api.dismissItem({ item_id: dismissed.item_id, reason: "The color. Too bright" });
  assert.equal(updated.reason, "The color. Too bright");
  assert.equal(backend.tables.dismissals.length, 1);

  const purchase = await api.recordPurchase({
    url: "https://shop.example/tee",
    title: "Blue tee",
    note: "Approved for the agent",
  });
  assert.equal(purchase.kind, "approval");
  assert.equal(purchase.order_placed, false);
  assert.equal(purchase.payment_captured, false);
  assert.equal(backend.tables.purchase_records[0].kind, "approval");
  assert.equal(backend.tables.purchase_records[0].note, "Approved for the agent");
  assert.equal(Object.hasOwn(backend.tables.purchase_records[0], "order_placed"), false);

  const closet = await api.addClosetItem({
    title: "Blue tee",
    url: "https://shop.example/tee",
    note: "Approved for the agent",
    item_id: purchase.item_id,
    purchase_record_id: purchase.id,
  });
  assert.equal(closet.title, "Blue tee");
  const state = await api.listState();
  assert.equal(state.items.length, 2);
  assert.equal(state.saves.length, 1);
  assert.equal(state.dismissals.length, 1);
  assert.equal(state.purchases.length, 1);
  assert.equal(state.closet.length, 1);
  assert.equal(account.paymentProvider(), null);
  assert.equal(account.affiliateFeed(), null);
});

test("a second save of the same url does not duplicate the row", async () => {
  const { api, backend } = await signedIn();
  await api.saveItem({ url: "https://shop.example/tee", title: "Blue tee", price: null });
  await api.saveItem({ url: "https://shop.example/tee", title: "Blue tee renamed", price: null });
  assert.equal(backend.tables.items.length, 1);
  assert.equal(backend.tables.items[0].title, "Blue tee renamed");
  assert.equal(backend.tables.items[0].price_amount, null);
  assert.equal(backend.tables.saves.length, 1);
});

test("blank price and a missing image stay unknown", async () => {
  const piece = account.userPiece({
    url: "https://shop.example/vest",
    title: "Vest",
    price: "  ",
    image_url: "",
  });
  assert.equal(piece.price, null);
  assert.equal(piece.remote_image, null);
  assert.equal(piece.source, "user");
  assert.equal(piece.relationship, "user_added");
  assert.equal(piece.buyable_for_user, false);
  assert.throws(() => account.userPiece({ url: "javascript:alert(1)", title: "No" }));
  assert.throws(() => account.userPiece({ url: "https://shop.example/x", title: "" }));
});

test("catalog JSON is not the script global", () => {
  const parsed = account.parseCatalogDocument('{"products":[{"id":"a"}]}');
  assert.equal(parsed.products[0].id, "a");
  assert.throws(() => account.parseCatalogDocument('var MUSE_CATALOG = {"products":[]};'));
});

test("a recommendation keeps the bot item id and drops when it expires", () => {
  const item = {
    id: "33333333-3333-4333-8333-333333333333",
    source: "bot",
    url: "https://shop.example/tee",
    title: "Cobalt tee",
    price: null,
    image_url: null,
    brand_name: "Vuori",
    category: "Tops",
    why_picked: "The color.",
    recommendation_source: "nightly",
    expires_at: null,
  };
  const piece = account.recommendationPiece(item);
  assert.equal(piece.id, item.id);
  assert.equal(piece.relationship, "bot_recommendation");
  assert.equal(piece.why_muse_picked, "The color.");
  assert.equal(piece.buyable_for_user, false);
  const active = account.activeRecommendations([
    item,
    { ...item, id: "user-item", source: "user", recommendation_source: null },
    { ...item, id: "old", expires_at: "2020-01-01T00:00:00Z" },
  ], Date.parse("2026-11-20T00:00:00Z"));
  assert.deepEqual(active.map((row) => row.id), [item.id]);
});

test("an empty dismissal still carries a reason string", () => {
  assert.equal(account.dismissalReason([], ""), "No reason given");
  assert.equal(account.dismissalReason(["Color"], "Too bright"), "Color. Too bright");
});

test("restore drops a stored password", () => {
  const storage = memoryStorage();
  storage.setItem(account.storageKey, JSON.stringify({
    accessToken: "x".repeat(20),
    userId: "11111111-1111-4111-8111-111111111111",
    email: "muse@example.com",
    expiresAt: Date.now() + 10000,
    password: PASSWORD,
  }));
  const api = account.create({
    supabaseUrl: "http://fixture.test",
    anonKey: "anon-test",
  }, { fetch: () => { throw new Error("no network"); }, storage });
  assert.equal(api.restore(), null);
  assert.equal(storage.getItem(account.storageKey), null);
});
