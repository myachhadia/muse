-- consume_platform_quota is security definer and is the only writer.
-- FORCE ROW LEVEL SECURITY blocks that write when the owner lacks BYPASSRLS.
-- Row level security stays enabled. Clients keep no grants, so they still cannot read or write the table.
-- Safe to paste more than once. No other table is written only by a definer function.

alter table public.platform_daily no force row level security;
