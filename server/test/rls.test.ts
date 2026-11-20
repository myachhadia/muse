import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { PGlite } from "@electric-sql/pglite";

const migration = readFileSync(new URL("../../supabase/migrations/20261120120000_init_user_state.sql", import.meta.url), "utf8");
const recommendations = readFileSync(new URL("../../supabase/migrations/20261120143000_bot_recommendations.sql", import.meta.url), "utf8");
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
});

async function asUser(db: PGlite, userId: string, sql: string): Promise<Record<string, unknown>[]> {
  await db.exec(`select set_config('request.jwt.claim.sub', '${userId}', false); set role authenticated;`);
  try {
    const result = await db.query(sql);
    return result.rows as Record<string, unknown>[];
  } finally {
    await db.exec("reset role");
  }
}
