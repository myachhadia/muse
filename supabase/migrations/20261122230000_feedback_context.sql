-- A style context note has no product. item_id may be null only for action context.
-- Row level security stays owner-only. There is no key that bypasses it.
-- The note stays unread until the person's bot calls mark_feedback_learned.

alter table public.feedback_events
  alter column item_id drop not null;

alter table public.feedback_events
  drop constraint feedback_events_action_check;

alter table public.feedback_events
  add constraint feedback_events_action_check check (
    action in ('save', 'unsave', 'dismiss', 'purchase', 'closet_add', 'like', 'rating', 'context')
  );

alter table public.feedback_events
  add constraint feedback_events_context_shape check (
    (action = 'context' and item_id is null and char_length(btrim(note)) between 1 and 500)
    or (action <> 'context' and item_id is not null)
  );

comment on column public.feedback_events.item_id is
  'Null only for a context note. Every other action still points at one of this person''s items.';

create or replace function public.own_item_guard()
returns trigger
language plpgsql
set search_path = pg_catalog, public, auth
as $$
begin
  if new.item_id is null then
    if new.action = 'context' then
      return new;
    end if;
    raise exception 'item_not_found' using errcode = 'P0001';
  end if;
  if not exists (
    select 1
    from public.items
    where id = new.item_id
      and user_id = auth.uid()
  ) then
    raise exception 'item_not_found' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
