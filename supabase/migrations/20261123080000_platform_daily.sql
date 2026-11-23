-- Site-wide daily ceilings for the Cloudflare free plan.
-- Safe to paste more than once. Does not depend on another migration file.
-- Apply this in the Supabase SQL editor. Do not run it from the app.
--
-- 70,000 Worker requests and 700 KV writes per UTC day, which is 70% of the
-- free-plan budgets. Authenticated users can only increment today's row.
-- They cannot read the table or change any other data.

create table if not exists public.platform_daily (
  day date primary key,
  worker_requests integer not null default 0,
  kv_writes integer not null default 0
);

alter table public.platform_daily drop constraint if exists platform_daily_requests_range;
alter table public.platform_daily drop constraint if exists platform_daily_kv_range;
alter table public.platform_daily
  add constraint platform_daily_requests_range check (worker_requests between 0 and 70000);
alter table public.platform_daily
  add constraint platform_daily_kv_range check (kv_writes between 0 and 700);

comment on table public.platform_daily is
  'One row per UTC day for the whole site. 70,000 Worker requests and 700 KV writes. Only consume_platform_quota writes it.';

alter table public.platform_daily enable row level security;
alter table public.platform_daily force row level security;

drop policy if exists platform_daily_none on public.platform_daily;
create policy platform_daily_none on public.platform_daily
  for all to authenticated
  using (false)
  with check (false);

revoke all on public.platform_daily from anon, public, authenticated;

create or replace function public.consume_platform_quota(p_requests integer, p_kv_writes integer)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  today date := (current_timestamp at time zone 'utc')::date;
  v_requests integer;
  v_writes integer;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  if p_requests is null or p_kv_writes is null
     or p_requests < 0 or p_kv_writes < 0
     or p_requests > 1 or p_kv_writes > 1 then
    raise exception 'quota_request' using errcode = '22023';
  end if;

  insert into public.platform_daily (day, worker_requests, kv_writes)
  values (today, 0, 0)
  on conflict (day) do nothing;

  select worker_requests, kv_writes
    into v_requests, v_writes
  from public.platform_daily
  where day = today
  for update;

  if v_requests is null then
    raise exception 'platform_missing' using errcode = 'P0001';
  end if;

  if v_requests + p_requests > 70000 or v_writes + p_kv_writes > 700 then
    return jsonb_build_object(
      'allowed', false,
      'worker_requests', v_requests,
      'kv_writes', v_writes
    );
  end if;

  if p_requests = 0 and p_kv_writes = 0 then
    return jsonb_build_object(
      'allowed', true,
      'worker_requests', v_requests,
      'kv_writes', v_writes
    );
  end if;

  update public.platform_daily
  set worker_requests = v_requests + p_requests,
      kv_writes = v_writes + p_kv_writes
  where day = today;

  return jsonb_build_object(
    'allowed', true,
    'worker_requests', v_requests + p_requests,
    'kv_writes', v_writes + p_kv_writes
  );
end;
$$;

revoke all on function public.consume_platform_quota(integer, integer) from public, anon;
grant execute on function public.consume_platform_quota(integer, integer) to authenticated;

comment on function public.consume_platform_quota(integer, integer) is
  'Increment today''s site-wide Worker request and KV write counters. Authenticated callers only. Over 70,000 requests or 700 KV writes, change nothing.';
