-- The storefront lists this person's items newest first, including pieces
-- they added themselves. items_user_bot_idx only includes source = 'bot', so
-- that ordered read cannot use it for the whole rack.
-- Do not run this from the app. Apply it in the Supabase SQL editor.

create index items_user_created_idx
  on public.items (user_id, created_at desc);
