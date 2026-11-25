-- Copy the writing grant onto each reaction, and keep the person's own words.
-- Context notes stay in the table. The app and the tools stop reading and writing them.
-- The Worker calls PostgREST with the person's access token.
-- Do not add a key that bypasses row level security.
-- Idempotent. Mya runs this in the Supabase SQL editor.

alter table public.profiles add column if not exists own_words text;

alter table public.profiles drop constraint if exists profiles_own_words_len;
alter table public.profiles add constraint profiles_own_words_len
  check (own_words is null or char_length(own_words) <= 280);

comment on column public.profiles.own_words is
  'Words the person wrote. Only they edit this. An agent summary does not replace it.';

alter table public.feedback_events add column if not exists agent_grant_id text;

alter table public.feedback_events drop constraint if exists feedback_events_agent_grant_len;
alter table public.feedback_events add constraint feedback_events_agent_grant_len
  check (agent_grant_id is null or char_length(agent_grant_id) between 1 and 200);

comment on column public.feedback_events.agent_grant_id is
  'Grant that wrote the piece, copied when the person reacted. Null when they added the piece.';
