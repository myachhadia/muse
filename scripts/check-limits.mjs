import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const limitsPath = join(root, "shared/limits.json");
const migrationPath = join(root, "supabase/migrations/20261125220000_server_side_caps.sql");
const start = "-- BEGIN generated from shared/limits.json";
const end = "-- END generated from shared/limits.json";

const limits = JSON.parse(readFileSync(limitsPath, "utf8"));
const read = limits.read_calls_per_account_per_day;
const write = limits.write_calls_per_account_per_day;
const learn = limits.learn_calls_per_account_per_day;
const userEdit = limits.user_edit_calls_per_account_per_day;
const globalCap = limits.mcp_calls_per_day;
const eventCap = read + write + learn + userEdit + 1;

const generated = `${start}
create or replace function public.muse_class_cap(p_class text)
returns integer
language sql
stable
set search_path = pg_catalog
as $$
  select case p_class
    when 'read' then ${read}
    when 'write' then ${write}
    when 'learn' then ${learn}
    when 'user_edit' then ${userEdit}
    else null
  end;
$$;

create or replace function public.muse_global_call_cap()
returns integer
language sql
stable
set search_path = pg_catalog
as $$
  select ${globalCap};
$$;

create or replace function public.muse_tool_event_daily_cap()
returns integer
language sql
stable
set search_path = pg_catalog
as $$
  select ${eventCap};
$$;
${end}`;

const migration = readFileSync(migrationPath, "utf8");
const startAt = migration.indexOf(start);
const endAt = migration.indexOf(end);
if (startAt < 0 || endAt < startAt) {
  console.error("The caps migration is missing the generated block.");
  process.exit(1);
}
const current = migration.slice(startAt, endAt + end.length);
if (process.argv.includes("--write")) {
  if (current === generated) {
    console.log("SQL caps already match shared/limits.json.");
  } else {
    writeFileSync(migrationPath, migration.slice(0, startAt) + generated + migration.slice(endAt + end.length));
    console.log("Wrote SQL caps from shared/limits.json.");
  }
} else if (current !== generated) {
  console.error("SQL caps drifted from shared/limits.json. Run: node scripts/check-limits.mjs --write");
  process.exit(1);
} else {
  console.log("SQL caps match shared/limits.json.");
}
