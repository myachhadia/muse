-- Generous per-account daily caps for about 10 to 20 accounts.
-- Safe to paste more than once. Does not bypass row level security.
-- Apply this in the Supabase SQL editor. Do not run it from the app.
--
-- Each account, each UTC day: 250 MCP tool calls and 40 recommendation items.
-- A normal day is one storefront check and one batch of 25 picks, well under both.
-- Twenty accounts at the ceiling, at about 20 KB per tool response, stay near
-- 2.4 GB of egress in a month, under the 5 GB free plan, with room for the rack.
-- Forty new item rows a day is about 2 KB each. Twenty accounts at the ceiling
-- add roughly 50 MB a month. Rows stay after a recommendation expires.

create table if not exists public.usage_daily (
  user_id uuid not null references auth.users (id) on delete cascade,
  day date not null,
  tool_calls integer not null default 0,
  recommendation_items integer not null default 0,
  primary key (user_id, day)
);

alter table public.usage_daily drop constraint if exists usage_daily_calls_range;
alter table public.usage_daily drop constraint if exists usage_daily_items_range;
alter table public.usage_daily
  add constraint usage_daily_calls_range check (tool_calls between 0 and 250);
alter table public.usage_daily
  add constraint usage_daily_items_range check (recommendation_items between 0 and 40);

comment on table public.usage_daily is
  'UTC-day counters for one account. 250 MCP tool calls and 40 recommendation items. Crossing either cap writes nothing further that day.';

create or replace function public.usage_daily_guard()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  if tg_op = 'UPDATE' then
    if new.user_id is distinct from old.user_id then
      raise exception 'user_id_immutable' using errcode = '42501';
    end if;
    if new.day is distinct from old.day then
      raise exception 'day_immutable' using errcode = '42501';
    end if;
    if new.tool_calls < old.tool_calls or new.recommendation_items < old.recommendation_items then
      raise exception 'usage_cannot_decrease' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists usage_daily_assign_user on public.usage_daily;
create trigger usage_daily_assign_user
  before insert on public.usage_daily
  for each row execute function public.assign_user_id();

drop trigger if exists usage_daily_guard on public.usage_daily;
create trigger usage_daily_guard
  before update on public.usage_daily
  for each row execute function public.usage_daily_guard();

alter table public.usage_daily enable row level security;
alter table public.usage_daily force row level security;

drop policy if exists usage_daily_owner on public.usage_daily;
create policy usage_daily_owner on public.usage_daily
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

revoke all on public.usage_daily from anon, public;
grant select, insert, update on public.usage_daily to authenticated;

create or replace function public.consume_daily_quota(p_tool_calls integer, p_recommendation_items integer)
returns jsonb
language plpgsql
security invoker
set search_path = pg_catalog, public
as $$
declare
  uid uuid := auth.uid();
  today date := (current_timestamp at time zone 'utc')::date;
  v_calls integer;
  v_items integer;
begin
  if uid is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  if p_tool_calls is null or p_recommendation_items is null
     or p_tool_calls < 0 or p_recommendation_items < 0
     or p_tool_calls > 250 or p_recommendation_items > 40 then
    raise exception 'quota_request' using errcode = '22023';
  end if;

  insert into public.usage_daily (user_id, day, tool_calls, recommendation_items)
  values (uid, today, 0, 0)
  on conflict (user_id, day) do nothing;

  select tool_calls, recommendation_items
    into v_calls, v_items
  from public.usage_daily
  where user_id = uid
    and day = today
  for update;

  if v_calls is null then
    raise exception 'quota_missing' using errcode = 'P0001';
  end if;

  if v_calls + p_tool_calls > 250 or v_items + p_recommendation_items > 40 then
    return jsonb_build_object(
      'allowed', false,
      'tool_calls', v_calls,
      'recommendation_items', v_items
    );
  end if;

  if p_tool_calls = 0 and p_recommendation_items = 0 then
    return jsonb_build_object(
      'allowed', true,
      'tool_calls', v_calls,
      'recommendation_items', v_items
    );
  end if;

  update public.usage_daily
  set tool_calls = v_calls + p_tool_calls,
      recommendation_items = v_items + p_recommendation_items
  where user_id = uid
    and day = today;

  return jsonb_build_object(
    'allowed', true,
    'tool_calls', v_calls + p_tool_calls,
    'recommendation_items', v_items + p_recommendation_items
  );
end;
$$;

revoke all on function public.consume_daily_quota(integer, integer) from public, anon;
grant execute on function public.consume_daily_quota(integer, integer) to authenticated;

comment on function public.consume_daily_quota(integer, integer) is
  'Lock today''s row for auth.uid() and reserve tool calls and recommendation items. 250 calls and 40 items. Over the cap, change nothing.';

