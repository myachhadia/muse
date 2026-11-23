-- Let the Worker pass the daily cap. The previous function stays at 250 calls and 40 items.
-- Safe to paste more than once. Does not bypass row level security.
-- Apply this in the Supabase SQL editor after 20261123050000_daily_caps_generous.sql.
-- Do not run it from the app.
--
-- The table can store up to 2,000 calls and 60 items in a UTC day. The Worker
-- sends a lower limit from EXPECTED_ACCOUNTS. Changing that limit is a redeploy,
-- not another SQL edit. Saved pieces and closet pieces are not deleted here.
--
-- Creates usage_daily when an earlier file did not, so this file can be pasted
-- on its own.

create table if not exists public.usage_daily (
  user_id uuid not null,
  day date not null,
  tool_calls integer not null default 0,
  recommendation_items integer not null default 0,
  primary key (user_id, day)
);

alter table public.usage_daily drop constraint if exists usage_daily_calls_range;
alter table public.usage_daily drop constraint if exists usage_daily_items_range;
alter table public.usage_daily
  add constraint usage_daily_calls_range check (tool_calls between 0 and 2000);
alter table public.usage_daily
  add constraint usage_daily_items_range check (recommendation_items between 0 and 60);

comment on table public.usage_daily is
  'UTC-day counters for one account. The Worker passes the call and item limits. The stored ceiling is 2,000 calls and 60 items.';

create or replace function public.consume_daily_quota(
  p_tool_calls integer,
  p_recommendation_items integer,
  p_call_limit integer,
  p_item_limit integer
)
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
     or p_call_limit is null or p_item_limit is null
     or p_tool_calls < 0 or p_recommendation_items < 0
     or p_call_limit < 1 or p_item_limit < 1
     or p_call_limit > 2000 or p_item_limit > 60
     or p_tool_calls > p_call_limit or p_recommendation_items > p_item_limit then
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

  if v_calls + p_tool_calls > p_call_limit or v_items + p_recommendation_items > p_item_limit then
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

revoke all on function public.consume_daily_quota(integer, integer, integer, integer) from public, anon;
grant execute on function public.consume_daily_quota(integer, integer, integer, integer) to authenticated;

comment on function public.consume_daily_quota(integer, integer, integer, integer) is
  'Lock today''s row for auth.uid() and reserve tool calls and recommendation items up to the limits the Worker passed. Over the cap, change nothing.';
