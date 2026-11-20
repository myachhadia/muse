-- Muse slice 4. Bot-written recommendations and per-user feedback events.
-- The Worker calls PostgREST with the person's access token. These policies
-- are the privacy boundary. Do not add a key that bypasses row level security.
-- There is no service-role key, no paid tier, and no payment column.
-- A purchase feedback event is an approval note. It does not place an order.

alter table public.items drop constraint items_source_check;
alter table public.items drop constraint items_affiliate_id_check;

alter table public.items
  add constraint items_source_check check (source in ('user', 'affiliate', 'bot'));

alter table public.items
  add constraint items_affiliate_id_check check (
    source in ('user', 'bot') or external_id is not null
  );

alter table public.items
  add column category text,
  add column why_picked text,
  add column recommendation_source text,
  add column expires_at timestamptz;

alter table public.items
  add constraint items_category_len check (
    category is null or char_length(btrim(category)) between 1 and 80
  ),
  add constraint items_why_len check (
    why_picked is null or char_length(btrim(why_picked)) between 1 and 500
  ),
  add constraint items_rec_source_len check (
    recommendation_source is null or char_length(btrim(recommendation_source)) between 1 and 120
  ),
  add constraint items_bot_fields check (
    source <> 'bot'
    or (
      category is not null
      and why_picked is not null
      and recommendation_source is not null
    )
  );

comment on column public.items.source is
  'user: added by the signed-in person. affiliate: reserved. bot: written by that person''s own bot.';
comment on column public.items.expires_at is
  'A past time removes the recommendation from the storefront. The row stays so feedback keeps the same item id.';

create index items_user_bot_idx
  on public.items (user_id, created_at desc)
  where source = 'bot';

create table public.feedback_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  item_id uuid not null references public.items (id) on delete cascade,
  action text not null,
  reason text not null default '',
  note text not null default '',
  reason_chips text[] not null default '{}',
  created_at timestamptz not null default now(),
  constraint feedback_events_action_check check (
    action in ('save', 'unsave', 'dismiss', 'purchase', 'closet_add', 'like', 'rating')
  ),
  constraint feedback_events_reason_len check (char_length(reason) <= 500),
  constraint feedback_events_note_len check (char_length(note) <= 1000),
  constraint feedback_events_chips_len check (cardinality(reason_chips) <= 12)
);

create index feedback_events_user_created_idx
  on public.feedback_events (user_id, created_at);

comment on table public.feedback_events is
  'Append-only reactions for one person. purchase records approval and does not place an order or take payment.';

create trigger feedback_events_assign_user
  before insert on public.feedback_events
  for each row execute function public.assign_user_id();

create trigger feedback_events_lock_user
  before update on public.feedback_events
  for each row execute function public.lock_user_id();

create trigger feedback_events_own_item
  before insert or update on public.feedback_events
  for each row execute function public.own_item_guard();

alter table public.feedback_events enable row level security;
alter table public.feedback_events force row level security;

create policy feedback_events_owner on public.feedback_events
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

revoke all on public.feedback_events from anon, public;
grant select, insert, update, delete on public.feedback_events to authenticated;
