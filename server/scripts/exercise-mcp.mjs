/**
 * Signs in two fixture users through the local Worker and calls Muse tools.
 * Starts a loopback Supabase stand-in. Does not deploy or use real keys.
 */
import { createHash, randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const workerOrigin = "http://127.0.0.1:8787";
const resource = `${workerOrigin}/mcp`;
const mockOrigin = "http://127.0.0.1:5499";
const redirectUri = "http://127.0.0.1:9876/callback";
const transcript = [];

async function main() {
const mock = spawn(process.execPath, ["scripts/mock-supabase.mjs"], {
  cwd: new URL("..", import.meta.url).pathname,
  stdio: ["ignore", "pipe", "pipe"],
});
mock.stderr.on("data", (chunk) => process.stderr.write(chunk));
try {
  await waitFor(`${mockOrigin}/health`);
  writeDevVars();
  note("production config unauthenticated /mcp");
  await withWrangler("wrangler.jsonc", async () => {
    const response = await fetch(resource, { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream" }, body: "{}" });
    const challenge = response.headers.get("www-authenticate") ?? "";
    note(`status ${response.status}; challenge mentions resource metadata: ${challenge.includes("resource_metadata")}`);
    if (response.status !== 401) throw new Error(`expected 401, got ${response.status}`);
  });
  note("exercise config oauth and tools");
  await withWrangler("wrangler.exercise.jsonc", exercise);
  console.log(transcript.join("\n"));
} finally {
  mock.kill("SIGTERM");
  rmSync(new URL("../.dev.vars", import.meta.url), { force: true });
}
}

main();

async function exercise() {
  const client = await postJson(`${workerOrigin}/oauth/register`, {
    client_name: "muse-exercise",
    redirect_uris: [redirectUri],
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    token_endpoint_auth_method: "none",
  });
  note(`registered client ${client.status}`);
  if (client.status !== 201 && client.status !== 200) throw new Error(`registration failed ${client.status}`);
  const alice = await connect(client.body.client_id, "a@example.com");
  const saved = await callTool(alice, "save_item", { url: "https://shop.example/tee", title: "Cobalt tee", brand_name: "Vuori" });
  note(`save_item price=${JSON.stringify(saved.item.price)} source=${saved.item.source}`);
  if (saved.item.price !== null || saved.saved !== true) throw new Error("save did not keep the price unknown");
  await callTool(alice, "update_taste_summary", { summary: "cobalt and mock necks" });
  await callTool(alice, "add_brand", { name: "Vuori" });
  const storefront = await callTool(alice, "get_storefront", {});
  const first = storefront.items[0];
  note(`storefront count=${storefront.items.length} stock=${first?.stock} buyable=${JSON.stringify(first?.buyable)}`);
  if (first?.stock !== null || first?.reviews !== null || first?.buyable?.ok !== false) throw new Error("storefront invented availability");
  const purchase = await callTool(alice, "record_purchase", { item_id: saved.item.id, note: "Approved on the retailer site" });
  note(`record_purchase order_placed=${purchase.order_placed} payment_captured=${purchase.payment_captured}`);
  if (purchase.order_placed !== false || purchase.payment_captured !== false || purchase.kind !== "approval") {
    throw new Error("purchase record looked like an order");
  }
  await callTool(alice, "add_closet_item", { title: "Cobalt tee", item_id: saved.item.id, purchase_record_id: purchase.id });
  const closet = await callTool(alice, "list_closet_items", {});
  if (closet.items.length !== 1) throw new Error("closet missing the added item");
  const bob = await connect(client.body.client_id, "b@example.com");
  const bobStore = await callTool(bob, "get_storefront", {});
  const bobSaved = await callTool(bob, "list_saved", {});
  note(`second user storefront=${bobStore.items.length} saved=${bobSaved.items.length}`);
  if (bobStore.items.length !== 0 || bobSaved.items.length !== 0) throw new Error("second user saw the first user's items");
  const listed = await rpc(alice, "tools/list", {});
  const names = listed.result.tools.map((tool) => tool.name).sort();
  note(`tools ${names.join(",")}`);
  for (const name of ["get_taste_summary", "save_item", "record_purchase", "add_closet_item", "get_storefront"]) {
    if (!names.includes(name)) throw new Error(`missing tool ${name}`);
  }
}

async function connect(clientId, email) {
  const jar = new Jar();
  const verifier = Buffer.from(randomBytes(32)).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const state = Buffer.from(randomBytes(16)).toString("base64url");
  const authorize = new URL("/authorize", workerOrigin);
  authorize.searchParams.set("response_type", "code");
  authorize.searchParams.set("client_id", clientId);
  authorize.searchParams.set("redirect_uri", redirectUri);
  authorize.searchParams.set("code_challenge", challenge);
  authorize.searchParams.set("code_challenge_method", "S256");
  authorize.searchParams.set("scope", "muse:read muse:write");
  authorize.searchParams.set("resource", resource);
  authorize.searchParams.set("state", state);
  const consent = await fetch(authorize, { redirect: "manual" });
  jar.store(consent);
  const consentHtml = await consent.text();
  note(`${email} consent ${consent.status}`);
  if (!consentHtml.includes("does not place an order")) throw new Error("consent page omitted the purchase boundary");
  const handle = /name="handle" value="([^"]+)"/.exec(consentHtml)?.[1];
  if (!handle) throw new Error("consent page had no handle");
  const approved = await fetch(`${workerOrigin}/authorize`, {
    method: "POST",
    redirect: "manual",
    headers: { "content-type": "application/x-www-form-urlencoded", cookie: jar.header() },
    body: new URLSearchParams({ handle, decision: "approve", scope: "muse:write" }),
  });
  jar.store(approved);
  const approvedHtml = await approved.text();
  const loginUrl = /<a href="([^"]+)">Continue to sign in<\/a>/.exec(approvedHtml)?.[1]?.replaceAll("&amp;", "&");
  note(`${email} approve ${approved.status}`);
  if (approved.status !== 200 || !loginUrl) throw new Error("approval did not continue to sign-in");
  const login = await fetch(new URL(loginUrl, workerOrigin), { headers: { cookie: jar.header() } });
  jar.store(login);
  const loginHtml = await login.text();
  if (loginHtml.includes('name="password"')) throw new Error("login form would submit the password to the worker");
  if (!loginHtml.includes("does not store")) throw new Error("login page did not say the password is not stored");
  const upstreamState = new URL(loginUrl, workerOrigin).searchParams.get("state");
  const tokenResponse = await fetch(`${mockOrigin}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", apikey: "local-exercise-anon-key" },
    body: new URLSearchParams({ grant_type: "password", email, password: "local-exercise" }),
  });
  const issued = await tokenResponse.json();
  if (!issued.access_token) throw new Error(`mock sign-in failed ${tokenResponse.status}`);
  const callback = await fetch(`${workerOrigin}/callback?state=${encodeURIComponent(upstreamState ?? "")}`, {
    method: "POST",
    redirect: "manual",
    headers: { "content-type": "application/x-www-form-urlencoded", cookie: jar.header() },
    body: new URLSearchParams({ access_token: issued.access_token, refresh_token: issued.refresh_token }),
  });
  note(`${email} callback ${callback.status}`);
  const location = callback.headers.get("location") ?? "";
  const code = new URL(location).searchParams.get("code");
  if (!code) throw new Error(`callback did not return a code (${callback.status})`);
  const token = await fetch(`${workerOrigin}/oauth/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri,
      client_id: clientId,
      code_verifier: verifier,
      resource,
    }),
  });
  const access = await token.json();
  note(`${email} token ${token.status}`);
  if (!access.access_token) throw new Error("token exchange failed");
  const initialized = await rpc(access.access_token, "initialize", {
    protocolVersion: "2025-11-25",
    capabilities: {},
    clientInfo: { name: "muse-exercise", version: "0.0.1" },
  });
  note(`${email} initialize ${initialized.result?.serverInfo?.name ?? "missing"}`);
  await rpc(access.access_token, "notifications/initialized", undefined, { notification: true });
  return access.access_token;
}

