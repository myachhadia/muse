-- Health proof for each connected agent, plus a title the person sets.
-- The Worker calls PostgREST with the person's access token.
-- Do not add a key that bypasses row level security.
--
-- A write the server accepts is write_ok. has_image is true only when that
-- write included an https image_url or a non-empty image_urls entry.
-- A successful write with no image stays write_ok and does not make the agent
-- healthy. A write the server rejects is write_rejected.
-- Status is derived when the rack reads GET /agents:
--   disconnected when the grant is gone, refresh_failed_at is set, or disconnected_at is set
--   healthy when the grant is active and image_write_count is at least 1
--   needs_setup otherwise
-- detail may hold tool, has_image, and item_id. It never holds a token.
-- Idempotent. Mya runs this in the Supabase SQL editor.

create table if not exists public.agent_connections (
  user_id uuid not null references auth.users (id) on delete cascade,
  grant_id text not null,
  client_id text not null,
  agent_name text not null,
  agent_type text not null,
  label text,
  disconnected_at timestamptz,
  refresh_failed_at timestamptz,
  last_seen_at timestamptz,
  last_write_at timestamptz,
  last_write_ok boolean not null default false,
  write_count integer not null default 0,
  image_write_count integer not null default 0,
  primary key (user_id, grant_id),
  constraint agent_connections_grant_len check (char_length(grant_id) between 1 and 200),
  constraint agent_connections_client_len check (char_length(client_id) between 1 and 200),
  constraint agent_connections_name_len check (char_length(agent_name) between 1 and 120),
  constraint agent_connections_type_len check (char_length(agent_type) between 1 and 40),
  constraint agent_connections_label_len check (label is null or char_length(label) between 1 and 40),
  constraint agent_connections_label_plain check (
    label is null
    or (
      label = btrim(label)
      and label !~ '[[:cntrl:]]'
      and label !~ '[<>]'
      and label !~ '[[:space:]]{2}'
    )
  ),
  constraint agent_connections_counts_nonneg check (write_count >= 0 and image_write_count >= 0)
);

comment on table public.agent_connections is
  'One row per OAuth grant. label is the title the person set. Counters survive after old signals are trimmed.';

comment on column public.agent_connections.label is
  'Plain title, at most 40 characters. Null means the rack shows agent_type.';

create table if not exists public.agent_signals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  grant_id text not null,
  client_id text not null,
  agent_name text not null,
  kind text not null,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint agent_signals_grant_len check (char_length(grant_id) between 1 and 200),
  constraint agent_signals_client_len check (char_length(client_id) between 1 and 200),
  constraint agent_signals_name_len check (char_length(agent_name) between 1 and 120),
  constraint agent_signals_kind_check check (
    kind in ('grant_created', 'token_refreshed', 'refresh_failed', 'write_ok', 'write_rejected', 'disconnected')
  ),
  constraint agent_signals_detail_object check (jsonb_typeof(detail) = 'object')
);

comment on table public.agent_signals is
  'Proof log for one grant. The newest 20 rows are kept. No tokens.';

create index if not exists agent_signals_user_grant_created_idx
  on public.agent_signals (user_id, grant_id, created_at desc);

create or replace function public.agent_signals_keep_latest()
returns trigger
language plpgsql
security invoker
set search_path = pg_catalog, public
as $$
begin
  delete from public.agent_signals
  where user_id = new.user_id
    and grant_id = new.grant_id
    and id in (
      select id
      from public.agent_signals
      where user_id = new.user_id
        and grant_id = new.grant_id
      order by created_at desc, id desc
      offset 20
    );
  return null;
end;
$$;

drop trigger if exists agent_signals_trim on public.agent_signals;
create trigger agent_signals_trim
  after insert on public.agent_signals
  for each row execute function public.agent_signals_keep_latest();

