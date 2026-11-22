-- Per-account daily caps for the MCP Worker.
-- The Worker calls consume_daily_quota with the person's access token.
-- The row is locked and counted in Postgres, so separate Worker isolates
-- share one counter. This does not use KV: the free tier allows 1,000
-- writes a day for the whole account, which cannot count every tool call.
-- There is no key that bypasses row level security, and no paid feature.
-- A person can raise their own counter and cannot lower it or delete it.

create table public.usage_daily (
  user_id uuid not null references auth.users (id) on delete cascade,
  day date not null,
  tool_calls integer not null default 0,
  recommendation_items integer not null default 0,
  primary key (user_id, day),
  constraint usage_daily_calls_range check (tool_calls between 0 and 500),
  constraint usage_daily_items_range check (recommendation_items between 0 and 100)
);

comment on table public.usage_daily is
  'UTC-day counters for one account. 500 MCP tool calls and 100 recommendation items. Crossing either cap writes nothing further that day.';

create function public.usage_daily_guard()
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

create trigger usage_daily_assign_user
  before insert on public.usage_daily
  for each row execute function public.assign_user_id();

create trigger usage_daily_guard
  before update on public.usage_daily
  for each row execute function public.usage_daily_guard();

alter table public.usage_daily enable row level security;
alter table public.usage_daily force row level security;

create policy usage_daily_owner on public.usage_daily
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

revoke all on public.usage_daily from anon, public;
grant select, insert, update on public.usage_daily to authenticated;

create function public.consume_daily_quota(p_tool_calls integer, p_recommendation_items integer)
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
     or p_tool_calls > 500 or p_recommendation_items > 100 then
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

  if v_calls + p_tool_calls > 500 or v_items + p_recommendation_items > 100 then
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
  'Lock today''s row for auth.uid() and reserve tool calls and recommendation items. Over the cap, change nothing.';