async function callTool(token, name, args) {
  const message = await rpc(token, "tools/call", { name, arguments: args });
  if (message.error || message.result?.isError) throw new Error(`${name} failed ${JSON.stringify(message.error ?? message.result)}`);
  const text = message.result?.content?.[0]?.text ?? "{}";
  if (text.includes("eyJ") || text.includes("local-exercise-anon-key")) throw new Error(`${name} leaked a credential`);
  return JSON.parse(text);
}

let rpcId = 1;
async function rpc(token, method, params, options = {}) {
  const body = { jsonrpc: "2.0", method, params };
  if (!options.notification) body.id = rpcId++;
  const response = await fetch(resource, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
    },
    body: JSON.stringify(body),
  });
  if (options.notification) {
    note(`${method} ${response.status}`);
    return { status: response.status };
  }
  const message = await readMcp(response);
  if (response.status !== 200) throw new Error(`${method} HTTP ${response.status}`);
  return message;
}

async function readMcp(response) {
  const text = await response.text();
  const payload = (response.headers.get("content-type") ?? "").includes("text/event-stream")
    ? text.split("\n").filter((line) => line.startsWith("data:")).map((line) => line.slice(5).trim()).join("\n")
    : text;
  return JSON.parse(payload);
}

async function postJson(url, body) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