create or replace function public.record_agent_signal(
  p_grant_id text,
  p_client_id text,
  p_agent_name text,
  p_agent_type text,
  p_kind text,
  p_detail jsonb
) returns void
language plpgsql
security invoker
set search_path = pg_catalog, public, auth
as $$
declare
  v_uid uuid := auth.uid();
  v_has_image boolean := false;
  v_tool text;
  v_item text;
  v_clean jsonb := '{}'::jsonb;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  if p_grant_id is null or char_length(p_grant_id) < 1 or char_length(p_grant_id) > 200 then
    raise exception 'bad_grant' using errcode = '22023';
  end if;
  if p_client_id is null or char_length(p_client_id) < 1 or char_length(p_client_id) > 200 then
    raise exception 'bad_client' using errcode = '22023';
  end if;
  if p_agent_name is null or char_length(p_agent_name) < 1 or char_length(p_agent_name) > 120 then
    raise exception 'bad_name' using errcode = '22023';
  end if;
  if p_agent_type is null or char_length(p_agent_type) < 1 or char_length(p_agent_type) > 40 then
    raise exception 'bad_type' using errcode = '22023';
  end if;
  if p_kind not in ('grant_created', 'token_refreshed', 'refresh_failed', 'write_ok', 'write_rejected', 'disconnected') then
    raise exception 'bad_kind' using errcode = '22023';
  end if;
  if p_detail is null then
    p_detail := '{}'::jsonb;
  end if;
  if jsonb_typeof(p_detail) <> 'object' then
    raise exception 'bad_detail' using errcode = '22023';
  end if;
  if exists (
    select 1
    from jsonb_object_keys(p_detail) as key
    where key not in ('tool', 'has_image', 'item_id')
  ) then
    raise exception 'bad_detail' using errcode = '22023';
  end if;
  if p_detail ? 'tool' then
    if jsonb_typeof(p_detail -> 'tool') <> 'string' then
      raise exception 'bad_detail' using errcode = '22023';
    end if;
    v_tool := p_detail ->> 'tool';
    if char_length(v_tool) < 1 or char_length(v_tool) > 80 then
      raise exception 'bad_detail' using errcode = '22023';
    end if;
    v_clean := v_clean || jsonb_build_object('tool', v_tool);
  end if;
  if p_detail ? 'has_image' then
    if jsonb_typeof(p_detail -> 'has_image') <> 'boolean' then
      raise exception 'bad_detail' using errcode = '22023';
    end if;
    v_has_image := (p_detail ->> 'has_image')::boolean;
    v_clean := v_clean || jsonb_build_object('has_image', v_has_image);
  end if;
  if p_detail ? 'item_id' then
    if jsonb_typeof(p_detail -> 'item_id') <> 'string' then
      raise exception 'bad_detail' using errcode = '22023';
    end if;
    v_item := p_detail ->> 'item_id';
    if char_length(v_item) < 1 or char_length(v_item) > 80 then
      raise exception 'bad_detail' using errcode = '22023';
    end if;
    v_clean := v_clean || jsonb_build_object('item_id', v_item);
  end if;

  insert into public.agent_connections (
    user_id, grant_id, client_id, agent_name, agent_type,
    last_seen_at, last_write_at, last_write_ok, write_count, image_write_count,
    disconnected_at, refresh_failed_at
  ) values (
    v_uid,
    p_grant_id,
    p_client_id,
    p_agent_name,
    p_agent_type,
    now(),
    case when p_kind in ('write_ok', 'write_rejected') then now() else null end,
    p_kind = 'write_ok',
    case when p_kind = 'write_ok' then 1 else 0 end,
    case when p_kind = 'write_ok' and v_has_image then 1 else 0 end,
    case when p_kind = 'disconnected' then now() else null end,
    case when p_kind = 'refresh_failed' then now() else null end
  )
  on conflict (user_id, grant_id) do update set
    client_id = excluded.client_id,
    agent_name = excluded.agent_name,
    agent_type = excluded.agent_type,
    last_seen_at = now(),
    last_write_at = case
      when p_kind in ('write_ok', 'write_rejected') then now()
      else public.agent_connections.last_write_at
    end,
    last_write_ok = case
      when p_kind in ('write_ok', 'write_rejected') then (p_kind = 'write_ok')
      else public.agent_connections.last_write_ok
    end,
    write_count = public.agent_connections.write_count + case when p_kind = 'write_ok' then 1 else 0 end,
    image_write_count = public.agent_connections.image_write_count + case
      when p_kind = 'write_ok' and v_has_image then 1
      else 0
    end,
    disconnected_at = case
      when p_kind = 'disconnected' then now()
      else public.agent_connections.disconnected_at
    end,
    refresh_failed_at = case
      when p_kind = 'refresh_failed' then now()
      when p_kind in ('token_refreshed', 'grant_created') then null
      else public.agent_connections.refresh_failed_at
    end;

  insert into public.agent_signals (user_id, grant_id, client_id, agent_name, kind, detail)
  values (v_uid, p_grant_id, p_client_id, p_agent_name, p_kind, v_clean);
end;
$$;

drop trigger if exists agent_connections_assign_user on public.agent_connections;
create trigger agent_connections_assign_user
  before insert on public.agent_connections
  for each row execute function public.assign_user_id();

drop trigger if exists agent_connections_lock_user on public.agent_connections;
create trigger agent_connections_lock_user
  before update on public.agent_connections
  for each row execute function public.lock_user_id();

drop trigger if exists agent_signals_assign_user on public.agent_signals;
create trigger agent_signals_assign_user
  before insert on public.agent_signals
  for each row execute function public.assign_user_id();

drop trigger if exists agent_signals_lock_user on public.agent_signals;
create trigger agent_signals_lock_user
  before update on public.agent_signals
  for each row execute function public.lock_user_id();

alter table public.agent_connections enable row level security;
alter table public.agent_connections force row level security;
alter table public.agent_signals enable row level security;
alter table public.agent_signals force row level security;

drop policy if exists agent_connections_owner on public.agent_connections;
create policy agent_connections_owner on public.agent_connections
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists agent_signals_owner on public.agent_signals;
create policy agent_signals_owner on public.agent_signals
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

revoke all on public.agent_connections from anon, public;
revoke all on public.agent_signals from anon, public;
revoke delete on public.agent_connections from authenticated;
grant select, insert, update on public.agent_connections to authenticated;
grant select, insert, delete on public.agent_signals to authenticated;

revoke all on function public.agent_signals_keep_latest() from public, anon;
revoke all on function public.record_agent_signal(text, text, text, text, text, jsonb) from public, anon;
grant execute on function public.agent_signals_keep_latest() to authenticated;
grant execute on function public.record_agent_signal(text, text, text, text, text, jsonb) to authenticated;
