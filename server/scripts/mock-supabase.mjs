/**
 * Loopback stand-in for Supabase Auth and PostgREST.
 * Fixture accounts only. Not a production service and not a real key.
 */
import { createServer } from "node:http";
import { exportJWK, generateKeyPair, jwtVerify, SignJWT } from "jose";
import { randomUUID } from "node:crypto";

const ANON_KEY = "local-exercise-anon-key";
const USERS = {
  "a@example.com": { password: "local-exercise", id: "11111111-1111-4111-8111-111111111111" },
  "b@example.com": { password: "local-exercise", id: "22222222-2222-4222-8222-222222222222" },
};

const port = Number(process.env.MOCK_PORT ?? 5499);
const { publicKey, privateKey } = await generateKeyPair("ES256");
const jwk = await exportJWK(publicKey);
jwk.kid = "exercise";
jwk.alg = "ES256";
jwk.use = "sig";

const refreshTokens = new Map();
const tables = {
  profiles: [],
  brands: [],
  styles: [],
  items: [],
  saves: [],
  dismissals: [],
  purchase_records: [],
  closet_items: [],
};

const server = createServer(async (request, response) => {
  try {
    const url = new URL(request.url ?? "/", `http://127.0.0.1:${port}`);
    if (request.method === "GET" && url.pathname === "/health") return send(response, 200, { ok: true });
    if (request.method === "GET" && url.pathname === "/auth/v1/.well-known/jwks.json") {
      return send(response, 200, { keys: [jwk] });
    }
    if (request.method === "POST" && url.pathname === "/auth/v1/token") {
      const body = await readBody(request);
      const form = new URLSearchParams(body);
      const grant = url.searchParams.get("grant_type") || form.get("grant_type");
      if (grant === "password") return send(response, 200, await passwordGrant(form));
      if (grant === "refresh_token") return send(response, 200, await refreshGrant(form));
      return send(response, 400, { message: "unsupported_grant" });
    }
    if (url.pathname.startsWith("/rest/v1/")) {
      if (request.headers["apikey"] !== ANON_KEY) return send(response, 401, { message: "bad_api_key" });
      const user = await userFromBearer(request.headers.authorization ?? "");
      if (!user) return send(response, 401, { message: "bad_token" });
      return await rest(request, response, url, user.id);
    }
    return send(response, 404, { message: "not_found" });
  } catch (error) {
    const message = error instanceof Error ? error.message : "error";
    const status = message === "item_not_found" || message === "purchase_not_found" ? 400 : 500;
    return send(response, status, { message });
  }
});

server.listen(port, "127.0.0.1", () => {
  console.log(`mock supabase listening on ${port}`);
});

async function passwordGrant(form) {
  const user = USERS[form.get("email") ?? ""];
  if (!user || form.get("password") !== user.password) {
    const error = new Error("invalid_grant");
    throw error;
  }
  return issue(user.id);
}

async function refreshGrant(form) {
  const current = refreshTokens.get(form.get("refresh_token") ?? "");
  if (!current) throw new Error("refresh_failed");
  refreshTokens.delete(form.get("refresh_token") ?? "");
  return issue(current);
}

async function issue(userId) {
  const access = await new SignJWT({ role: "authenticated" })
    .setProtectedHeader({ alg: "ES256", kid: "exercise" })
    .setSubject(userId)
    .setIssuer(`http://127.0.0.1:${port}/auth/v1`)
    .setAudience("authenticated")
    .setExpirationTime("1h")
    .sign(privateKey);
  const refresh = randomUUID();
  refreshTokens.set(refresh, userId);
  return { access_token: access, refresh_token: refresh, token_type: "bearer", expires_in: 3600 };
}

async function userFromBearer(header) {
  const token = header.replace(/^Bearer\s+/i, "");
  try {
    const { payload } = await jwtVerify(token, publicKey, {
      issuer: `http://127.0.0.1:${port}/auth/v1`,
      audience: "authenticated",
    });
    if (payload.role !== "authenticated" || typeof payload.sub !== "string") return null;
    return { id: payload.sub };
  } catch {
    return null;
  }
}