function writeDevVars() {
  writeFileSync(new URL("../.dev.vars", import.meta.url), `SUPABASE_URL=${mockOrigin}\nSUPABASE_ANON_KEY=local-exercise-anon-key\n`);
}

async function withWrangler(config, fn) {
  const persist = mkdtempSync(join(tmpdir(), "muse-wrangler-"));
  const child = spawn("npx", [
    "wrangler", "dev", "--local", "--ip", "127.0.0.1", "--port", "8787",
    "--inspector-port", "9230", "--show-interactive-dev-session", "false",
    "--persist-to", persist, "--config", config,
  ], {
    cwd: new URL("..", import.meta.url).pathname,
    env: { ...process.env, CI: "1", WRANGLER_SEND_METRICS: "false" },
    detached: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
  let logs = "";
  child.stdout.on("data", (chunk) => { logs += chunk; });
  child.stderr.on("data", (chunk) => { logs += chunk; });
  try {
    await waitForReady(child);
    return await fn();
  } catch (error) {
    console.error(redact(logs).slice(-4000));
    throw error;
  } finally {
    try { process.kill(-child.pid, "SIGTERM"); } catch { child.kill("SIGTERM"); }
    await Promise.race([
      new Promise((resolve) => child.once("exit", resolve)),
      new Promise((resolve) => setTimeout(resolve, 5_000)),
    ]);
    rmSync(persist, { recursive: true, force: true });
  }
}

async function waitForReady(child) {
  const started = Date.now();
  while (Date.now() - started < 40_000) {
    try {
      const response = await fetch(workerOrigin, { signal: AbortSignal.timeout(1_000) });
      if (response.status) return;
    } catch { /* worker still booting */ }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  if (child.exitCode !== null) throw new Error("wrangler exited before it was ready");
  throw new Error("wrangler did not become ready");
}

async function waitFor(url) {
  const started = Date.now();
  while (Date.now() - started < 10_000) {
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch { /* mock still starting */ }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`timed out waiting for ${url}`);
}

class Jar {
  constructor() { this.cookies = new Map(); }
  store(response) {
    for (const line of response.headers.getSetCookie?.() ?? []) {
      const pair = line.split(";")[0] ?? "";
      const index = pair.indexOf("=");
      if (index > 0) this.cookies.set(pair.slice(0, index).trim(), pair.slice(index + 1).trim());
    }
  }
  header() { return [...this.cookies].map(([key, value]) => `${key}=${value}`).join("; "); }
}

function note(line) { transcript.push(redact(line)); }
function redact(value) {
  return value
    .replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, "[jwt]")
    .replace(/Bearer\s+\S+/g, "Bearer [redacted]")
    .replace(/local-exercise-anon-key/g, "[anon-key]");
}
