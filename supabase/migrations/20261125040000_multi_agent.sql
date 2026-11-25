-- One Muse account can connect several agents. Each pick records the OAuth
-- client that wrote it. Each agent tracks which reactions it has learned.
-- feedback_events.agent_read_at stays, so the Style tab still hides a reaction
-- after any agent marks it learned. Editing a reason deletes every agent's
-- read of that event.
-- The Worker calls PostgREST with the person's access token.
-- Do not add a key that bypasses row level security.
-- Idempotent. Mya runs this in the Supabase SQL editor.

alter table public.items
  add column if not exists agent_client_id text;

alter table public.items
  add column if not exists agent_name text;

comment on column public.items.agent_client_id is
  'OAuth client id of the agent that wrote this pick. Null on older rows and on pieces the person added. Taken from the grant, never from tool input.';

comment on column public.items.agent_name is
  'Registered name of that agent, or the client id host when the client has no name.';

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'items_agent_client_id_len'
      and conrelid = 'public.items'::regclass
  ) then
    alter table public.items
      add constraint items_agent_client_id_len
      check (agent_client_id is null or char_length(agent_client_id) between 1 and 200);
  end if;
end $$;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'items_agent_name_len'
      and conrelid = 'public.items'::regclass
  ) then
    alter table public.items
      add constraint items_agent_name_len
      check (agent_name is null or char_length(agent_name) between 1 and 120);
  end if;
end $$;

create table if not exists public.feedback_agent_reads (
  user_id uuid not null references auth.users (id) on delete cascade,
  event_id uuid not null references public.feedback_events (id) on delete cascade,
  client_id text not null,
  learned_at timestamptz not null default now(),
  primary key (user_id, event_id, client_id),
  constraint feedback_agent_reads_client_id_len check (char_length(client_id) between 1 and 200)
);

comment on table public.feedback_agent_reads is
  'Which connected agent has marked a reaction learned. One row per agent. The Style tab still uses feedback_events.agent_read_at.';

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'feedback_agent_reads_client_id_len'
      and conrelid = 'public.feedback_agent_reads'::regclass
  ) then
    alter table public.feedback_agent_reads
      add constraint feedback_agent_reads_client_id_len
      check (char_length(client_id) between 1 and 200);
  end if;
end $$;

create index if not exists feedback_agent_reads_user_client_idx
  on public.feedback_agent_reads (user_id, client_id);

create or replace function public.feedback_agent_read_guard()
returns trigger
language plpgsql
set search_path = pg_catalog, public, auth
as $$
begin
  if not exists (
    select 1
    from public.feedback_events
    where id = new.event_id
      and user_id = auth.uid()
  ) then
    raise exception 'feedback_not_found' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

drop trigger if exists feedback_agent_reads_assign_user on public.feedback_agent_reads;
create trigger feedback_agent_reads_assign_user
  before insert on public.feedback_agent_reads
  for each row execute function public.assign_user_id();

drop trigger if exists feedback_agent_reads_lock_user on public.feedback_agent_reads;
create trigger feedback_agent_reads_lock_user
  before update on public.feedback_agent_reads
  for each row execute function public.lock_user_id();

drop trigger if exists feedback_agent_reads_own_event on public.feedback_agent_reads;
create trigger feedback_agent_reads_own_event
  before insert or update on public.feedback_agent_reads
  for each row execute function public.feedback_agent_read_guard();

alter table public.feedback_agent_reads enable row level security;
alter table public.feedback_agent_reads force row level security;

drop policy if exists feedback_agent_reads_owner on public.feedback_agent_reads;
create policy feedback_agent_reads_owner on public.feedback_agent_reads
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

revoke all on public.feedback_agent_reads from anon, public;
grant select, insert, delete on public.feedback_agent_reads to authenticated;

revoke all on function public.feedback_agent_read_guard() from public, anon;
grant execute on function public.feedback_agent_read_guard() to authenticated;
