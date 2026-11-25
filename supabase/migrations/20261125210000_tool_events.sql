-- Append-only tool and setup telemetry.
-- Safe to paste more than once. Mya runs this in the Supabase SQL editor.
-- Do not run it from the app. No service-role key.
--
-- One table is enough. A kind column marks a tool call or a setup step
-- (connector_added, oauth_granted, first_get_rules, first_photo_pick).
-- A second table would repeat the same owner policy and the same writer.
--
-- Row size, planned: about 160 bytes.
-- 24 byte heap header, 16 byte account uuid, 4 byte duration, 8 byte timestamp,
-- and short text for kind, tool, outcome, and grant id.
-- At the site cap of 40,000 tool calls a day, 30 days is 1,200,000 rows,
-- about 192 MB. That is inside the 350 MB planning line of the 500 MB
-- Supabase free database, and it crowds out picks, so prune at 30 days.
-- Ten accounts at the per-account cap of 560 calls a day is 5,600 rows a day,
-- about 27 MB over 30 days.
--
-- Prune, run in the SQL editor as the database owner:
-- delete from public.tool_events
-- where created_at < now() - interval '30 days';

create table if not exists public.tool_events (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  grant_id text,
  tool text not null,
  outcome text not null,
  duration_ms integer not null,
  kind text not null,
  created_at timestamptz not null default now()
);

alter table public.tool_events drop constraint if exists tool_events_grant_len;
alter table public.tool_events drop constraint if exists tool_events_tool_len;
alter table public.tool_events drop constraint if exists tool_events_outcome_len;
alter table public.tool_events drop constraint if exists tool_events_duration;
alter table public.tool_events drop constraint if exists tool_events_kind;
alter table public.tool_events add constraint tool_events_grant_len
  check (grant_id is null or char_length(grant_id) between 1 and 200);
alter table public.tool_events add constraint tool_events_tool_len
  check (char_length(tool) between 1 and 64);
alter table public.tool_events add constraint tool_events_outcome_len
  check (char_length(outcome) between 1 and 40);
alter table public.tool_events add constraint tool_events_duration
  check (duration_ms between 0 and 600000);
alter table public.tool_events add constraint tool_events_kind
  check (kind in ('tool', 'setup'));

comment on table public.tool_events is
  'Append-only tool outcomes and setup steps. No payloads. The person can read their own rows. Only record_tool_event inserts. Prune rows older than 30 days.';

create index if not exists tool_events_user_created
  on public.tool_events (user_id, created_at);
create unique index if not exists tool_events_setup_once
  on public.tool_events (user_id, tool)
  where kind = 'setup';

alter table public.tool_events enable row level security;
alter table public.tool_events force row level security;

drop policy if exists tool_events_select_own on public.tool_events;
create policy tool_events_select_own on public.tool_events
  for select to authenticated
  using ((select auth.uid()) = user_id);

revoke all on public.tool_events from anon, public, authenticated;
grant select on public.tool_events to authenticated;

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
  'Insert one telemetry row for the signed-in person. Setup steps insert once. Does not take a user id argument.';
