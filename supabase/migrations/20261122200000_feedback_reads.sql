-- When the person's bot has folded a reaction into their taste, it marks that
-- event read. The Style tab hides read events and shows the latest pickup.
-- The bot sets agent_read_at on purpose through mark_feedback_learned.
-- Reading feedback does not mark it. Row level security stays owner-only.
-- There is no key that bypasses row level security.

alter table public.feedback_events
  add column agent_read_at timestamptz;

comment on column public.feedback_events.agent_read_at is
  'Set when the person''s own bot marks this reaction learned. Null means the Style tab still shows it.';

create index feedback_events_user_unread_idx
  on public.feedback_events (user_id, created_at)
  where agent_read_at is null;

create table public.learning_batches (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  learned_at timestamptz not null default now(),
  event_count integer not null,
  event_ids uuid[] not null default '{}',
  item_ids uuid[] not null default '{}',
  constraint learning_batches_count_nonneg check (event_count >= 0),
  constraint learning_batches_ids_len check (cardinality(event_ids) <= 100 and cardinality(item_ids) <= 100)
);

comment on table public.learning_batches is
  'One pickup by the person''s bot. event_count is how many reactions were newly marked read.';

create index learning_batches_user_learned_idx
  on public.learning_batches (user_id, learned_at desc);

create trigger learning_batches_assign_user
  before insert on public.learning_batches
  for each row execute function public.assign_user_id();

create trigger learning_batches_lock_user
  before update on public.learning_batches
  for each row execute function public.lock_user_id();

alter table public.learning_batches enable row level security;
alter table public.learning_batches force row level security;

create policy learning_batches_owner on public.learning_batches
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

revoke all on public.learning_batches from anon, public;
grant select, insert on public.learning_batches to authenticated;
