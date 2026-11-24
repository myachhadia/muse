-- The owner can already update their own feedback_events rows
-- (policy feedback_events_owner is FOR ALL, and authenticated has UPDATE).
-- This adds the timestamp a bot uses to notice that the reason text changed.
-- Marking a row learned does not move updated_at.
-- Do not run this from an agent. Mya runs it in the Supabase SQL editor.

alter table public.feedback_events
  add column if not exists updated_at timestamptz not null default now();

-- The SQL editor runs as postgres, so auth.uid() is null. own_item_guard
-- rejects that. Pause only that guard for the backfill, then turn it on
-- again. lock_user_id does not read auth.uid(); it stays enabled.
alter table public.feedback_events disable trigger feedback_events_own_item;
update public.feedback_events set updated_at = created_at;
alter table public.feedback_events enable trigger feedback_events_own_item;

comment on column public.feedback_events.updated_at is
  'Matches created_at until this person edits the reason, note, or reason chips. The bot can tell an edit from the original write.';

create or replace function public.touch_feedback_reason()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  if new.reason is distinct from old.reason
     or new.note is distinct from old.note
     or new.reason_chips is distinct from old.reason_chips then
    new.updated_at := now();
  end if;
  return new;
end;
$$;

drop trigger if exists feedback_events_touch_reason on public.feedback_events;

create trigger feedback_events_touch_reason
  before update on public.feedback_events
  for each row execute function public.touch_feedback_reason();
