-- Stamp agent-made reactions, and count tool calls by class.
-- Safe to paste more than once. Mya runs this in the Supabase SQL editor.
-- The Worker calls these functions with the person's access token.
-- Do not add a key that bypasses row level security for ordinary table reads.

alter table public.feedback_events add column if not exists actor_grant_id text;
alter table public.feedback_events drop constraint if exists feedback_events_actor_grant_len;
alter table public.feedback_events add constraint feedback_events_actor_grant_len
  check (actor_grant_id is null or char_length(actor_grant_id) between 1 and 200);
comment on column public.feedback_events.actor_grant_id is
  'Grant that wrote this reaction. Null when the person wrote it. Not their own reason when set.';

alter table public.brands add column if not exists actor_grant_id text;
alter table public.brands drop constraint if exists brands_actor_grant_len;
alter table public.brands add constraint brands_actor_grant_len
  check (actor_grant_id is null or char_length(actor_grant_id) between 1 and 200);
comment on column public.brands.actor_grant_id is
  'Grant that added this brand. Null when the person added it.';

alter table public.styles add column if not exists actor_grant_id text;
alter table public.styles drop constraint if exists styles_actor_grant_len;
alter table public.styles add constraint styles_actor_grant_len
  check (actor_grant_id is null or char_length(actor_grant_id) between 1 and 200);
comment on column public.styles.actor_grant_id is
  'Grant that added this style. Null when the person added it.';

create table if not exists public.account_daily_class (
  user_id uuid not null references auth.users (id) on delete cascade,
  day date not null,
  class text not null,
  calls integer not null default 0,
  primary key (user_id, day, class)
);

alter table public.account_daily_class drop constraint if exists account_daily_class_name;
alter table public.account_daily_class drop constraint if exists account_daily_class_calls;
alter table public.account_daily_class add constraint account_daily_class_name
  check (class in ('read', 'write', 'learn', 'user_edit'));
alter table public.account_daily_class add constraint account_daily_class_calls
  check (calls between 0 and 2000);

comment on table public.account_daily_class is
  'One counter per account, UTC day, and tool class. Only consume_class_quota writes it.';

alter table public.account_daily_class enable row level security;
alter table public.account_daily_class force row level security;
drop policy if exists account_daily_class_none on public.account_daily_class;
create policy account_daily_class_none on public.account_daily_class
  for all to authenticated
  using (false)
  with check (false);
revoke all on public.account_daily_class from anon, public, authenticated;

create table if not exists public.global_mcp_daily (
  day date primary key,
  calls integer not null default 0
);

alter table public.global_mcp_daily drop constraint if exists global_mcp_daily_calls;
alter table public.global_mcp_daily add constraint global_mcp_daily_calls
  check (calls between 0 and 80000);

comment on table public.global_mcp_daily is
  'One row per UTC day for every account. The Worker passes a ceiling under 100,000. Only consume_class_quota writes it.';

alter table public.global_mcp_daily enable row level security;
alter table public.global_mcp_daily force row level security;
drop policy if exists global_mcp_daily_none on public.global_mcp_daily;
create policy global_mcp_daily_none on public.global_mcp_daily
  for all to authenticated
  using (false)
  with check (false);
revoke all on public.global_mcp_daily from anon, public, authenticated;

create or replace function public.consume_class_quota(
  p_class text,
  p_amount integer,
  p_limit integer,
  p_global_limit integer
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  today date := (current_timestamp at time zone 'utc')::date;
  v_used integer;
  v_global integer;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  if p_class not in ('read', 'write', 'learn', 'user_edit')
     or p_amount is null or p_amount < 0 or p_amount > 1
     or p_limit is null or p_limit < 1 or p_limit > 2000
     or p_global_limit is null or p_global_limit < 1 or p_global_limit > 80000 then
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

  if v_global + p_amount > p_global_limit then
    return jsonb_build_object(
      'allowed', false,
      'code', 'over_global_limit',
      'used', v_used,
      'global_used', v_global
    );
  end if;

  if v_used + p_amount > p_limit then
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

revoke all on function public.consume_class_quota(text, integer, integer, integer) from public, anon;
grant execute on function public.consume_class_quota(text, integer, integer, integer) to authenticated;

comment on function public.consume_class_quota(text, integer, integer, integer) is
  'Add one tool call for this person and for the whole site, or read the counters when the amount is 0. Over either ceiling, change nothing.';
