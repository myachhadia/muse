import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { PGlite } from "@electric-sql/pglite";

const migration = readFileSync(new URL("../../supabase/migrations/20261120120000_init_user_state.sql", import.meta.url), "utf8");
const recommendations = readFileSync(new URL("../../supabase/migrations/20261120143000_bot_recommendations.sql", import.meta.url), "utf8");
const dailyCaps = readFileSync(new URL("../../supabase/migrations/20261122120000_daily_caps.sql", import.meta.url), "utf8");
const dailyCapsGenerous = readFileSync(new URL("../../supabase/migrations/20261123050000_daily_caps_generous.sql", import.meta.url), "utf8");
const boundedReads = readFileSync(new URL("../../supabase/migrations/20261123070000_bounded_reads.sql", import.meta.url), "utf8");
const platformDaily = readFileSync(new URL("../../supabase/migrations/20261123080000_platform_daily.sql", import.meta.url), "utf8");
const feedbackReads = readFileSync(new URL("../../supabase/migrations/20261122200000_feedback_reads.sql", import.meta.url), "utf8");
const imageUrls = readFileSync(new URL("../../supabase/migrations/20261122210000_item_image_urls.sql", import.meta.url), "utf8");
const feedbackContext = readFileSync(new URL("../../supabase/migrations/20261122230000_feedback_context.sql", import.meta.url), "utf8");
const itemSubcategory = readFileSync(new URL("../../supabase/migrations/20261122240000_item_subcategory.sql", import.meta.url), "utf8");
const itemAvailability = readFileSync(new URL("../../supabase/migrations/20261125020000_item_availability.sql", import.meta.url), "utf8");
const multiAgent = readFileSync(new URL("../../supabase/migrations/20261125040000_multi_agent.sql", import.meta.url), "utf8");
const agentSignals = readFileSync(new URL("../../supabase/migrations/20261125120000_agent_signals.sql", import.meta.url), "utf8");
const accountSettings = readFileSync(new URL("../../supabase/migrations/20261125143000_account_settings.sql", import.meta.url), "utf8");
const USER_A = "11111111-1111-4111-8111-111111111111";
const USER_B = "22222222-2222-4222-8222-222222222222";
const tables = ["profiles", "brands", "styles", "items", "saves", "dismissals", "purchase_records", "closet_items"];

