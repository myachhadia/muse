-- Caps live in Postgres. The caller cannot raise them.
-- Safe to paste more than once. Mya runs this in the Supabase SQL editor.
-- Do not run it from the app. No service-role key.
--
-- The numbers between the generated markers come from shared/limits.json.
-- After editing that file, run: node scripts/check-limits.mjs --write
--
-- A signed-in person can still call consume_class_quota, but only for one
-- call at a time, and only up to the class cap stored here. That also stops
-- one account from pushing the global counter past its own caps.
-- record_tool_event drops a row, without raising, once the account has written
-- one more than the sum of those class caps today.

-- BEGIN generated from shared/limits.json
create or replace function public.muse_class_cap(p_class text)
returns integer
language sql
stable
set search_path = pg_catalog
as $$
  select case p_class
    when 'read' then 400
    when 'write' then 40
    when 'learn' then 80
    when 'user_edit' then 40
    else null
  end;
$$;

create or replace function public.muse_global_call_cap()
returns integer
language sql
stable
set search_path = pg_catalog
as $$
  select 40000;
$$;

create or replace function public.muse_tool_event_daily_cap()
returns integer
language sql
stable
set search_path = pg_catalog
as $$
  select 561;
$$;
-- END generated from shared/limits.json

revoke all on function public.muse_class_cap(text) from public, anon, authenticated;
revoke all on function public.muse_global_call_cap() from public, anon, authenticated;
revoke all on function public.muse_tool_event_daily_cap() from public, anon, authenticated;

comment on function public.muse_class_cap(text) is
  'Per-account daily cap for one tool class. Seeded from shared/limits.json.';
comment on function public.muse_global_call_cap() is
  'Site-wide daily MCP cap. Seeded from shared/limits.json.';
comment on function public.muse_tool_event_daily_cap() is
  'Telemetry rows one account may add in a UTC day. One more than the class caps combined.';

comment on table public.global_mcp_daily is
  'One row per UTC day for every account. consume_class_quota reads the ceiling from muse_global_call_cap. Only that function writes this table.';

drop function if exists public.consume_class_quota(text, integer, integer, integer);

create or replace function public.consume_class_quota(
  p_class text,
  p_amount integer
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  today date := (current_timestamp at time zone 'utc')::date;
  v_limit integer;
  v_global_limit integer;
  v_used integer;
  v_global integer;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  v_limit := public.muse_class_cap(p_class);
  v_global_limit := public.muse_global_call_cap();
  if v_limit is null
     or p_amount is null or p_amount < 0 or p_amount > 1 then
    raise exception 'quota_request' using errcode = '22023';
  end if;

  insert into public.account_daily_class (user_id, day, class, calls)
  values (auth.uid(), today, p_class, 0)
  on conflict (user_id, day, class) do nothing;

  insert into public.global_mcp_daily (day, calls)
  values (today, 0)
  on conflict (day) do nothing;

  select calls into v_used
  from public.account_daily_class
  where user_id = auth.uid() and day = today and class = p_class
  for update;

  select calls into v_global
  from public.global_mcp_daily
  where day = today
  for update;

  if p_amount = 0 then
    return jsonb_build_object(
      'allowed', true,
      'code', null,
      'used', v_used,
      'global_used', v_global
    );
  end if;

  if v_global + p_amount > v_global_limit then
    return jsonb_build_object(
      'allowed', false,
      'code', 'over_global_limit',
      'used', v_used,
      'global_used', v_global
    );
  end if;

  if v_used + p_amount > v_limit then
    return jsonb_build_object(
      'allowed', false,
      'code', 'over_daily_limit',
      'used', v_used,
      'global_used', v_global
    );
  end if;

  update public.account_daily_class
  set calls = v_used + p_amount
  where user_id = auth.uid() and day = today and class = p_class;

  update public.global_mcp_daily
  set calls = v_global + p_amount
  where day = today;

  return jsonb_build_object(
    'allowed', true,
    'code', null,
    'used', v_used + p_amount,
    'global_used', v_global + p_amount
  );
end;
$$;

revoke all on function public.consume_class_quota(text, integer) from public, anon;
grant execute on function public.consume_class_quota(text, integer) to authenticated;

comment on function public.consume_class_quota(text, integer) is
  'Add one tool call for this person and for the whole site, or read the counters when the amount is 0. The caps are muse_class_cap and muse_global_call_cap. Over either ceiling, change nothing.';

create or replace function public.record_tool_event(
  p_grant_id text,
  p_tool text,
  p_outcome text,
  p_duration_ms integer,
  p_kind text,
  p_once boolean
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_outcome text;
  v_grant text;
  v_duration integer;
  v_start timestamptz;
  v_rows bigint;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  if p_kind is null or p_kind not in ('tool', 'setup') then
    raise exception 'telemetry_kind' using errcode = '22023';
  end if;
  if p_tool is null or p_tool !~ '^[a-z0-9_]{1,64}$' then
    raise exception 'telemetry_tool' using errcode = '22023';
  end if;
  v_outcome := case
    when p_outcome in (
      'ok', 'reads_off', 'over_daily_limit', 'over_global_limit',
      'too_many_agents', 'validation', 'internal', 'not_lead'
    ) then p_outcome
    else 'internal'
  end;
  v_duration := case
    when p_duration_ms is null or p_duration_ms < 0 then 0
    when p_duration_ms > 600000 then 600000
    else p_duration_ms
  end;
  v_grant := nullif(btrim(coalesce(p_grant_id, '')), '');
  if v_grant is not null and char_length(v_grant) > 200 then
    v_grant := null;
  end if;

  if p_kind = 'setup' and exists (
    select 1 from public.tool_events
    where user_id = auth.uid() and kind = 'setup' and tool = p_tool
  ) then
    return;
  end if;

  v_start := ((current_timestamp at time zone 'utc')::date)::timestamp at time zone 'utc';
  select count(*) into v_rows
  from public.tool_events
  where user_id = auth.uid()
    and created_at >= v_start
    and created_at < v_start + interval '1 day';
  if v_rows >= public.muse_tool_event_daily_cap() then
    return;
  end if;

  if p_kind = 'setup' then
    insert into public.tool_events (user_id, grant_id, tool, outcome, duration_ms, kind)
    values (auth.uid(), v_grant, p_tool, v_outcome, v_duration, p_kind)
    on conflict (user_id, tool) where kind = 'setup' do nothing;
    return;
  end if;

  insert into public.tool_events (user_id, grant_id, tool, outcome, duration_ms, kind)
  values (auth.uid(), v_grant, p_tool, v_outcome, v_duration, p_kind);
end;
$$;

revoke all on function public.record_tool_event(text, text, text, integer, text, boolean) from public, anon;
grant execute on function public.record_tool_event(text, text, text, integer, text, boolean) to authenticated;

comment on function public.record_tool_event(text, text, text, integer, text, boolean) is
  'Insert one telemetry row for the signed-in person. Setup steps insert once. Extra rows past the daily cap are dropped and do not raise.';
