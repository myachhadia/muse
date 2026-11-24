const assert = require("node:assert/strict");
const test = require("node:test");
const account = require("./account-client.js");

const PASSWORD = "not-stored-by-muse";

function memoryStorage() {
  const data = {};
  return {
    get length() {
      return Object.keys(data).length;
    },
    key(index) {
      return Object.keys(data)[index] ?? null;
    },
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
    return (tables[table] || []).filter((row) => {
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
      const text = typeof init.body === "string" ? init.body : init.body.toString();
      assert.equal(init.headers["content-type"], "application/json");
      assert.equal(target.searchParams.get("grant_type"), "password");
      const body = JSON.parse(text);
      assert.equal(body.password, PASSWORD);
      assert.equal(Object.hasOwn(body, "grant_type"), false);
      user = { id: "11111111-1111-4111-8111-111111111111", email: body.email };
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

function jsonResponse(status, payload, range) {
  return Promise.resolve({
    ok: status < 400,
    status,
    headers: { get: (name) => (String(name).toLowerCase() === "content-range" ? range || null : null) },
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
  assert.equal(call.init.headers["content-type"], "application/json");
  const sent = JSON.parse(call.init.body);
  assert.deepEqual(sent, { email: "muse@example.com", password: PASSWORD });
  assert.equal(stored.includes(PASSWORD), false);
});

test("sign-in keeps the token from the password response and listState does not call getUser", async () => {
  const storage = memoryStorage();
  const starts = [];
  const backend = memoryApi();
  const original = backend.fetchImpl;
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  backend.fetchImpl = (url, init) => {
    const target = String(url);
    starts.push({ url: target, t: Date.now() });
    assert.equal(target.includes("/auth/v1/user"), false);
    if (target.includes("/rest/v1/")) return gate.then(() => original(url, init));
    return original(url, init);
  };
  const api = account.create({
    supabaseUrl: "http://fixture.test",
    anonKey: "anon-test",
  }, { fetch: backend.fetchImpl, storage });
  await api.signIn("muse@example.com", PASSWORD);
  assert.equal(backend.calls.filter((call) => call.url.includes("/auth/v1/user")).length, 0);
  assert.equal(backend.calls.filter((call) => call.url.includes("/auth/v1/token")).length, 1);
  const pending = api.listState();
  await new Promise((resolve) => setTimeout(resolve, 20));
  const rest = starts.filter((row) => row.url.includes("/rest/v1/"));
  assert.ok(rest.length >= 8);
  const first = Math.min(...rest.map((row) => row.t));
  assert.ok(rest.every((row) => row.t - first < 30));
  release();
  const state = await pending;
  assert.equal(Array.isArray(state.items), true);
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

test("refresh sends a JSON body before expiry and signs out when refresh fails", async () => {
  const storage = memoryStorage();
  let refreshed = 0;
  const api = account.create({
    supabaseUrl: "http://fixture.test",
    anonKey: "anon-test",
  }, {
    fetch(url, init) {
      const target = new URL(url);
      const grant = target.searchParams.get("grant_type");
      if (target.pathname === "/auth/v1/token" && grant === "password") {
        assert.equal(init.headers["content-type"], "application/json");
        assert.deepEqual(JSON.parse(init.body), { email: "muse@example.com", password: PASSWORD });
        return jsonResponse(200, {
          access_token: "access-token-value",
          refresh_token: "refresh-token-value",
          expires_in: 30,
          user: { id: "11111111-1111-4111-8111-111111111111", email: "muse@example.com" },
        });
      }
      if (target.pathname === "/auth/v1/token" && grant === "refresh_token") {
        refreshed += 1;
        assert.equal(init.headers["content-type"], "application/json");
        assert.equal(String(init.headers["content-type"]).includes("application/x-www-form-urlencoded"), false);
        const body = JSON.parse(init.body);
        assert.deepEqual(body, { refresh_token: "refresh-token-value" });
        assert.equal(JSON.stringify(body).includes(PASSWORD), false);
        return jsonResponse(200, {
          access_token: "access-token-2",
          refresh_token: "refresh-token-2",
          expires_in: 3600,
          user: { id: "11111111-1111-4111-8111-111111111111", email: "muse@example.com" },
        });
      }
      assert.equal(init.headers.authorization, "Bearer access-token-2");
      return jsonResponse(200, []);
    },
    storage,
  });
  await api.signIn("muse@example.com", PASSWORD);
  await api.listState();
  assert.equal(refreshed, 1);
  const stored = storage.dump()[account.storageKey];
  assert.equal(stored.includes(PASSWORD), false);
  assert.equal(stored.includes("password"), false);
  assert.equal(stored.includes("refresh-token-2"), true);

  const failing = memoryStorage();
  failing.setItem(account.storageKey, JSON.stringify({
    accessToken: "access-token-value",
    refreshToken: "refresh-token-value",
    userId: "11111111-1111-4111-8111-111111111111",
    email: "muse@example.com",
    expiresAt: Date.now() - 1000,
  }));
  const expired = account.create({
    supabaseUrl: "http://fixture.test",
    anonKey: "anon-test",
  }, {
    fetch(url, init) {
      const target = new URL(url);
      assert.equal(target.searchParams.get("grant_type"), "refresh_token");
      assert.equal(init.headers["content-type"], "application/json");
      assert.deepEqual(JSON.parse(init.body), { refresh_token: "refresh-token-value" });
      return jsonResponse(400, { error: "invalid_grant" });
    },
    storage: failing,
  });
  assert.equal(expired.restore().email, "muse@example.com");
  await assert.rejects(() => expired.listState());
  assert.equal(expired.session(), null);
  assert.equal(failing.getItem(account.storageKey), null);
  assert.equal(JSON.stringify(failing.dump()).includes(PASSWORD), false);
});

test("signup posts JSON and asks the person to confirm before sign-in", async () => {
  const storage = memoryStorage();
  const api = account.create({
    supabaseUrl: "http://fixture.test",
    anonKey: "anon-test",
  }, {
    fetch(url, init) {
      const target = new URL(url);
      assert.equal(target.pathname, "/auth/v1/signup");
      assert.equal(init.method, "POST");
      assert.equal(init.headers["content-type"], "application/json");
      const body = JSON.parse(init.body);
      assert.equal(body.email, "muse@example.com");
      assert.equal(body.password, PASSWORD);
      assert.deepEqual(body.data, { first_name: "Mya" });
      assert.equal(init.body.includes("grant_type"), false);
      return jsonResponse(200, { id: "11111111-1111-4111-8111-111111111111", email: "muse@example.com" });
    },
    storage,
  });
  await assert.rejects(() => api.signUp("muse@example.com", PASSWORD, "<b>Mya</b>"), /first_name/);
  await assert.rejects(() => api.signUp("muse@example.com", PASSWORD, ""), /first_name/);
  const created = await api.signUp("muse@example.com", PASSWORD, " Mya ");
  assert.equal(created.confirmationRequired, true);
  assert.equal(created.message, "Check your email to confirm, then sign in here");
  assert.equal(created.message, account.confirmEmailMessage);
  assert.equal(api.session(), null);
  assert.equal(storage.getItem(account.storageKey), null);
  assert.equal(JSON.stringify(storage.dump()).includes(PASSWORD), false);
});

test("sign-out clears the session, muse storage, and any stored password", async () => {
  const storage = memoryStorage();
  const local = memoryStorage();
  const backend = memoryApi();
  const api = account.create({
    supabaseUrl: "http://fixture.test",
    anonKey: "anon-test",
  }, { fetch: backend.fetchImpl, storage, localStorage: local });
  await api.signIn("muse@example.com", PASSWORD);
  local.setItem("muse.rack.local.v1", JSON.stringify({ saved: { "real-halo-tee": true } }));
  local.setItem("muse.account.session.v1", storage.getItem(account.storageKey));
  local.setItem("other-app", "keep");
  assert.equal(api.session().email, "muse@example.com");
  api.signOut();
  assert.equal(api.session(), null);
  assert.equal(storage.getItem(account.storageKey), null);
  assert.equal(local.getItem("muse.rack.local.v1"), null);
  assert.equal(local.getItem("muse.account.session.v1"), null);
  assert.equal(local.getItem("other-app"), "keep");
  assert.equal(JSON.stringify(storage.dump()).includes(PASSWORD), false);
  assert.equal(JSON.stringify(local.dump()).includes(PASSWORD), false);
  assert.equal(JSON.stringify(local.dump()).includes("access-token-value"), false);
});

test("GoTrue errors keep a code and a plain message", async () => {
  const cases = [
    [{ error_code: "invalid_credentials", msg: "Invalid login credentials" }, 400, "Wrong email or password."],
    [{ error_code: "email_not_confirmed", msg: "Email not confirmed" }, 400, "Confirm your email first, then sign in."],
    [{ error_code: "over_email_send_rate_limit", msg: "rate" }, 429, "Too many sign-up emails right now; try again in an hour."],
    [{ error_code: "user_already_exists", msg: "already" }, 422, "That email already has an account; sign in instead."],
    [{ error_code: "weak_password", msg: "Password should be at least 6 characters." }, 422, "Password should be at least 6 characters."],
    [{ error_code: "bad_json", msg: "Could not parse request body as JSON" }, 400, "Supabase refused that. Could not parse request body as JSON"],
  ];
  for (const [payload, status, message] of cases) {
    const storage = memoryStorage();
    const api = account.create({
      supabaseUrl: "http://fixture.test",
      anonKey: "anon-test",
    }, {
      fetch() {
        return jsonResponse(status, payload);
      },
      storage,
    });
    const error = await api.signIn("muse@example.com", PASSWORD).then(() => {
      throw new Error("expected rejection");
    }, (err) => err);
    assert.equal(error.code, payload.error_code);
    assert.equal(error.msg, payload.msg);
    assert.equal(error.status, status);
    assert.equal(error.message.includes(PASSWORD), false);
    assert.equal(account.authMessage(error), message);
    assert.equal(api.session(), null);
  }
  assert.equal(account.authMessage({ code: "", msg: "", status: 429 }), "Too many sign-up emails right now; try again in an hour.");
  assert.equal(account.authMessage({ code: "weak_password", msg: "" }), "That password is too weak.");
});

test("list state keeps a taste summary and ignores a missing profile", async () => {
  const storage = memoryStorage();
  const api = account.create({
    supabaseUrl: "http://fixture.test",
    anonKey: "anon-test",
  }, {
    fetch(url) {
      const target = new URL(url);
      if (target.pathname === "/auth/v1/token") {
        return jsonResponse(200, {
          access_token: "access-token-value",
          refresh_token: "refresh-token-value",
          expires_in: 3600,
          user: { id: "11111111-1111-4111-8111-111111111111", email: "muse@example.com" },
        });
      }
      if (target.pathname.endsWith("/profiles")) {
        return jsonResponse(200, [{ taste_summary: "Cobalt and simple tops. I weigh color and fit.", updated_at: "2026-11-20T00:00:00Z" }]);
      }
      return jsonResponse(200, []);
    },
    storage,
  });
  await api.signIn("muse@example.com", PASSWORD);
  const state = await api.listState();
  assert.equal(state.taste_summary, "Cobalt and simple tops. I weigh color and fit.");

  const failing = account.create({
    supabaseUrl: "http://fixture.test",
    anonKey: "anon-test",
  }, {
    fetch(url) {
      const target = new URL(url);
      if (target.pathname === "/auth/v1/token") {
        return jsonResponse(200, {
          access_token: "access-token-value",
          refresh_token: "refresh-token-value",
          expires_in: 3600,
          user: { id: "11111111-1111-4111-8111-111111111111", email: "muse@example.com" },
        });
      }
      if (target.pathname.endsWith("/profiles")) return jsonResponse(400, { code: "42703" });
      return jsonResponse(200, []);
    },
    storage: memoryStorage(),
  });
  await failing.signIn("muse@example.com", PASSWORD);
  const empty = await failing.listState();
  assert.equal(empty.taste_summary, "");
  assert.deepEqual(empty.items, []);
});

test("recommendation pieces keep every https angle", () => {
  const piece = account.recommendationPiece({
    id: "item-1",
    title: "Alpine Vest",
    url: "https://shop.example/vest",
    image_url: "https://cdn.example/front.jpg",
    image_urls: [
      "https://cdn.example/side.jpg",
      "https://cdn.example/front.jpg",
      "http://cdn.example/nope.jpg",
      "https://user:pass@cdn.example/secret.jpg",
      "https://cdn.example/back.jpg",
    ],
    source: "bot",
    recommendation_source: "nightly",
    brand_name: "Vuori",
    category: "Outerwear",
    why_picked: "Warm.",
  });
  assert.deepEqual(piece.remote_images.map((shot) => shot.url), [
    "https://cdn.example/front.jpg",
    "https://cdn.example/side.jpg",
    "https://cdn.example/back.jpg",
  ]);
  assert.equal(piece.remote_image.url, "https://cdn.example/front.jpg");
  assert.equal(piece.remote_images.length <= 8, true);
});

test("list state falls back before the image and read columns exist", async () => {
  const storage = memoryStorage();
  const api = account.create({
    supabaseUrl: "http://fixture.test",
    anonKey: "anon-test",
  }, {
    fetch(url) {
      const target = new URL(url);
      if (target.pathname === "/auth/v1/token") {
        return jsonResponse(200, {
          access_token: "access-token-value",
          refresh_token: "refresh-token-value",
          expires_in: 3600,
          user: { id: "11111111-1111-4111-8111-111111111111", email: "muse@example.com" },
        });
      }
      if (target.pathname.endsWith("/items") && target.search.includes("image_urls")) {
        return jsonResponse(400, { code: "42703", message: "column image_urls does not exist" });
      }
      if (target.pathname.endsWith("/items")) {
        return jsonResponse(200, [{
          id: "item-1",
          source: "bot",
          url: "https://shop.example/vest",
          title: "Alpine Vest",
          image_url: "https://cdn.example/front.jpg",
          recommendation_source: "nightly",
          created_at: "2026-11-20T00:00:00Z",
        }]);
      }
      if (target.pathname.endsWith("/feedback_events") && target.search.includes("agent_read_at")) {
        return jsonResponse(400, { code: "42703" });
      }
      if (target.pathname.endsWith("/feedback_events")) {
        return jsonResponse(200, [{
          id: "event-1",
          item_id: "item-1",
          action: "dismiss",
          reason: "color",
          note: "",
          reason_chips: ["color"],
          created_at: "2026-11-20T00:00:00Z",
        }]);
      }
      if (target.pathname.endsWith("/learning_batches")) return jsonResponse(400, { code: "42P01" });
      return jsonResponse(200, []);
    },
    storage,
  });
  await api.signIn("muse@example.com", PASSWORD);
  const state = await api.listState();
  assert.equal(state.style_reads, false);
  assert.equal(state.learning_batch, null);
  assert.equal(state.events[0].agent_read_at, null);
  assert.equal(state.items[0].image_url, "https://cdn.example/front.jpg");
  assert.deepEqual(state.items[0].image_urls, []);

  const ready = account.create({
    supabaseUrl: "http://fixture.test",
    anonKey: "anon-test",
  }, {
    fetch(url) {
      const target = new URL(url);
      if (target.pathname === "/auth/v1/token") {
        return jsonResponse(200, {
          access_token: "access-token-value",
          refresh_token: "refresh-token-value",
          expires_in: 3600,
          user: { id: "11111111-1111-4111-8111-111111111111", email: "muse@example.com" },
        });
      }
      if (target.pathname.endsWith("/items")) {
        return jsonResponse(200, [{
          id: "item-1",
          source: "bot",
          url: "https://shop.example/vest",
          title: "Alpine Vest",
          image_url: "https://cdn.example/front.jpg",
          image_urls: ["https://cdn.example/front.jpg", "https://cdn.example/side.jpg"],
          recommendation_source: "nightly",
          created_at: "2026-11-20T00:00:00Z",
        }]);
      }
      if (target.pathname.endsWith("/feedback_events")) {
        return jsonResponse(200, [{
          id: "event-1",
          item_id: "item-1",
          action: "save",
          reason: "",
          note: "Easy waist",
          reason_chips: [],
          created_at: "2026-11-20T00:00:00Z",
          agent_read_at: null,
        }]);
      }
      if (target.pathname.endsWith("/learning_batches")) {
        return jsonResponse(200, [{
          learned_at: "2026-11-21T18:00:00Z",
          event_count: 2,
          event_ids: ["event-0"],
          item_ids: ["item-1"],
        }]);
      }
      return jsonResponse(200, []);
    },
    storage: memoryStorage(),
  });
  await ready.signIn("muse@example.com", PASSWORD);
  const loaded = await ready.listState();
  assert.equal(loaded.style_reads, true);
  assert.equal(loaded.learning_batch.event_count, 2);
  assert.equal(loaded.events[0].agent_read_at, null);
  assert.deepEqual(loaded.items[0].image_urls, [
    "https://cdn.example/front.jpg",
    "https://cdn.example/side.jpg",
  ]);
});

test("a save reason patches the latest save event", async () => {
  const calls = [];
  const storage = memoryStorage();
  const api = account.create({
    supabaseUrl: "http://fixture.test",
    anonKey: "anon-test",
  }, {
    fetch(url, init) {
      const target = new URL(url);
      calls.push({ path: target.pathname + target.search, method: (init && init.method) || "GET", body: init && init.body });
      if (target.pathname === "/auth/v1/token") {
        return jsonResponse(200, {
          access_token: "access-token-value",
          refresh_token: "refresh-token-value",
          expires_in: 3600,
          user: { id: "11111111-1111-4111-8111-111111111111", email: "muse@example.com" },
        });
      }
      if (target.pathname.endsWith("/feedback_events") && (!init || !init.method || init.method === "GET")) {
        return jsonResponse(200, [{ id: "event-save" }]);
      }
      return jsonResponse(200, []);
    },
    storage,
  });
  await api.signIn("muse@example.com", PASSWORD);
  await api.attachSaveReason({
    item_id: "11111111-1111-4111-8111-111111111111",
    reasons: ["Color", "Fabric"],
    note: "The blue.",
  });
  const patch = calls.filter((call) => call.method === "PATCH")[0];
  assert.equal(patch.path.includes("id=eq.event-save"), true);
  assert.deepEqual(JSON.parse(patch.body), {
    reason: "Color, Fabric. The blue.",
    note: "The blue.",
    reason_chips: ["Color", "Fabric"],
  });
});

test("updateUser stores a first name on the session", async () => {
  const storage = memoryStorage();
  const calls = [];
  const api = account.create({
    supabaseUrl: "http://fixture.test",
    anonKey: "anon-test",
  }, {
    fetch(url, init) {
      const target = new URL(url);
      calls.push({ path: target.pathname, method: init && init.method, body: init && init.body });
      if (target.pathname === "/auth/v1/token") {
        return jsonResponse(200, {
          access_token: "access-token-value",
          refresh_token: "refresh-token-value",
          expires_in: 3600,
          user: {
            id: "11111111-1111-4111-8111-111111111111",
            email: "muse@example.com",
            user_metadata: {},
          },
        });
      }
      if (target.pathname === "/auth/v1/user") {
        return jsonResponse(200, {
          id: "11111111-1111-4111-8111-111111111111",
          email: "muse@example.com",
          user_metadata: { first_name: "Mya" },
        });
      }
      return jsonResponse(200, []);
    },
    storage,
  });
  await api.signIn("muse@example.com", PASSWORD);
  assert.equal(api.session().firstName, "");
  const saved = await api.updateFirstName(" Mya ");
  assert.equal(saved.firstName, "Mya");
  assert.equal(api.session().firstName, "Mya");
  const put = calls.filter((call) => call.method === "PUT")[0];
  assert.equal(put.path, "/auth/v1/user");
  assert.deepEqual(JSON.parse(put.body), { data: { first_name: "Mya" } });
  await assert.rejects(() => api.updateFirstName("<img>"), /first_name/);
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

test("list state returns one page and listPage returns the next", async () => {
  const storage = memoryStorage();
  let itemCalls = 0;
  const fetchImpl = async (url) => {
    const target = new URL(url);
    if (target.pathname === "/auth/v1/token") {
      return jsonResponse(200, {
        access_token: "access-token-value",
        refresh_token: "refresh-token-value",
        expires_in: 3600,
        user: { id: "11111111-1111-4111-8111-111111111111", email: "muse@example.com" },
      });
    }
    if (target.pathname.endsWith("/items")) {
      itemCalls += 1;
      const offset = Number(target.searchParams.get("offset") || "0");
      const row = (id, title) => ({
        id,
        source: "bot",
        url: "https://shop.example/" + id,
        title,
        created_at: "2026-11-20T00:00:00Z",
      });
      if (offset === 0) return jsonResponse(200, [row("item-1", "One")], "0-0/2");
      return jsonResponse(200, [row("item-2", "Two")], "1-1/2");
    }
    return jsonResponse(200, []);
  };
  const api = account.create({
    mode: "supabase",
    supabaseUrl: "http://fixture.test",
    anonKey: "anon-test",
    payments: "not_configured",
    affiliate_feed: "not_configured",
  }, { fetch: fetchImpl, storage });
  await api.signIn("muse@example.com", PASSWORD);
  const state = await api.listState();
  assert.equal(state.items.length, 1);
  assert.equal(state.items[0].title, "One");
  assert.equal(state.items_total, 2);
  assert.equal(itemCalls, 1);
  const more = await api.listPage("items", 60);
  assert.equal(more.items.length, 1);
  assert.equal(more.items[0].title, "Two");
  assert.equal(more.total, 2);
  assert.equal(itemCalls, 2);
});

test("updateFeedbackReason patches the owner row and allows a blank reason", async () => {
  const storage = memoryStorage();
  const patches = [];
  const fetchImpl = async (url, init) => {
    const target = new URL(url);
    if (target.pathname === "/auth/v1/token") {
      return jsonResponse(200, {
        access_token: "access-token-value",
        refresh_token: "refresh-token-value",
        expires_in: 3600,
        user: { id: "11111111-1111-4111-8111-111111111111", email: "muse@example.com" },
      });
    }
    patches.push({ path: target.pathname + target.search, method: (init && init.method) || "GET", body: init && init.body });
    return jsonResponse(200, []);
  };
  const api = account.create({
    mode: "supabase",
    supabaseUrl: "http://fixture.test",
    anonKey: "anon-test",
    payments: "not_configured",
    affiliate_feed: "not_configured",
  }, { fetch: fetchImpl, storage });
  await api.signIn("muse@example.com", PASSWORD);
  await api.updateFeedbackReason("evt-1", "  The waist is easy.  ");
  const patch = patches.find((row) => row.method === "PATCH");
  assert.equal(patch.path, "/rest/v1/feedback_events?id=eq.evt-1");
  assert.deepEqual(JSON.parse(patch.body), { reason: "The waist is easy.", note: "The waist is easy.", reason_chips: [], agent_read_at: null });
  await api.updateFeedbackReason("evt-1", "   ");
  const cleared = patches.filter((row) => row.method === "PATCH").pop();
  assert.deepEqual(JSON.parse(cleared.body), { reason: "", note: "", reason_chips: [], agent_read_at: null });
  await assert.rejects(() => api.updateFeedbackReason("evt-1", "<b>no</b>"), /reason/);
});

test("updateContext patches the note and rejects an empty or long note", async () => {
  const storage = memoryStorage();
  const patches = [];
  const fetchImpl = async (url, init) => {
    const target = new URL(url);
    if (target.pathname === "/auth/v1/token") {
      return jsonResponse(200, {
        access_token: "access-token-value",
        refresh_token: "refresh-token-value",
        expires_in: 3600,
        user: { id: "11111111-1111-4111-8111-111111111111", email: "muse@example.com" },
      });
    }
    patches.push({ path: target.pathname + target.search, method: (init && init.method) || "GET", body: init && init.body });
    return jsonResponse(200, []);
  };
  const api = account.create({
    mode: "supabase",
    supabaseUrl: "http://fixture.test",
    anonKey: "anon-test",
    payments: "not_configured",
    affiliate_feed: "not_configured",
  }, { fetch: fetchImpl, storage });
  await api.signIn("muse@example.com", PASSWORD);
  await api.updateContext("evt-1", "  No more crop tops  ");
  const patch = patches.find((row) => row.method === "PATCH");
  assert.equal(patch.path, "/rest/v1/feedback_events?id=eq.evt-1");
  assert.deepEqual(JSON.parse(patch.body), { note: "No more crop tops" });
  await assert.rejects(() => api.updateContext("evt-1", "   "), /context/);
  await assert.rejects(() => api.updateContext("evt-1", "x".repeat(501)), /context/);
});

test("deleteFeedback deletes only that feedback row", async () => {
  const storage = memoryStorage();
  const calls = [];
  const fetchImpl = async (url, init) => {
    const target = new URL(url);
    if (target.pathname === "/auth/v1/token") {
      return jsonResponse(200, {
        access_token: "access-token-value",
        refresh_token: "refresh-token-value",
        expires_in: 3600,
        user: { id: "11111111-1111-4111-8111-111111111111", email: "muse@example.com" },
      });
    }
    calls.push({ path: target.pathname + target.search, method: (init && init.method) || "GET" });
    return jsonResponse(200, []);
  };
  const api = account.create({
    mode: "supabase",
    supabaseUrl: "http://fixture.test",
    anonKey: "anon-test",
    payments: "not_configured",
    affiliate_feed: "not_configured",
  }, { fetch: fetchImpl, storage });
  await api.signIn("muse@example.com", PASSWORD);
  const removed = await api.deleteFeedback("22222222-2222-4222-8222-222222222222");
  assert.equal(removed.deleted, true);
  assert.deepEqual(calls.filter((row) => row.method === "DELETE").map((row) => row.path), [
    "/rest/v1/feedback_events?id=eq.22222222-2222-4222-8222-222222222222",
  ]);
});

test("scan webhook sends the key to the worker once and listState reads the pending request", async () => {
  const storage = memoryStorage();
  const calls = [];
  const SENDER = "sender-key-value";
  const fetchImpl = async (url, init) => {
    const target = new URL(url);
    calls.push({ url: target.toString(), method: (init && init.method) || "GET", body: init && init.body, headers: init && init.headers });
    if (target.pathname === "/auth/v1/token") {
      return jsonResponse(200, {
        access_token: "access-token-value",
        refresh_token: "refresh-token-value",
        expires_in: 3600,
        user: { id: "11111111-1111-4111-8111-111111111111", email: "muse@example.com" },
      });
    }
    if (target.pathname === "/scan-webhook" && (init && init.method) === "PUT") {
      return jsonResponse(200, { connected: true, webhook_url: "https://api2.cursor.sh/automations/webhook/abc" });
    }
    if (target.pathname === "/scan" && (init && init.method) === "POST") {
      return jsonResponse(200, { status: "pending", message: "No webhook is connected. Your request is waiting until the next time your bot runs.", requested_at: "2026-11-23T05:00:00.000Z" });
    }
    if (target.pathname === "/rest/v1/scan_requests") {
      return jsonResponse(200, [{
        requested_at: "2026-11-23T05:00:00.000Z",
        count: 3,
        category: "Dresses",
        max_price: 80,
        stores: ["Vuori"],
        note: "A blue knit",
        fulfilled_at: null,
      }]);
    }
    return jsonResponse(200, []);
  };
  const api = account.create({
    mode: "supabase",
    supabaseUrl: "http://fixture.test",
    anonKey: "anon-test",
    workerOrigin: "https://muse-mcp.example",
    payments: "not_configured",
    affiliate_feed: "not_configured",
  }, { fetch: fetchImpl, storage });
  await api.signIn("muse@example.com", PASSWORD);
  const saved = await api.saveScanWebhook("https://api2.cursor.sh/automations/webhook/abc", SENDER);
  assert.deepEqual(saved, { connected: true, webhook_url: "https://api2.cursor.sh/automations/webhook/abc" });
  const put = calls.find((row) => row.url === "https://muse-mcp.example/scan-webhook" && row.method === "PUT");
  assert.equal(put.headers.authorization, "Bearer access-token-value");
  assert.equal(put.headers.apikey, undefined);
  assert.deepEqual(JSON.parse(put.body), { webhook_url: "https://api2.cursor.sh/automations/webhook/abc", key: SENDER });
  assert.equal(JSON.stringify(storage.dump()).includes(SENDER), false);
  const scan = await api.requestScan({ count: 3, category: "Dresses", max_price: 80, stores: ["Vuori"], note: "A blue knit" });
  assert.equal(scan.status, "pending");
  const posted = calls.find((row) => row.url === "https://muse-mcp.example/scan");
  assert.equal(JSON.parse(posted.body).key, undefined);
  const state = await api.listState();
  assert.equal(state.scan_request.requested_at, "2026-11-23T05:00:00.000Z");
  assert.equal(state.scan_request.note, "A blue knit");
  assert.equal(JSON.stringify(state).includes(SENDER), false);
});