describe("migration text", () => {
  it("enables forced row level security for every user table", () => {
    for (const table of tables) {
      assert.match(migration, new RegExp(`alter table public\\.${table} enable row level security`));
      assert.match(migration, new RegExp(`alter table public\\.${table} force row level security`));
      assert.match(migration, new RegExp(`create policy ${table}_owner on public\\.${table}[\\s\\S]*for all to authenticated[\\s\\S]*using \\(user_id = auth\\.uid\\(\\)\\)[\\s\\S]*with check \\(user_id = auth\\.uid\\(\\)\\)`));
    }
    assert.doesNotMatch(migration, /using\s*\(\s*true\s*\)/i);
    assert.doesNotMatch(migration, /service_role|SUPABASE_SERVICE_ROLE|payment_intent/);
    assert.match(recommendations, /alter table public\.feedback_events enable row level security/);
    assert.match(recommendations, /alter table public\.feedback_events force row level security/);
    assert.match(recommendations, /create policy feedback_events_owner on public\.feedback_events[\s\S]*using \(user_id = auth\.uid\(\)\)[\s\S]*with check \(user_id = auth\.uid\(\)\)/);
    assert.doesNotMatch(recommendations, /service_role|SUPABASE_SERVICE_ROLE|payment_intent|stripe/i);
    assert.doesNotMatch(recommendations, /using\s*\(\s*true\s*\)/i);
    assert.match(dailyCaps, /alter table public\.usage_daily enable row level security/);
    assert.match(dailyCaps, /alter table public\.usage_daily force row level security/);
    assert.match(dailyCaps, /create policy usage_daily_owner on public\.usage_daily[\s\S]*using \(user_id = auth\.uid\(\)\)[\s\S]*with check \(user_id = auth\.uid\(\)\)/);
    assert.match(dailyCaps, /v_calls \+ p_tool_calls > 500/);
    assert.match(dailyCaps, /v_items \+ p_recommendation_items > 100/);
    assert.match(dailyCapsGenerous, /drop constraint if exists usage_daily_calls_range/);
    assert.match(dailyCapsGenerous, /v_calls \+ p_tool_calls > 250/);
    assert.match(dailyCapsGenerous, /v_items \+ p_recommendation_items > 40/);
    assert.match(dailyCapsGenerous, /alter table public\.scan_requests enable row level security/);
    assert.match(dailyCapsGenerous, /alter table public\.scan_requests force row level security/);
    assert.match(dailyCapsGenerous, /create policy scan_requests_owner on public\.scan_requests[\s\S]*using \(user_id = auth\.uid\(\)\)[\s\S]*with check \(user_id = auth\.uid\(\)\)/);
    assert.match(dailyCapsGenerous, /alter table public\.scan_webhooks enable row level security/);
    assert.match(dailyCapsGenerous, /alter table public\.scan_webhooks force row level security/);
    assert.match(dailyCapsGenerous, /create policy scan_webhooks_owner on public\.scan_webhooks[\s\S]*using \(user_id = auth\.uid\(\)\)[\s\S]*with check \(user_id = auth\.uid\(\)\)/);
    assert.match(dailyCapsGenerous, /key_ciphertext/);
    assert.doesNotMatch(dailyCapsGenerous, /service_role|SUPABASE_SERVICE_ROLE|payment_intent|stripe/i);
    assert.match(boundedReads, /create table if not exists public\.usage_daily/);
    assert.match(boundedReads, /p_call_limit integer/);
    assert.match(boundedReads, /p_item_limit > 60/);
    assert.match(boundedReads, /tool_calls between 0 and 2000/);
    assert.match(boundedReads, /recommendation_items between 0 and 60/);
    assert.doesNotMatch(boundedReads, /service_role|SUPABASE_SERVICE_ROLE|payment_intent|stripe/i);
    assert.match(platformDaily, /create table if not exists public\.platform_daily/);
    assert.match(platformDaily, /security definer/i);
    assert.match(platformDaily, /v_requests \+ p_requests > 70000/);
    assert.match(platformDaily, /v_writes \+ p_kv_writes > 700/);
    assert.match(platformDaily, /using \(false\)/);
    assert.match(platformDaily, /force row level security/);
    assert.doesNotMatch(platformDaily, /service_role|SUPABASE_SERVICE_ROLE|payment_intent|stripe/i);
    assert.doesNotMatch(dailyCaps, /service_role|SUPABASE_SERVICE_ROLE|payment_intent|stripe/i);
    assert.doesNotMatch(dailyCaps, /using\s*\(\s*true\s*\)/i);
    assert.match(feedbackReads, /agent_read_at timestamptz/);
    assert.match(feedbackReads, /alter table public\.learning_batches enable row level security/);
    assert.match(feedbackReads, /alter table public\.learning_batches force row level security/);
    assert.match(feedbackReads, /create policy learning_batches_owner on public\.learning_batches[\s\S]*using \(user_id = auth\.uid\(\)\)[\s\S]*with check \(user_id = auth\.uid\(\)\)/);
    assert.doesNotMatch(feedbackReads, /service_role|SUPABASE_SERVICE_ROLE|payment_intent|stripe/i);
    assert.match(imageUrls, /add column image_urls text\[\]/);
    assert.match(imageUrls, /items_image_urls_https/);
    assert.match(imageUrls, /create function public\.valid_image_urls\(urls text\[\]\)/);
    assert.match(imageUrls, /language sql\s+immutable/i);
    assert.match(imageUrls, /set search_path = ''/);
    assert.match(imageUrls, /check \(public\.valid_image_urls\(image_urls\)\)/);
    assert.doesNotMatch(imageUrls, /check \([\s\S]*\bselect\b/i);
    assert.doesNotMatch(imageUrls, /enable row level security|service_role|SUPABASE_SERVICE_ROLE|payment_intent/i);
    assert.match(feedbackContext, /alter column item_id drop not null/);
    assert.match(feedbackContext, /action = 'context' and item_id is null/);
    assert.match(feedbackContext, /new\.item_id is null/);
    assert.doesNotMatch(feedbackContext, /service_role|SUPABASE_SERVICE_ROLE|payment_intent/i);
    assert.match(itemSubcategory, /add column subcategory text/);
    assert.match(itemSubcategory, /items_subcategory_len/);
    assert.match(itemSubcategory, /char_length\(btrim\(subcategory\)\) between 1 and 80/);
    assert.doesNotMatch(itemSubcategory, /service_role|SUPABASE_SERVICE_ROLE|payment_intent|create type/i);
    assert.match(itemAvailability, /add column if not exists available_size text check \(available_size is null or char_length\(available_size\) <= 40\)/);
    assert.match(itemAvailability, /add column if not exists available_color text check \(available_color is null or char_length\(available_color\) <= 80\)/);
    assert.match(itemAvailability, /add column if not exists availability_confirmed_at timestamptz/);
    assert.doesNotMatch(itemAvailability, /service_role|SUPABASE_SERVICE_ROLE|payment_intent|create type/i);
    assert.match(multiAgent, /add column if not exists agent_client_id text/);
    assert.match(multiAgent, /add column if not exists agent_name text/);
    assert.match(multiAgent, /items_agent_client_id_len/);
    assert.match(multiAgent, /char_length\(agent_client_id\) between 1 and 200/);
    assert.match(multiAgent, /items_agent_name_len/);
    assert.match(multiAgent, /char_length\(agent_name\) between 1 and 120/);
    assert.match(multiAgent, /create table if not exists public\.feedback_agent_reads/);
    assert.match(multiAgent, /primary key \(user_id, event_id, client_id\)/);
    assert.match(multiAgent, /char_length\(client_id\) between 1 and 200/);
    assert.match(multiAgent, /create index if not exists feedback_agent_reads_user_client_idx/);
    assert.match(multiAgent, /execute function public\.assign_user_id\(\)/);
    assert.match(multiAgent, /execute function public\.lock_user_id\(\)/);
    assert.match(multiAgent, /alter table public\.feedback_agent_reads enable row level security/);
    assert.match(multiAgent, /alter table public\.feedback_agent_reads force row level security/);
    assert.match(multiAgent, /create policy feedback_agent_reads_owner on public\.feedback_agent_reads[\s\S]*for all to authenticated[\s\S]*using \(user_id = auth\.uid\(\)\)[\s\S]*with check \(user_id = auth\.uid\(\)\)/);
    assert.match(multiAgent, /revoke all on public\.feedback_agent_reads from anon, public/);
    assert.match(multiAgent, /grant select, insert, delete on public\.feedback_agent_reads to authenticated/);
    assert.doesNotMatch(multiAgent, /service_role|SUPABASE_SERVICE_ROLE|payment_intent|stripe/i);
    assert.doesNotMatch(multiAgent, /grant [^;]* to anon/i);
    assert.match(agentSignals, /create table if not exists public\.agent_connections/);
    assert.match(agentSignals, /create table if not exists public\.agent_signals/);
    assert.match(agentSignals, /primary key \(user_id, grant_id\)/);
    assert.match(agentSignals, /char_length\(label\) between 1 and 40/);
    assert.match(agentSignals, /create index if not exists agent_signals_user_grant_created_idx/);
    assert.match(agentSignals, /offset 20/);
    assert.match(agentSignals, /key not in \('tool', 'has_image', 'item_id'\)/);
    assert.match(agentSignals, /alter table public\.agent_connections enable row level security/);
    assert.match(agentSignals, /alter table public\.agent_connections force row level security/);
    assert.match(agentSignals, /alter table public\.agent_signals enable row level security/);
    assert.match(agentSignals, /alter table public\.agent_signals force row level security/);
    assert.match(agentSignals, /create policy agent_connections_owner on public\.agent_connections[\s\S]*for all to authenticated[\s\S]*using \(user_id = auth\.uid\(\)\)[\s\S]*with check \(user_id = auth\.uid\(\)\)/);
    assert.match(agentSignals, /create policy agent_signals_owner on public\.agent_signals[\s\S]*for all to authenticated[\s\S]*using \(user_id = auth\.uid\(\)\)[\s\S]*with check \(user_id = auth\.uid\(\)\)/);
    assert.match(agentSignals, /revoke all on public\.agent_connections from anon, public/);
    assert.match(agentSignals, /revoke all on public\.agent_signals from anon, public/);
    const revokeDelete = agentSignals.indexOf("revoke delete on public.agent_connections from authenticated;");
    const grantConnections = agentSignals.indexOf("grant select, insert, update on public.agent_connections to authenticated;");
    assert.equal(revokeDelete >= 0 && grantConnections > revokeDelete, true);
    assert.match(agentSignals, /has_image is true only when/);
    assert.doesNotMatch(agentSignals, /service_role|SUPABASE_SERVICE_ROLE|sb_secret|payment_intent|stripe/i);
    assert.doesNotMatch(agentSignals, /grant [^;]* to anon/i);
    assert.match(accountSettings, /create table if not exists public\.account_settings/);
    assert.match(accountSettings, /alter table public\.account_settings force row level security/);
    assert.match(accountSettings, /create policy account_settings_owner on public\.account_settings[\s\S]*using \(user_id = auth\.uid\(\)\)[\s\S]*with check \(user_id = auth\.uid\(\)\)/);
    assert.match(accountSettings, /revoke delete on public\.account_settings from authenticated/);
    assert.match(accountSettings, /security invoker/i);
    assert.match(accountSettings, /add column if not exists agent_grant_id/);
    assert.match(accountSettings, /add column if not exists paused_at/);
    assert.match(accountSettings, /add column if not exists settings jsonb/);
    assert.doesNotMatch(accountSettings, /service_role|SUPABASE_SERVICE_ROLE|sb_secret|payment_intent|stripe/i);
    assert.doesNotMatch(accountSettings, /grant [^;]* to anon/i);
    for (const match of migration.matchAll(/create table public\.\w+ \(([\s\S]*?)\n\);/g)) {
      assert.doesNotMatch(match[1] ?? "", /\bstock\b|\brating\b|\breviews?\b|\bstripe\b|\bpayment_/i);
    }
  });
});

describe("row level security in postgres", () => {
  it("hides rows, overwrites a forged user id, and refuses anonymous access", async () => {
    const db = new PGlite();
    await db.exec(`
      create schema if not exists auth;
      create table auth.users (id uuid primary key);
      create function auth.uid() returns uuid
      language sql stable
      as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
      create role anon nologin;
      create role authenticated nologin;
    `);
    await db.exec(migration);
    await db.exec(recommendations);
    await db.exec(`
      grant authenticated to current_user;
      grant anon to current_user;
      grant usage on schema auth to authenticated, anon;
      grant execute on function auth.uid() to authenticated, anon;
      insert into auth.users (id) values ('${USER_A}'), ('${USER_B}');
    `);

    await asUser(db, USER_A, `insert into public.brands (user_id, name) values ('${USER_B}', 'Vuori')`);
    const own = await asUser(db, USER_A, "select user_id::text, name from public.brands");
    assert.deepEqual(own, [{ user_id: USER_A, name: "Vuori" }]);
    const hidden = await asUser(db, USER_B, "select name from public.brands");
    assert.deepEqual(hidden, []);
    await asUser(db, USER_B, "delete from public.brands");
    const kept = await asUser(db, USER_A, "select name from public.brands");
    assert.deepEqual(kept, [{ name: "Vuori" }]);

    await asUser(db, USER_A, `insert into public.items (url, title) values ('https://shop.example/tee', 'Tee')`);
    const price = await asUser(db, USER_A, "select price_amount, price_currency from public.items");
    assert.deepEqual(price, [{ price_amount: null, price_currency: null }]);
    await assert.rejects(() => asUser(db, USER_A, "insert into public.items (url, title, price_amount) values ('https://shop.example/bad', 'Bad', 10)"));

    await asUser(
      db,
      USER_A,
      `insert into public.items (url, title, source, category, why_picked, recommendation_source)
       values ('https://shop.example/rec', 'Cobalt tee', 'bot', 'Tops', 'The color', 'nightly')`,
    );
    const rec = await asUser(db, USER_A, "select id::text, source from public.items where source = 'bot'");
    assert.equal(rec[0]?.source, "bot");
    const hiddenRec = await asUser(db, USER_B, "select id from public.items where source = 'bot'");
    assert.deepEqual(hiddenRec, []);
    await asUser(
      db,
      USER_A,
      `insert into public.feedback_events (item_id, action, reason, note, reason_chips)
       values ('${String(rec[0]?.id)}', 'dismiss', 'Too expensive', 'Not this one', array['Too expensive'])`,
    );
    const ownEvents = await asUser(db, USER_A, "select action, reason from public.feedback_events");
    assert.deepEqual(ownEvents, [{ action: "dismiss", reason: "Too expensive" }]);
    const hiddenEvents = await asUser(db, USER_B, "select action from public.feedback_events");
    assert.deepEqual(hiddenEvents, []);

    await assert.rejects(() => db.exec("set role anon; select * from public.brands"));
    await db.exec("reset role");
    await assert.rejects(() => db.exec("set role anon; select * from public.feedback_events"));
    await db.exec("reset role");
  });

  it("caps each account for the UTC day and keeps the other account's counter", async () => {
    const db = new PGlite();
    await db.exec(`
      create schema if not exists auth;
      create table auth.users (id uuid primary key);
      create function auth.uid() returns uuid
      language sql stable
      as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
      create role anon nologin;
      create role authenticated nologin;
    `);
    await db.exec(migration);
    await db.exec(recommendations);
    await db.exec(dailyCaps);
    await db.exec(dailyCapsGenerous);
    await db.exec(boundedReads);
    await db.exec(`
      grant authenticated to current_user;
      grant anon to current_user;
      grant usage on schema auth to authenticated, anon;
      grant execute on function auth.uid() to authenticated, anon;
      insert into auth.users (id) values ('${USER_A}'), ('${USER_B}');
    `);

    const under = quotaOf((await asUser(db, USER_A, "select public.consume_daily_quota(1, 39) as quota"))[0]);
    assert.equal(under.allowed, true);
    assert.equal(under.tool_calls, 1);
    assert.equal(under.recommendation_items, 39);
    const filled = quotaOf((await asUser(db, USER_A, "select public.consume_daily_quota(1, 1) as quota"))[0]);
    assert.equal(filled.allowed, true);
    assert.equal(filled.recommendation_items, 40);
    const overItems = quotaOf((await asUser(db, USER_A, "select public.consume_daily_quota(1, 1) as quota"))[0]);
    assert.equal(overItems.allowed, false);
    assert.equal(overItems.tool_calls, 2);
    assert.equal(overItems.recommendation_items, 40);

    const other = quotaOf((await asUser(db, USER_B, "select public.consume_daily_quota(250, 0) as quota"))[0]);
    assert.equal(other.allowed, true);
    assert.equal(other.tool_calls, 250);
    assert.equal(other.recommendation_items, 0);
    const overCalls = quotaOf((await asUser(db, USER_B, "select public.consume_daily_quota(1, 0) as quota"))[0]);
    assert.equal(overCalls.allowed, false);
    assert.equal(overCalls.tool_calls, 250);

    const stillA = await asUser(db, USER_A, "select tool_calls, recommendation_items from public.usage_daily");
    assert.deepEqual(stillA, [{ tool_calls: 2, recommendation_items: 40 }]);
    const hidden = await asUser(db, USER_B, "select tool_calls, recommendation_items from public.usage_daily");
    assert.deepEqual(hidden, [{ tool_calls: 250, recommendation_items: 0 }]);
    const paced = quotaOf((await asUser(db, USER_B, "select public.consume_daily_quota(1, 20, 80, 60) as quota"))[0]);
    assert.equal(paced.allowed, false);
    assert.equal(paced.tool_calls, 250);
    const roomy = quotaOf((await asUser(db, USER_A, "select public.consume_daily_quota(1, 20, 80, 60) as quota"))[0]);
    assert.equal(roomy.allowed, true);
    assert.equal(roomy.recommendation_items, 60);
    const overPaced = quotaOf((await asUser(db, USER_A, "select public.consume_daily_quota(1, 1, 80, 60) as quota"))[0]);
    assert.equal(overPaced.allowed, false);
    assert.equal(overPaced.recommendation_items, 60);
    await assert.rejects(() => asUser(db, USER_A, "update public.usage_daily set tool_calls = 0"));
    await assert.rejects(() => db.exec("set role anon; select public.consume_daily_quota(1, 0)"));
    await db.exec("reset role");

    await asUser(
      db,
      USER_A,
      `insert into public.scan_requests (count, category, note, stores) values (5, 'Dresses', 'A blue knit', array['Vuori'])`,
    );
    const ownScan = await asUser(db, USER_A, "select count, category, note from public.scan_requests");
    assert.deepEqual(ownScan, [{ count: 5, category: "Dresses", note: "A blue knit" }]);
    assert.deepEqual(await asUser(db, USER_B, "select count from public.scan_requests"), []);
    await asUser(
      db,
      USER_A,
      `insert into public.scan_webhooks (webhook_url, key_ciphertext, key_iv)
       values ('https://api2.cursor.sh/automations/webhook/abc', 'ciphertext-value-0123456789', 'iv-value-0123')`,
    );
    assert.deepEqual(await asUser(db, USER_A, "select webhook_url from public.scan_webhooks"), [
      { webhook_url: "https://api2.cursor.sh/automations/webhook/abc" },
    ]);
    assert.deepEqual(await asUser(db, USER_B, "select webhook_url, key_ciphertext from public.scan_webhooks"), []);
    await assert.rejects(() => db.exec("set role anon; select * from public.scan_webhooks"));
    await db.exec("reset role");
  });
});

describe("multi-agent reads", () => {
  it("is idempotent, owner-only, and rejects a client id that is too long", async () => {
    const db = new PGlite();
    await db.exec(`
      create schema if not exists auth;
      create table auth.users (id uuid primary key);
      create function auth.uid() returns uuid
      language sql stable
      as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
      create role anon nologin;
      create role authenticated nologin;
    `);
    await db.exec(migration);
    await db.exec(recommendations);
    await db.exec(`
      grant authenticated to current_user;
      grant anon to current_user;
      grant usage on schema auth to authenticated, anon;
      grant execute on function auth.uid() to authenticated, anon;
      insert into auth.users (id) values ('${USER_A}'), ('${USER_B}');
    `);
    await db.exec(multiAgent);
    await db.exec(multiAgent);

    await asUser(
      db,
      USER_A,
      `insert into public.items (url, title, source, category, why_picked, recommendation_source, agent_client_id, agent_name)
       values ('https://shop.example/rec', 'Cobalt tee', 'bot', 'Tops', 'The color', 'nightly', 'https://grok.example/oauth/client', 'Grok Bot')`,
    );
    const stamped = await asUser(db, USER_A, "select agent_client_id, agent_name from public.items");
    assert.deepEqual(stamped, [{ agent_client_id: "https://grok.example/oauth/client", agent_name: "Grok Bot" }]);
    await assert.rejects(() => asUser(
      db,
      USER_A,
      `insert into public.items (url, title, source, agent_client_id)
       values ('https://shop.example/long', 'Long', 'bot', '${"a".repeat(201)}')`,
    ));
    await assert.rejects(() => asUser(
      db,
      USER_A,
      `insert into public.items (url, title, source, agent_name)
       values ('https://shop.example/name', 'Name', 'bot', '${"n".repeat(121)}')`,
    ));

    const item = await asUser(db, USER_A, "select id::text as id from public.items");
    await asUser(
      db,
      USER_A,
      `insert into public.feedback_events (item_id, action, reason, note, reason_chips)
       values ('${String(item[0]?.id)}', 'save', '', '', array[]::text[])`,
    );
    const event = await asUser(db, USER_A, "select id::text as id from public.feedback_events");
    const eventId = String(event[0]?.id);
    await asUser(
      db,
      USER_A,
      `insert into public.feedback_agent_reads (user_id, event_id, client_id)
       values ('${USER_B}', '${eventId}', 'https://grok.example/oauth/client')`,
    );
    const ownRead = await asUser(db, USER_A, "select user_id::text, client_id from public.feedback_agent_reads");
    assert.deepEqual(ownRead, [{ user_id: USER_A, client_id: "https://grok.example/oauth/client" }]);
    assert.deepEqual(await asUser(db, USER_B, "select client_id from public.feedback_agent_reads"), []);
    await assert.rejects(() => asUser(
      db,
      USER_B,
      `insert into public.feedback_agent_reads (event_id, client_id) values ('${eventId}', 'https://claude.example/oauth/client')`,
    ));
    await assert.rejects(() => db.exec("set role anon; select * from public.feedback_agent_reads"));
    await db.exec("reset role");
  });
});

describe("platform daily ceiling", () => {
  it("creates its own table and only lets an authenticated user increment today", async () => {
    const db = new PGlite();
    await db.exec(`
      create schema if not exists auth;
      create table auth.users (id uuid primary key);
      create function auth.uid() returns uuid
      language sql stable
      as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
      create role anon nologin;
      create role authenticated nologin;
    `);
    await db.exec("alter role current_user bypassrls");
    await db.exec(platformDaily);
    await db.exec(`
      grant authenticated to current_user;
      grant anon to current_user;
      grant usage on schema auth to authenticated, anon;
      grant execute on function auth.uid() to authenticated, anon;
      insert into auth.users (id) values ('${USER_A}'), ('${USER_B}');
    `);
    const first = platformOf((await asUser(db, USER_A, "select public.consume_platform_quota(1, 0) as quota"))[0]);
    assert.equal(first.allowed, true);
    assert.equal(first.worker_requests, 1);
    assert.equal(first.kv_writes, 0);
    const second = platformOf((await asUser(db, USER_B, "select public.consume_platform_quota(0, 1) as quota"))[0]);
    assert.equal(second.allowed, true);
    assert.equal(second.worker_requests, 1);
    assert.equal(second.kv_writes, 1);
    await assert.rejects(() => asUser(db, USER_A, "select * from public.platform_daily"));
    await assert.rejects(() => asUser(db, USER_A, "update public.platform_daily set worker_requests = 0"));
    await assert.rejects(() => db.exec("set role anon; select public.consume_platform_quota(1, 0)"));
    await db.exec("reset role");
    await db.exec(`
      update public.platform_daily
      set worker_requests = 70000
      where day = (current_timestamp at time zone 'utc')::date
    `);
    const full = platformOf((await asUser(db, USER_A, "select public.consume_platform_quota(1, 0) as quota"))[0]);
    assert.equal(full.allowed, false);
    assert.equal(full.worker_requests, 70000);
    await db.exec("reset role");
    const still = await db.query<{ worker_requests: number }>("select worker_requests from public.platform_daily");
    assert.equal(still.rows[0]?.worker_requests, 70000);
  });

  it("lets the bounded-reads file create usage_daily when that table is missing", async () => {
    const db = new PGlite();
    await db.exec(`
      create role anon nologin;
      create role authenticated nologin;
    `);
    await db.exec(boundedReads);
    const tables = await db.query<{ name: string }>(
      "select table_name as name from information_schema.tables where table_schema = 'public' and table_name = 'usage_daily'",
    );
    assert.equal(tables.rows[0]?.name, "usage_daily");
  });
});

describe("agent signals", () => {
  it("keeps the newest 20, overwrites a forged user id, and hides the other account", async () => {
    const db = new PGlite();
    await db.exec(`
      create schema if not exists auth;
      create table auth.users (id uuid primary key);
      create function auth.uid() returns uuid
      language sql stable
      as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
      create role anon nologin;
      create role authenticated nologin;
    `);
    await db.exec(migration);
    await db.exec(agentSignals);
    await db.exec(`
      grant authenticated to current_user;
      grant anon to current_user;
      grant usage on schema auth to authenticated, anon;
      grant execute on function auth.uid() to authenticated, anon;
      insert into auth.users (id) values ('${USER_A}'), ('${USER_B}');
    `);

    await asUser(
      db,
      USER_A,
      `insert into public.agent_connections (user_id, grant_id, client_id, agent_name, agent_type)
       values ('${USER_B}', 'grant-a', 'https://chatgpt.example/client', 'ChatGPT', 'ChatGPT')`,
    );
    const owned = await asUser(db, USER_A, "select user_id::text, grant_id from public.agent_connections");
    assert.deepEqual(owned, [{ user_id: USER_A, grant_id: "grant-a" }]);
    assert.deepEqual(await asUser(db, USER_B, "select grant_id from public.agent_connections"), []);
    await assert.rejects(() => asUser(
      db,
      USER_A,
      `insert into public.agent_connections (grant_id, client_id, agent_name, agent_type, label)
       values ('grant-long', 'https://chatgpt.example/client', 'ChatGPT', 'ChatGPT', '${"x".repeat(41)}')`,
    ));

    for (let i = 0; i < 21; i += 1) {
      await asUser(
        db,
        USER_A,
        `select public.record_agent_signal(
          'grant-a',
          'https://chatgpt.example/client',
          'ChatGPT',
          'ChatGPT',
          'write_ok',
          '{"tool":"add_recommendations","has_image":true}'::jsonb
        )`,
      );
    }
    const counted = await asUser(db, USER_A, "select count(*)::int as n, max(write_count) as writes, max(image_write_count) as images from public.agent_signals s join public.agent_connections c using (user_id, grant_id) where c.grant_id = 'grant-a'");
    assert.equal(counted[0]?.n, 20);
    assert.equal(Number(counted[0]?.writes), 21);
    assert.equal(Number(counted[0]?.images), 21);
    await assert.rejects(() => asUser(
      db,
      USER_A,
      `select public.record_agent_signal('grant-a', 'https://chatgpt.example/client', 'ChatGPT', 'ChatGPT', 'write_ok', '{"token":"secret"}'::jsonb)`,
    ));
    assert.deepEqual(await asUser(db, USER_B, "select id from public.agent_signals"), []);
    await db.exec("reset role");
    await db.exec("grant delete on public.agent_connections to authenticated");
    const granted = await db.query<{ can_delete: boolean }>(
      "select has_table_privilege('authenticated', 'public.agent_connections', 'DELETE') as can_delete",
    );
    assert.equal(granted.rows[0]?.can_delete, true);
    await db.exec(agentSignals);
    const revoked = await db.query<{ can_delete: boolean }>(
      "select has_table_privilege('authenticated', 'public.agent_connections', 'DELETE') as can_delete",
    );
    assert.equal(revoked.rows[0]?.can_delete, false);
    await assert.rejects(() => db.exec("set role anon; select * from public.agent_signals"));
    await db.exec("reset role");

    await db.exec(accountSettings);
    await asUser(db, USER_A, "insert into public.account_settings (weekly_budget, currency) values (24, 'USD')");
    const ownSettings = await asUser(db, USER_A, "select weekly_budget, currency from public.account_settings");
    assert.deepEqual(ownSettings, [{ weekly_budget: 24, currency: "USD" }]);
    assert.deepEqual(await asUser(db, USER_B, "select weekly_budget from public.account_settings"), []);
    await asUser(db, USER_B, "update public.account_settings set weekly_budget = 1");
    const unchanged = await asUser(db, USER_A, "select weekly_budget from public.account_settings");
    assert.deepEqual(unchanged, [{ weekly_budget: 24 }]);
    await asUser(
      db,
      USER_A,
      `update public.agent_connections set settings = '{"picks_per_run":3}'::jsonb, paused_at = now() where grant_id = 'grant-a'`,
    );
    const ownConnection = await asUser(db, USER_A, "select settings->>'picks_per_run' as picks, paused_at is not null as paused from public.agent_connections where grant_id = 'grant-a'");
    assert.equal(ownConnection[0]?.picks, "3");
    assert.equal(ownConnection[0]?.paused, true);
    assert.deepEqual(await asUser(db, USER_B, "select settings from public.agent_connections"), []);
    await asUser(db, USER_B, "update public.agent_connections set paused_at = null");
    const stillPaused = await asUser(db, USER_A, "select paused_at is not null as paused from public.agent_connections where grant_id = 'grant-a'");
    assert.equal(stillPaused[0]?.paused, true);
    await db.exec("reset role");
    const canDeleteSettings = await db.query<{ can_delete: boolean }>(
      "select has_table_privilege('authenticated', 'public.account_settings', 'DELETE') as can_delete",
    );
    assert.equal(canDeleteSettings.rows[0]?.can_delete, false);
  });
});

function platformOf(row: Record<string, unknown> | undefined): { allowed: boolean; worker_requests: number; kv_writes: number } {
  const value = row?.quota;
  const parsed = typeof value === "string" ? JSON.parse(value) : value;
  return parsed as { allowed: boolean; worker_requests: number; kv_writes: number };
}

function quotaOf(row: Record<string, unknown> | undefined): { allowed: boolean; tool_calls: number; recommendation_items: number } {
  const value = row?.quota;
  const parsed = typeof value === "string" ? JSON.parse(value) : value;
  return parsed as { allowed: boolean; tool_calls: number; recommendation_items: number };
}

async function asUser(db: PGlite, userId: string, sql: string): Promise<Record<string, unknown>[]> {
  await db.exec(`select set_config('request.jwt.claim.sub', '${userId}', false); set role authenticated;`);
  try {
    const result = await db.query(sql);
    return result.rows as Record<string, unknown>[];
  } finally {
    await db.exec("reset role");
  }
}
