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
    if (target.pathname === "/auth/v1/logout") return jsonResponse(204, {});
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
  await api.signOut();
  assert.equal(api.session(), null);
  assert.equal(backend.calls.some((call) => call.url.indexOf("/auth/v1/logout") !== -1), true);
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
    [{ error_code: "over_email_send_rate_limit", msg: "rate" }, 429, "Too many emails just now, try again in a few minutes."],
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
  assert.equal(account.authMessage({ code: "", msg: "", status: 429 }), "Too many emails just now, try again in a few minutes.");
  assert.equal(account.authMessage({ code: "", msg: "email rate limit exceeded", status: 400 }), "Too many emails just now, try again in a few minutes.");
  assert.equal(account.authMessage({ code: "link_expired", msg: "Email link is invalid or has expired" }), "That link expired, send a new one.");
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

test("availability columns are requested and optional before the database has them", async () => {
  function token() {
    return jsonResponse(200, {
      access_token: "access-token-value",
      refresh_token: "refresh-token-value",
      expires_in: 3600,
      user: { id: "11111111-1111-4111-8111-111111111111", email: "muse@example.com" },
    });
  }
  async function fallback(code) {
    const selects = [];
    const api = account.create({
      supabaseUrl: "http://fixture.test",
      anonKey: "anon-test",
    }, {
      fetch(url) {
        const target = new URL(url);
        if (target.pathname === "/auth/v1/token") return token();
        if (target.pathname.endsWith("/items")) {
          const select = target.searchParams.get("select") || "";
          selects.push(select);
          if (select.includes("available_size") || select.includes("available_color") || select.includes("availability_confirmed_at")) {
            return jsonResponse(400, { code, message: "column available_size does not exist" });
          }
          return jsonResponse(200, [{
            id: "item-1",
            source: "bot",
            url: "https://shop.example/vest",
            title: "Alpine Vest",
            image_url: "https://cdn.example/front.jpg",
            image_urls: ["https://cdn.example/front.jpg"],
            recommendation_source: "nightly",
            created_at: "2026-11-20T00:00:00Z",
          }]);
        }
        return jsonResponse(200, []);
      },
      storage: memoryStorage(),
    });
    await api.signIn("muse@example.com", PASSWORD);
    const state = await api.listState();
    assert.equal(selects[0].includes("available_size"), true);
    assert.equal(selects[0].includes("available_color"), true);
    assert.equal(selects[0].includes("availability_confirmed_at"), true);
    assert.equal(selects[0].includes("image_urls"), true);
    const kept = selects.find((select) => !select.includes("available_size"));
    assert.equal(typeof kept, "string");
    assert.equal(kept.includes("image_urls"), true);
    assert.equal(kept.includes("available_color"), false);
    assert.equal(state.items[0].image_url, "https://cdn.example/front.jpg");
    assert.deepEqual(state.items[0].image_urls, ["https://cdn.example/front.jpg"]);
    assert.equal(state.items[0].available_size, null);
    assert.equal(state.items[0].available_color, null);
    assert.equal(state.items[0].availability_confirmed_at, null);
  }
  await fallback("42703");
  await fallback("PGRST204");

  const ready = account.create({
    supabaseUrl: "http://fixture.test",
    anonKey: "anon-test",
  }, {
    fetch(url) {
      const target = new URL(url);
      if (target.pathname === "/auth/v1/token") return token();
      if (target.pathname.endsWith("/items")) {
        const select = target.searchParams.get("select") || "";
        assert.equal(select.includes("available_size"), true);
        assert.equal(select.includes("available_color"), true);
        assert.equal(select.includes("availability_confirmed_at"), true);
        return jsonResponse(200, [{
          id: "item-1",
          source: "bot",
          url: "https://shop.example/vest",
          title: "Alpine Vest",
          image_url: "https://cdn.example/front.jpg",
          recommendation_source: "nightly",
          why_picked: "Warm.",
          available_size: " XS ",
          available_color: "Blue",
          availability_confirmed_at: "2026-11-24T15:00:00Z",
          created_at: "2026-11-20T00:00:00Z",
        }]);
      }
      return jsonResponse(200, []);
    },
    storage: memoryStorage(),
  });
  await ready.signIn("muse@example.com", PASSWORD);
  const loaded = await ready.listState();
  assert.equal(loaded.items[0].available_size, "XS");
  assert.equal(loaded.items[0].available_color, "Blue");
  assert.equal(loaded.items[0].availability_confirmed_at, "2026-11-24T15:00:00Z");
  const piece = account.recommendationPiece(loaded.items[0]);
  assert.equal(piece.available_size, "XS");
  assert.equal(piece.available_color, "Blue");
  assert.equal(piece.availability_confirmed_at, "2026-11-24T15:00:00Z");
  const blank = account.recommendationPiece({
    id: "item-2",
    title: "Tee",
    url: "https://shop.example/tee",
    source: "bot",
    recommendation_source: "nightly",
  });
  assert.equal(blank.available_size, null);
  assert.equal(blank.available_color, null);
  assert.equal(blank.availability_confirmed_at, null);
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

test("email code request posts create_user and does not open a session", async () => {
  const storage = memoryStorage();
  const calls = [];
  const previous = globalThis.location;
  globalThis.location = { protocol: "https:", origin: "https://muse.example" };
  const api = account.create({
    supabaseUrl: "http://fixture.test",
    anonKey: "anon-test",
  }, {
    fetch(url, init) {
      calls.push({ url: String(url), method: init.method, body: init.body, headers: init.headers });
      return jsonResponse(200, {});
    },
    storage,
  });
  try {
    await assert.rejects(() => api.requestEmailCode("   "), (error) => {
      assert.equal(account.authMessage(error), "Enter an email address.");
      return true;
    });
    await assert.rejects(() => api.requestEmailCode("not-an-email"), (error) => {
      assert.equal(account.authMessage(error), "Enter a valid email address.");
      return true;
    });
    const sent = await api.requestEmailCode("  muse@example.com ");
    assert.equal(sent.email, "muse@example.com");
    assert.equal(api.session(), null);
    assert.equal(storage.getItem(account.storageKey), null);
    assert.equal(calls.length, 1);
    const target = new URL(calls[0].url);
    assert.equal(target.pathname, "/auth/v1/otp");
    assert.equal(target.searchParams.get("redirect_to"), "https://muse.example/");
    assert.equal(calls[0].method, "POST");
    assert.equal(calls[0].headers.apikey, "anon-test");
    assert.deepEqual(JSON.parse(calls[0].body), { email: "muse@example.com", create_user: true });
  } finally {
    if (previous === undefined) delete globalThis.location;
    else globalThis.location = previous;
  }
});

test("a 6-digit code verifies without a first name and stores the session like a password sign-in", async () => {
  const storage = memoryStorage();
  const calls = [];
  const api = account.create({
    supabaseUrl: "http://fixture.test",
    anonKey: "anon-test",
  }, {
    fetch(url, init) {
      calls.push({ url: String(url), body: init.body });
      const target = new URL(url);
      if (target.pathname === "/auth/v1/user") {
        return jsonResponse(200, {
          id: "11111111-1111-4111-8111-111111111111",
          email: "muse@example.com",
          user_metadata: { first_name: "Mya", last_name: "Chen" },
        });
      }
      const body = JSON.parse(init.body);
      assert.equal(target.pathname, "/auth/v1/verify");
      assert.equal(body.type, "email");
      assert.equal(body.token, "123456");
      assert.equal(body.email, "muse@example.com");
      assert.equal(Object.hasOwn(body, "password"), false);
      return jsonResponse(200, {
        access_token: "access-token-value",
        refresh_token: "refresh-token-value",
        expires_in: 3600,
        user: { id: "11111111-1111-4111-8111-111111111111", email: "muse@example.com", user_metadata: {} },
      });
    },
    storage,
  });
  const session = await api.verifyEmailCode("muse@example.com", "123456");
  assert.equal(session.email, "muse@example.com");
  assert.equal(Object.hasOwn(session, "password"), false);
  assert.equal(api.session().firstName, "");
  assert.equal(api.session().email, "muse@example.com");
  const stored = storage.getItem(account.storageKey);
  assert.equal(stored.includes("password"), false);
  assert.equal(stored.includes("123456"), false);
  assert.equal(new URL(calls[0].url).pathname, "/auth/v1/verify");
  const saved = await api.updateAccountName("Mya", "Chen");
  assert.deepEqual(saved, { firstName: "Mya", lastName: "Chen" });
  assert.equal(api.session().firstName, "Mya");
  const put = JSON.parse(calls[1].body);
  assert.deepEqual(put, { data: { first_name: "Mya", last_name: "Chen" } });
});

test("a wrong or expired code and a rate limit use a sentence instead of the upstream text", async () => {
  const cases = [
    [{ error_code: "otp_expired", msg: "Token has expired or is invalid" }, 403, "That code is wrong or expired."],
    [{ error_code: "over_email_send_rate_limit", msg: "For security purposes, you can only request this after 60 seconds." }, 429, "Too many emails just now, try again in a few minutes."],
  ];
  for (const [payload, status, message] of cases) {
    const api = account.create({
      supabaseUrl: "http://fixture.test",
      anonKey: "anon-test",
    }, {
      fetch(url) {
        const target = new URL(url);
        if (target.pathname === "/auth/v1/otp") return jsonResponse(status, payload);
        return jsonResponse(status, payload);
      },
      storage: memoryStorage(),
    });
    const error = await api.requestEmailCode("muse@example.com").then(() => {
      throw new Error("expected rejection");
    }, (err) => err);
    if (payload.error_code === "otp_expired") {
      const verify = account.create({
        supabaseUrl: "http://fixture.test",
        anonKey: "anon-test",
      }, { fetch: () => jsonResponse(status, payload), storage: memoryStorage() });
      const verifyError = await verify.verifyEmailCode("muse@example.com", "000000").then(() => {
        throw new Error("expected rejection");
      }, (err) => err);
      assert.equal(account.authMessage(verifyError), message);
      assert.equal(account.authMessage(verifyError).startsWith(payload.msg), false);
      assert.equal(verify.session(), null);
    }
    assert.equal(account.authMessage(error), payload.error_code === "otp_expired" ? message : message);
    assert.equal(account.authMessage(error).indexOf(payload.msg), -1);
  }
});

test("a confirm hash and a token_hash are exchanged, stored, and stripped from the url", async () => {
  const storage = memoryStorage();
  const calls = [];
  const api = account.create({
    supabaseUrl: "http://fixture.test",
    anonKey: "anon-test",
  }, {
    fetch(url, init) {
      calls.push({ url: String(url), method: init && init.method, body: init && init.body, authorization: init.headers.authorization });
      const target = new URL(url);
      if (target.pathname === "/auth/v1/verify") {
        assert.deepEqual(JSON.parse(init.body), { type: "magiclink", token_hash: "hash-token" });
        return jsonResponse(200, {
          access_token: "access-token-value",
          refresh_token: "refresh-token-value",
          expires_in: 3600,
          user: {
            id: "11111111-1111-4111-8111-111111111111",
            email: "muse@example.com",
            user_metadata: { first_name: "Mya" },
          },
        });
      }
      assert.equal(target.pathname, "/auth/v1/user");
      assert.equal(init.headers.authorization, "Bearer access-token-value");
      return jsonResponse(200, {
        id: "11111111-1111-4111-8111-111111111111",
        email: "muse@example.com",
        user_metadata: { first_name: "Mya" },
      });
    },
    storage,
  });
  const query = account.parseAuthCallback({
    pathname: "/",
    search: "?token_hash=hash-token&type=magiclink&shot=rack",
    hash: "#discover",
  });
  assert.equal(query.kind, "token_hash");
  assert.equal(query.href, "/?shot=rack#discover");
  assert.equal(query.href.includes("token_hash"), false);
  const session = await api.consumeAuthCallback(query);
  assert.equal(session.email, "muse@example.com");
  assert.equal(api.session().firstName, "Mya");
  assert.equal(storage.getItem(account.storageKey).includes("password"), false);

  const hash = account.parseAuthCallback({
    pathname: "/",
    search: "?kept=1",
    hash: "#access_token=access-token-value&refresh_token=refresh-token-value&expires_in=3600&token_type=bearer&type=magiclink",
  });
  assert.equal(hash.kind, "hash");
  assert.equal(hash.href, "/?kept=1");
  assert.equal(hash.href.includes("access_token"), false);
  assert.equal(account.parseAuthCallback({ pathname: "/", search: "", hash: "#style" }), null);
  const hashed = await api.consumeAuthCallback(hash);
  assert.equal(hashed.email, "muse@example.com");
  assert.equal(calls.filter((call) => call.url.includes("/auth/v1/user")).length, 1);
});

test("link mode asks for a sign-in link with create_user and the app redirect", async () => {
  const storage = memoryStorage();
  const calls = [];
  const previous = globalThis.location;
  globalThis.location = { protocol: "https:", origin: "https://muse.example" };
  const api = account.create({
    supabaseUrl: "http://fixture.test",
    anonKey: "anon-test",
  }, {
    fetch(url, init) {
      calls.push({ url: String(url), body: init.body });
      return jsonResponse(200, {});
    },
    storage,
  });
  try {
    const sent = await api.requestEmailLink(" ada@gmail.com ");
    assert.equal(sent.email, "ada@gmail.com");
    assert.equal(api.session(), null);
    const target = new URL(calls[0].url);
    assert.equal(target.pathname, "/auth/v1/otp");
    assert.equal(target.searchParams.get("redirect_to"), "https://muse.example/");
    const body = JSON.parse(calls[0].body);
    assert.equal(body.email, "ada@gmail.com");
    assert.equal(body.create_user, true);
    assert.equal(body.code_challenge_method, "s256");
    assert.equal(typeof body.code_challenge, "string");
    assert.ok(body.code_challenge.length > 20);
    assert.notEqual(body.code_challenge, storage.getItem("muse.account.pkce.v1"));
    assert.equal(storage.getItem(account.pendingEmailKey), "ada@gmail.com");
  } finally {
    if (previous === undefined) delete globalThis.location;
    else globalThis.location = previous;
  }
});

test("a pkce code in the url signs in and leaves the name empty", async () => {
  const storage = memoryStorage();
  storage.setItem("muse.account.pkce.v1", "verifier-value");
  const calls = [];
  const api = account.create({
    supabaseUrl: "http://fixture.test",
    anonKey: "anon-test",
  }, {
    fetch(url, init) {
      calls.push({ url: String(url), body: init.body });
      const target = new URL(url);
      assert.equal(target.pathname, "/auth/v1/token");
      assert.equal(target.searchParams.get("grant_type"), "pkce");
      assert.deepEqual(JSON.parse(init.body), { auth_code: "auth-code-value", code_verifier: "verifier-value" });
      return jsonResponse(200, {
        access_token: "access-token-value",
        refresh_token: "refresh-token-value",
        expires_in: 3600,
        user: { id: "11111111-1111-4111-8111-111111111111", email: "ada@gmail.com", user_metadata: {} },
      });
    },
    storage,
  });
  const pending = account.parseAuthCallback({
    pathname: "/",
    search: "?code=auth-code-value",
    hash: "",
  });
  assert.equal(pending.kind, "code");
  assert.equal(pending.href, "/");
  assert.equal(pending.href.includes("code="), false);
  const session = await api.consumeAuthCallback(pending);
  assert.equal(session.email, "ada@gmail.com");
  assert.equal(api.session().firstName, "");
  assert.equal(calls.length, 1);
});

test("an expired link and a rate limit use a friendly sentence", async () => {
  const query = account.parseAuthCallback({
    pathname: "/",
    search: "?error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired",
    hash: "#discover",
  });
  assert.equal(query.kind, "error");
  assert.equal(query.href, "/#discover");
  assert.equal(query.href.includes("error"), false);
  const hashed = account.parseAuthCallback({
    pathname: "/",
    search: "",
    hash: "#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired",
  });
  assert.equal(hashed.kind, "error");
  assert.equal(hashed.href, "/");
  const api = account.create({
    supabaseUrl: "http://fixture.test",
    anonKey: "anon-test",
  }, { fetch: () => jsonResponse(400, {}), storage: memoryStorage() });
  const error = await api.consumeAuthCallback(query).then(() => {
    throw new Error("expected rejection");
  }, (err) => err);
  assert.equal(account.authMessage(error), "That link expired, send a new one.");
  assert.equal(account.authMessage(error).indexOf("invalid or has expired"), -1);
  const limited = await account.create({
    supabaseUrl: "http://fixture.test",
    anonKey: "anon-test",
  }, {
    fetch: () => jsonResponse(429, { error_code: "over_email_send_rate_limit", msg: "email rate limit exceeded" }),
    storage: memoryStorage(),
  }).requestEmailLink("ada@gmail.com").then(() => {
    throw new Error("expected rejection");
  }, (err) => err);
  assert.equal(account.authMessage(limited), "Too many emails just now, try again in a few minutes.");
  assert.equal(account.authMessage(limited).indexOf("email rate limit exceeded"), -1);
});

test("recommendation pieces keep the agent stamp and leave old rows blank", () => {
  const piece = account.recommendationPiece({
    id: "item-agent",
    source: "bot",
    url: "https://shop.example/tee",
    title: "Cobalt tee",
    recommendation_source: "nightly",
    agent_client_id: " https://chatgpt.example/client ",
    agent_name: " ChatGPT ",
  });
  assert.equal(piece.agent_client_id, "https://chatgpt.example/client");
  assert.equal(piece.agent_name, "ChatGPT");
  assert.equal(piece.relationship, "bot_recommendation");
  const old = account.recommendationPiece({
    id: "item-old",
    source: "bot",
    url: "https://shop.example/old",
    title: "Old tee",
    recommendation_source: "nightly",
  });
  assert.equal(old.agent_name, null);
  assert.equal(old.agent_client_id, null);
});

test("connected agents are listed and revoked without keeping a token", async () => {
  const storage = memoryStorage();
  const calls = [];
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
    if (target.pathname === "/agents" && (init && init.method) !== "DELETE") {
      return jsonResponse(200, {
        agents: [{
          grant_id: "grant-chatgpt",
          client_id: "https://chatgpt.example/client",
          name: "ChatGPT",
          created_at: "2026-11-20T00:00:00.000Z",
          scopes: ["mcp"],
          access_token: "should-not-pass",
        }, { grant_id: "", name: "Nope" }],
      });
    }
    if (target.pathname === "/agents/grant-chatgpt" && (init && init.method) === "PATCH") {
      return jsonResponse(200, { agent: { label: "Work ChatGPT" } });
    }
    if (target.pathname === "/agents/grant-chatgpt") {
      return jsonResponse(200, { revoked: true, access_token: "should-not-pass" });
    }
    if (target.pathname.endsWith("/items")) {
      const select = target.searchParams.get("select") || "";
      if (select.includes("agent_client_id")) {
        return jsonResponse(400, { code: "PGRST204", message: "agent_client_id" });
      }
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
  const listed = await api.listAgents();
  assert.deepEqual(listed.agents, [{
    grant_id: "grant-chatgpt",
    client_id: "https://chatgpt.example/client",
    name: "ChatGPT",
    agent_type: "",
    label: null,
    created_at: "2026-11-20T00:00:00.000Z",
    scopes: ["mcp"],
    status: "needs_setup",
    last_write_at: null,
    last_write_ok: false,
    last_seen_at: null,
    write_count: 0,
    signals: [],
  }]);
  assert.equal(JSON.stringify(listed).includes("should-not-pass"), false);
  const renamed = await api.renameAgent("grant-chatgpt", "Work ChatGPT");
  assert.deepEqual(renamed, { label: "Work ChatGPT" });
  const patched = calls.find((row) => row.method === "PATCH");
  assert.equal(patched.url, "https://muse-mcp.example/agents/grant-chatgpt");
  assert.equal(JSON.parse(patched.body).label, "Work ChatGPT");
  assert.equal(patched.headers.authorization, "Bearer access-token-value");
  const get = calls.find((row) => row.url === "https://muse-mcp.example/agents" && row.method === "GET");
  assert.equal(get.headers.authorization, "Bearer access-token-value");
  const removed = await api.revokeAgent("grant-chatgpt");
  assert.deepEqual(removed, { revoked: true });
  const deleted = calls.find((row) => row.method === "DELETE");
  assert.equal(deleted.url, "https://muse-mcp.example/agents/grant-chatgpt");
  assert.equal(deleted.headers.authorization, "Bearer access-token-value");
  await assert.rejects(() => api.revokeAgent(""), /grant/);
  const state = await api.listState();
  assert.equal(state.items[0].title, "Alpine Vest");
  assert.equal(state.items[0].agent_name, null);
  const selects = calls.filter((row) => row.url.includes("/items")).map((row) => new URL(row.url).searchParams.get("select"));
  assert.equal(selects[0].includes("agent_client_id"), true);
  assert.equal(selects.some((select) => select.includes("agent_client_id")), true);
  assert.equal(selects.some((select) => !select.includes("agent_client_id")), true);
});

test("google sign-in reports a disabled provider and does not redirect", async () => {
  const seen = [];
  const previous = globalThis.location;
  globalThis.location = { origin: "https://muse.example" };
  const api = account.create({
    supabaseUrl: "http://fixture.test",
    anonKey: "anon-test",
  }, {
    assign: (url) => { seen.push(url); },
    fetch: () => Promise.resolve({
      ok: false,
      status: 400,
      type: "basic",
      headers: { get: () => "" },
      text: () => Promise.resolve(JSON.stringify({ msg: "Unsupported provider: provider is not enabled" })),
      json: () => Promise.resolve({ msg: "Unsupported provider: provider is not enabled" }),
    }),
  });
  await assert.rejects(() => api.signInWithGoogle(), (err) => {
    assert.equal(err.code, "provider_disabled");
    assert.equal(account.authMessage(err), "Google sign-in isn't turned on yet.");
    return true;
  });
  assert.deepEqual(seen, []);
  globalThis.location = previous;
});

test("google sign-in redirects with the supabase oauth call", async () => {
  const seen = [];
  const api = account.create({
    supabaseUrl: "http://fixture.test",
    anonKey: "anon-test",
  }, {
    assign: (url) => { seen.push(url); },
    fetch: (url) => {
      assert.equal(new URL(url).pathname, "/auth/v1/authorize");
      assert.equal(new URL(url).searchParams.get("provider"), "google");
      return Promise.resolve({
        ok: false,
        status: 302,
        type: "basic",
        headers: { get: (name) => (String(name).toLowerCase() === "location" ? "https://accounts.google.com/o/oauth2/v2/auth" : "") },
        text: () => Promise.resolve(""),
        json: () => Promise.resolve(null),
      });
    },
  });
  const result = await api.signInWithOAuth({ provider: "google", options: { redirectTo: "https://muse.example" } });
  assert.equal(result.error, null);
  assert.equal(result.data.url, "https://accounts.google.com/o/oauth2/v2/auth");
  assert.equal(result.data.provider, "google");
  assert.deepEqual(seen, []);
});
