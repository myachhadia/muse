-- Confirmed size and color from the retailer page at the moment the bot checked.
-- Null means this pick did not confirm one. Row level security is unchanged.
-- Idempotent: add column if not exists skips columns that are already there.

alter table public.items
  add column if not exists available_size text check (available_size is null or char_length(available_size) <= 40),
  add column if not exists available_color text check (available_color is null or char_length(available_color) <= 80),
  add column if not exists availability_confirmed_at timestamptz;
