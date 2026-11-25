-- Account defaults and per-agent overrides for Phase 1.
-- The Worker and the rack call PostgREST with the person's access token.
-- Do not add a key that bypasses row level security.
-- Null columns mean "use the usual". Defaults live in the server, not here.
-- Idempotent. Mya runs this in the Supabase SQL editor.

create table if not exists public.account_settings (
  user_id uuid primary key references auth.users (id) on delete cascade,
  weekly_budget integer,
  lead_grant_id text,
  price_band text,
  categories text[],
  brands_prefer text[],
  brands_avoid text[],
  currency text,
  region text,
  setup_step text,
  setup_app text,
  setup_updated_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.account_settings is
  'One row per person. Null means use the usual default, so a later default still applies.';

alter table public.items add column if not exists agent_grant_id text;
alter table public.items add column if not exists canonical_url text;
alter table public.agent_connections add column if not exists paused_at timestamptz;
alter table public.agent_connections add column if not exists settings jsonb;

comment on column public.items.agent_grant_id is
  'OAuth grant that wrote this pick. Null on older rows and on pieces the person added.';
comment on column public.agent_connections.paused_at is
  'Set while this connection is paused. Writes are refused until it is cleared.';
comment on column public.agent_connections.settings is
  'Nullable override. Null keys mean use the account or the usual default.';

create or replace function public.plain_labels(labels text[], max_count integer)
returns boolean
language sql
immutable
set search_path = pg_catalog
as $$
  select labels is null or (
    cardinality(labels) between 0 and max_count
    and not exists (
      select 1
      from unnest(labels) as label
      where label is null
        or char_length(btrim(label)) < 1
        or char_length(label) > 80
        or label ~ '[[:cntrl:]]'
        or label ~ '[<>]'
    )
  );
$$;

alter table public.account_settings drop constraint if exists account_settings_weekly_budget;
alter table public.account_settings add constraint account_settings_weekly_budget
  check (weekly_budget is null or weekly_budget between 1 and 500);

alter table public.account_settings drop constraint if exists account_settings_lead_len;
alter table public.account_settings add constraint account_settings_lead_len
  check (lead_grant_id is null or char_length(lead_grant_id) between 1 and 200);

alter table public.account_settings drop constraint if exists account_settings_price_band;
alter table public.account_settings add constraint account_settings_price_band
  check (price_band is null or price_band in ('under_100', '100_to_300', 'over_300'));

alter table public.account_settings drop constraint if exists account_settings_categories;
alter table public.account_settings add constraint account_settings_categories
  check (
    categories is null
    or (
      cardinality(categories) <= 10
      and categories <@ array[
        'Dresses', 'Tops', 'Sweaters & Knits', 'Jeans', 'Pants', 'Skirts & Shorts',
        'Outerwear', 'Activewear', 'Sets & Matching', 'Accessories'
      ]::text[]
    )
  );

alter table public.account_settings drop constraint if exists account_settings_brands_prefer;
alter table public.account_settings add constraint account_settings_brands_prefer
  check (public.plain_labels(brands_prefer, 20));

alter table public.account_settings drop constraint if exists account_settings_brands_avoid;
alter table public.account_settings add constraint account_settings_brands_avoid
  check (public.plain_labels(brands_avoid, 20));

alter table public.account_settings drop constraint if exists account_settings_currency;
alter table public.account_settings add constraint account_settings_currency
  check (currency is null or currency ~ '^[A-Z]{3}$');

alter table public.account_settings drop constraint if exists account_settings_region;
alter table public.account_settings add constraint account_settings_region
  check (region is null or char_length(btrim(region)) between 1 and 80);

alter table public.account_settings drop constraint if exists account_settings_setup_step;
alter table public.account_settings add constraint account_settings_setup_step
  check (
    setup_step is null
    or setup_step in ('signed_up', 'choose_app', 'connect', 'name', 'first_pick', 'preferences', 'ready')
  );

alter table public.account_settings drop constraint if exists account_settings_setup_app;
alter table public.account_settings add constraint account_settings_setup_app
  check (setup_app is null or char_length(setup_app) between 1 and 40);

alter table public.items drop constraint if exists items_agent_grant_id_len;
alter table public.items add constraint items_agent_grant_id_len
  check (agent_grant_id is null or char_length(agent_grant_id) between 1 and 200);

alter table public.items drop constraint if exists items_canonical_url_len;
alter table public.items add constraint items_canonical_url_len
  check (canonical_url is null or char_length(canonical_url) between 1 and 2000);

alter table public.agent_connections drop constraint if exists agent_connections_settings_object;
alter table public.agent_connections add constraint agent_connections_settings_object
  check (settings is null or jsonb_typeof(settings) = 'object');

create index if not exists items_user_canonical_idx
  on public.items (user_id, canonical_url);

create or replace function public.agent_settings_guard()
returns trigger
language plpgsql
security invoker
set search_path = pg_catalog, public
as $$
declare
  key text;
  day numeric;
  read_key text;
  category text;
begin
  if new.settings is null then
    return new;
  end if;
  if jsonb_typeof(new.settings) <> 'object' then
    raise exception 'bad_settings' using errcode = '22023';
  end if;
  for key in select jsonb_object_keys(new.settings)
  loop
    if key not in ('version', 'focus_note', 'categories', 'picks_per_run', 'rhythm', 'cadence_days', 'context_reads') then
      raise exception 'bad_settings' using errcode = '22023';
    end if;
  end loop;
  if new.settings ? 'version' and new.settings->'version' is distinct from 'null'::jsonb and new.settings->'version' <> '1'::jsonb then
    raise exception 'bad_settings' using errcode = '22023';
  end if;
  if new.settings ? 'focus_note' and jsonb_typeof(new.settings->'focus_note') is distinct from 'null' then
    if jsonb_typeof(new.settings->'focus_note') <> 'string'
      or char_length(new.settings->>'focus_note') > 80
      or (new.settings->>'focus_note') ~ '[[:cntrl:]]'
      or (new.settings->>'focus_note') ~ '[<>]' then
      raise exception 'bad_settings' using errcode = '22023';
    end if;
  end if;
  if new.settings ? 'picks_per_run' and jsonb_typeof(new.settings->'picks_per_run') is distinct from 'null' then
    if jsonb_typeof(new.settings->'picks_per_run') <> 'number'
      or (new.settings->>'picks_per_run')::numeric < 1
      or (new.settings->>'picks_per_run')::numeric > 25
      or (new.settings->>'picks_per_run')::numeric <> trunc((new.settings->>'picks_per_run')::numeric) then
      raise exception 'bad_settings' using errcode = '22023';
    end if;
  end if;
  if new.settings ? 'rhythm' and jsonb_typeof(new.settings->'rhythm') is distinct from 'null' then
    if new.settings->>'rhythm' not in ('weekly', 'twice_weekly') then
      raise exception 'bad_settings' using errcode = '22023';
    end if;
  end if;
  if new.settings ? 'categories' and jsonb_typeof(new.settings->'categories') is distinct from 'null' then
    if jsonb_typeof(new.settings->'categories') <> 'array' or jsonb_array_length(new.settings->'categories') > 10 then
      raise exception 'bad_settings' using errcode = '22023';
    end if;
    for category in select jsonb_array_elements_text(new.settings->'categories')
    loop
      if category not in (
        'Dresses', 'Tops', 'Sweaters & Knits', 'Jeans', 'Pants', 'Skirts & Shorts',
        'Outerwear', 'Activewear', 'Sets & Matching', 'Accessories'
      ) then
        raise exception 'bad_settings' using errcode = '22023';
      end if;
    end loop;
  end if;
  if new.settings ? 'cadence_days' and jsonb_typeof(new.settings->'cadence_days') is distinct from 'null' then
    if jsonb_typeof(new.settings->'cadence_days') <> 'array' or jsonb_array_length(new.settings->'cadence_days') > 7 then
      raise exception 'bad_settings' using errcode = '22023';
    end if;
    for day in select jsonb_array_elements_text(new.settings->'cadence_days')::numeric
    loop
      if day < 0 or day > 6 or day <> trunc(day) then
        raise exception 'bad_settings' using errcode = '22023';
      end if;
    end loop;
  end if;
  if new.settings ? 'context_reads' and jsonb_typeof(new.settings->'context_reads') is distinct from 'null' then
    if jsonb_typeof(new.settings->'context_reads') <> 'object' then
      raise exception 'bad_settings' using errcode = '22023';
    end if;
    for read_key in select jsonb_object_keys(new.settings->'context_reads')
    loop
      if read_key not in ('taste', 'saves', 'passes', 'closet', 'purchases') then
        raise exception 'bad_settings' using errcode = '22023';
      end if;
      if jsonb_typeof(new.settings->'context_reads'->read_key) is distinct from 'boolean'
        and jsonb_typeof(new.settings->'context_reads'->read_key) is distinct from 'null' then
        raise exception 'bad_settings' using errcode = '22023';
      end if;
    end loop;
  end if;
  return new;
end;
$$;

drop trigger if exists agent_connections_settings_guard on public.agent_connections;
create trigger agent_connections_settings_guard
  before insert or update of settings on public.agent_connections
  for each row execute function public.agent_settings_guard();

drop trigger if exists account_settings_assign_user on public.account_settings;
create trigger account_settings_assign_user
  before insert on public.account_settings
  for each row execute function public.assign_user_id();

drop trigger if exists account_settings_lock_user on public.account_settings;
create trigger account_settings_lock_user
  before update on public.account_settings
  for each row execute function public.lock_user_id();

drop trigger if exists account_settings_touch on public.account_settings;
create trigger account_settings_touch
  before update on public.account_settings
  for each row execute function public.touch_updated_at();

alter table public.account_settings enable row level security;
alter table public.account_settings force row level security;

drop policy if exists account_settings_owner on public.account_settings;
create policy account_settings_owner on public.account_settings
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

revoke all on public.account_settings from anon, public;
revoke delete on public.account_settings from authenticated;
grant select, insert, update on public.account_settings to authenticated;

revoke all on function public.agent_settings_guard() from public, anon;
grant execute on function public.agent_settings_guard() to authenticated;

revoke all on function public.plain_labels(text[], integer) from public, anon;
grant execute on function public.plain_labels(text[], integer) to authenticated;