async function rest(request, response, url, userId) {
  const table = url.pathname.slice("/rest/v1/".length);
  if (!Object.hasOwn(tables, table)) return send(response, 404, { message: "unknown_table" });
  const rows = tables[table];
  const filters = [...url.searchParams.entries()].filter(([key]) => key !== "select" && key !== "order" && key !== "on_conflict");
  const prefer = request.headers.prefer ?? "";
  const represent = prefer.includes("return=representation") || request.method === "GET";
  if (request.method === "GET") {
    return send(response, 200, sortRows(filterRows(rows, userId, filters), url.searchParams.get("order")));
  }
  const body = request.method === "DELETE" ? {} : JSON.parse((await readBody(request)) || "{}");
  if (request.method === "POST" && table === "profiles" && url.searchParams.get("on_conflict") === "user_id") {
    const existing = rows.find((row) => row.user_id === userId);
    if (existing) {
      existing.taste_summary = body.taste_summary ?? "";
      existing.updated_at = new Date().toISOString();
      return send(response, 200, [existing]);
    }
    const created = { user_id: userId, taste_summary: body.taste_summary ?? "", updated_at: new Date().toISOString() };
    rows.push(created);
    return send(response, 201, [created]);
  }
  if (request.method === "POST") {
    const row = { id: randomUUID(), ...body, user_id: userId, created_at: new Date().toISOString() };
    if (table === "purchase_records") row.recorded_at = new Date().toISOString();
    assertOwns(table, row, userId);
    if (duplicate(table, rows, row)) return send(response, 409, { code: "23505", message: "duplicate" });
    rows.push(row);
    return send(response, 201, represent ? [publicRow(row)] : null, prefer);
  }
  if (request.method === "PATCH") {
    const matched = filterRows(rows, userId, filters);
    for (const row of matched) Object.assign(row, body, { user_id: userId });
    return send(response, 200, matched.map(publicRow));
  }
  if (request.method === "DELETE") {
    const matched = filterRows(rows, userId, filters);
    tables[table] = rows.filter((row) => !matched.includes(row));
    return send(response, 200, matched.map(publicRow));
  }
  return send(response, 405, { message: "method_not_allowed" });
}

function filterRows(rows, userId, filters) {
  return rows.filter((row) => {
    if (row.user_id !== userId) return false;
    return filters.every(([key, value]) => {
      if (!value.startsWith("eq.")) return true;
      return String(row[key]) === value.slice(3);
    });
  });
}

function sortRows(rows, order) {
  if (!order) return rows.map(publicRow);
  const [field, direction] = order.split(".");
  const copy = [...rows];
  copy.sort((left, right) => String(left[field] ?? "").localeCompare(String(right[field] ?? "")));
  if (direction === "desc") copy.reverse();
  return copy.map(publicRow);
}

function duplicate(table, rows, row) {
  if (table === "brands" || table === "styles") {
    return rows.some((existing) => existing.user_id === row.user_id && existing.name.toLowerCase() === String(row.name).toLowerCase());
  }
  if (table === "items") return rows.some((existing) => existing.user_id === row.user_id && existing.url === row.url);
  if (table === "saves" || table === "dismissals") {
    return rows.some((existing) => existing.user_id === row.user_id && existing.item_id === row.item_id);
  }
  return false;
}

function assertOwns(table, row, userId) {
  if (["saves", "dismissals", "purchase_records"].includes(table)) {
    const item = tables.items.find((existing) => existing.id === row.item_id && existing.user_id === userId);
    if (!item) throw new Error("item_not_found");
  }
  if (table === "closet_items" && row.item_id) {
    const item = tables.items.find((existing) => existing.id === row.item_id && existing.user_id === userId);
    if (!item) throw new Error("item_not_found");
  }
  if (table === "closet_items" && row.purchase_record_id) {
    const purchase = tables.purchase_records.find((existing) => existing.id === row.purchase_record_id && existing.user_id === userId);
    if (!purchase) throw new Error("purchase_not_found");
  }
}

function publicRow(row) {
  const copy = { ...row };
  delete copy.user_id;
  return copy;
}

function readBody(request) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    request.on("data", (chunk) => chunks.push(chunk));
    request.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    request.on("error", reject);
  });
}

function send(response, status, payload, prefer = "") {
  if (payload === null && prefer.includes("return=minimal")) {
    response.writeHead(status, { "content-type": "application/json" });
    response.end();
    return;
  }
  const body = JSON.stringify(payload);
  response.writeHead(status, { "content-type": "application/json", "content-length": Buffer.byteLength(body) });
  response.end(body);
}