-- One scan request per account. The rack asks the Worker to write it.
-- get_storefront returns it as pending_scan while fulfilled_at is null.
-- add_recommendations sets fulfilled_at. last_attempt_at enforces the cooldown.
-- The sender key is not stored here.

create table if not exists public.scan_requests (
  user_id uuid primary key references auth.users (id) on delete cascade,
  requested_at timestamptz not null default now(),
  count integer not null default 5,
  category text not null default '',
  max_price numeric(12, 2),
  stores text[] not null default '{}',
  note text not null default '',
  fulfilled_at timestamptz,
  last_attempt_at timestamptz
);

alter table public.scan_requests drop constraint if exists scan_requests_count_range;
alter table public.scan_requests
  add constraint scan_requests_count_range check (count between 1 and 8);

alter table public.scan_requests drop constraint if exists scan_requests_category_len;
alter table public.scan_requests
  add constraint scan_requests_category_len check (char_length(category) <= 80);

alter table public.scan_requests drop constraint if exists scan_requests_note_len;
alter table public.scan_requests
  add constraint scan_requests_note_len check (char_length(note) <= 160);

alter table public.scan_requests drop constraint if exists scan_requests_price;
alter table public.scan_requests
  add constraint scan_requests_price check (max_price is null or (max_price >= 0 and max_price <= 100000));

create or replace function public.scan_stores_ok(stores text[])
returns boolean
language sql
immutable
set search_path = ''
as $$
  select stores is not null
    and cardinality(stores) <= 8
    and not exists (
      select 1
      from unnest(stores) as store
      where store is null
        or char_length(btrim(store)) = 0
        or char_length(store) > 80
    );
$$;

alter table public.scan_requests drop constraint if exists scan_requests_stores_ok;
alter table public.scan_requests
  add constraint scan_requests_stores_ok check (public.scan_stores_ok(stores));

drop trigger if exists scan_requests_assign_user on public.scan_requests;
create trigger scan_requests_assign_user
  before insert on public.scan_requests
  for each row execute function public.assign_user_id();

drop trigger if exists scan_requests_lock_user on public.scan_requests;
create trigger scan_requests_lock_user
  before update on public.scan_requests
  for each row execute function public.lock_user_id();

alter table public.scan_requests enable row level security;
alter table public.scan_requests force row level security;

drop policy if exists scan_requests_owner on public.scan_requests;
create policy scan_requests_owner on public.scan_requests
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

revoke all on public.scan_requests from anon, public;
grant select, insert, update on public.scan_requests to authenticated;

comment on table public.scan_requests is
  'One scan request per account. fulfilled_at is null while the bot still owes picks. The Worker writes the row with the user JWT. get_storefront returns it as pending_scan.';

-- The webhook URL and the encrypted sender key. The plaintext key is never stored.
-- The Worker reads the ciphertext with this same user JWT, decrypts it, and does
-- not return the ciphertext or the key. The rack selects neither column.

create table if not exists public.scan_webhooks (
  user_id uuid primary key references auth.users (id) on delete cascade,
  webhook_url text not null,
  key_ciphertext text not null,
  key_iv text not null,
  updated_at timestamptz not null default now()
);

alter table public.scan_webhooks drop constraint if exists scan_webhooks_url;
alter table public.scan_webhooks
  add constraint scan_webhooks_url check (
    webhook_url ~ '^https://[A-Za-z0-9.-]+(:[0-9]{1,5})?/[^[:space:]]+$'
    and position('@' in webhook_url) = 0
    and char_length(webhook_url) <= 300
  );

alter table public.scan_webhooks drop constraint if exists scan_webhooks_secret;
alter table public.scan_webhooks
  add constraint scan_webhooks_secret check (
    char_length(key_ciphertext) between 16 and 4096
    and char_length(key_iv) between 8 and 64
  );

drop trigger if exists scan_webhooks_assign_user on public.scan_webhooks;
create trigger scan_webhooks_assign_user
  before insert on public.scan_webhooks
  for each row execute function public.assign_user_id();

drop trigger if exists scan_webhooks_lock_user on public.scan_webhooks;
create trigger scan_webhooks_lock_user
  before update on public.scan_webhooks
  for each row execute function public.lock_user_id();

drop trigger if exists scan_webhooks_touch on public.scan_webhooks;
create trigger scan_webhooks_touch
  before update on public.scan_webhooks
  for each row execute function public.touch_updated_at();

alter table public.scan_webhooks enable row level security;
alter table public.scan_webhooks force row level security;

drop policy if exists scan_webhooks_owner on public.scan_webhooks;
create policy scan_webhooks_owner on public.scan_webhooks
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

revoke all on public.scan_webhooks from anon, public;
grant select, insert, update, delete on public.scan_webhooks to authenticated;

comment on table public.scan_webhooks is
  'Webhook URL and AES-GCM ciphertext for one account. The plaintext sender key is never stored. Worker responses do not return key_ciphertext or key_iv.';
