-- Read-only. Last 30 UTC days of Muse's own counters.
-- Run in the Supabase SQL editor. Do not grant this to the app.
-- Worker requests and KV writes below come from public.platform_daily.
-- The SQL editor can read that table. The app cannot.
-- Estimated egress is calls times 110119, the seeded worst-case read in server/src/quota.ts.

select
  day,
  sum(tool_calls) as tool_calls,
  sum(recommendation_items) as recommendation_items,
  count(distinct user_id) as accounts,
  sum(tool_calls) * 110119 as estimated_egress_bytes
from public.usage_daily
where day >= (current_timestamp at time zone 'utc')::date - 30
group by day
order by day desc;

select
  user_id,
  day,
  tool_calls,
  recommendation_items
from public.usage_daily
where day >= (current_timestamp at time zone 'utc')::date - 30
order by day desc, tool_calls desc;

select day, worker_requests, kv_writes
from public.platform_daily
where day >= (current_timestamp at time zone 'utc')::date - 30
order by day desc;

select
  (select count(*) from public.items) as item_rows,
  pg_database_size(current_database()) as database_bytes,
  (
    select coalesce(sum(tool_calls), 0) * 110119
    from public.usage_daily
    where day >= (current_timestamp at time zone 'utc')::date - 30
  ) as estimated_egress_bytes_30d;
