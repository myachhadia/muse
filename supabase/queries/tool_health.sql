-- Read-only health check. Run in the Supabase SQL editor as the database owner.
-- The owner can see every account. A user JWT only sees that user's rows.
-- This file does not insert, update, or delete.
--
-- 30-day prune, run separately when the table should shrink:
-- delete from public.tool_events
-- where created_at < now() - interval '30 days';

-- Failure rate per tool over the last 7 days. A rate under 0.01 meets the check.
select
  tool,
  count(*) filter (where outcome <> 'ok')::float / nullif(count(*), 0) as failure_rate,
  count(*) as calls
from public.tool_events
where kind = 'tool'
  and created_at >= now() - interval '7 days'
group by tool
order by tool;

-- Median server-visible actions from an account's first event through the first accepted photo pick.
with finished as (
  select user_id, min(created_at) as finished_at
  from public.tool_events
  where kind = 'setup'
    and tool = 'first_photo_pick'
  group by user_id
),
actions as (
  select event.user_id, count(*) as action_count
  from public.tool_events as event
  join finished on finished.user_id = event.user_id
  where event.created_at <= finished.finished_at
  group by event.user_id
)
select percentile_cont(0.5) within group (order by action_count) as median_setup_actions
from actions;
