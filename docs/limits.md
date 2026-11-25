# Free-plan limits

Muse stays on the free Supabase and Cloudflare plans by capping each read and splitting the daily budget across an expected number of accounts.

## Budgets

| Budget | Free plan | 70% planning line |
| --- | --- | --- |
| Supabase cached egress | 5 GB per month | 3.5 GB |
| Supabase database | 500 MB | 350 MB |
| Cloudflare Workers requests | 100,000 per day | 70,000 |
| Cloudflare KV writes | 1,000 per day | 700 |
| Cloudflare KV reads | 100,000 per day | 70,000 |

Sources: [Supabase pricing](https://supabase.com/pricing) and [Cloudflare Workers limits](https://developers.cloudflare.com/workers/platform/limits/).

## What a read can return

These limits are hard. A larger account does not make the response larger.

| Read | Limit |
| --- | --- |
| `get_storefront` | Newest 120 active pieces, plus `total_active_items` |
| `list_feedback` | 100 events. Pass the returned cursor as `since` for the next page |
| Rack, Saved, and Closet | 60 rows per page. Load more asks for the next page |
| `list_saved` and `list_closet_items` | 60 rows, plus a total |
| Stored bot recommendations | 500. Oldest dismissed bot rows that are not saved and not in the closet are removed first. Saved rows and closet rows are never deleted |

The call cap uses the largest of those seeded reads: **110,119 bytes**. One seeded item row is **911 bytes**. The seed is a realistic dress with a title, a price, one photo URL, a short reason, and a confirmed size and color. It is the worst case under the limits above, measured in `server/src/quota.ts`.

## Cap formula

`EXPECTED_ACCOUNTS` defaults to 10. `PLAN_SAFETY` is 0.7.

```
calls per account per day = min(
  floor(5 GB × 0.7 / 30 / EXPECTED_ACCOUNTS / 110119),
  floor(100000 × 0.7 / EXPECTED_ACCOUNTS),
  2000
)

new items per account per day = min(
  floor(500 MB × 0.7 / 30 / EXPECTED_ACCOUNTS / 911),
  60
)
```

The Worker sends those two numbers to `consume_daily_quota`. The SQL function refuses anything above 2,000 calls or 60 items, so a bad config cannot open the counter all the way.

At the current seed:

| Accounts | Calls per account per day | New items per account per day | Stored bot rows |
| --- | --- | --- | --- |
| 10 | 105 | 60 | 500 |
| 20 | 52 | 60 | 500 |
| 50 | 21 | 60 | 500 |
| 100 | 10 | 60 | 500 |

Tool calls do not write KV. KV writes are the OAuth code exchange and token refresh. Each MCP request adds one to `public.platform_daily.worker_requests`. Each of those KV writes adds one to `kv_writes`. At 70,000 requests or 700 KV writes, Muse answers `Muse is busy today. Try again tomorrow.` and does not do the work. The table is in `supabase/migrations/20261123080000_platform_daily.sql`. Authenticated users can increment today's row only. They cannot read it.

## Rescale

1. Change `EXPECTED_ACCOUNTS` in `server/wrangler.jsonc`.
2. If the seeded read size changed, update the seed in `server/src/quota.ts` and re-read `WORST_CASE_READ_BYTES` and `WORST_CASE_ROW_BYTES`.
3. Redeploy `muse-mcp`. No new SQL is required unless the daily ceiling itself moves past 2,000 calls or 60 items.
4. Run `server` tests. `dailyCallCap` and `dailyItemCap` are the numbers the Worker will enforce.

## Class caps

`shared/limits.json` is the cap file agents and the Worker share. `get_rules` reads it before a write. A call that would pass a ceiling does not increment.

| Code | Meaning |
| --- | --- |
| `reads_off` | This agent's read switch for that tool is off. |
| `over_daily_limit` | This account used its calls for that class today. |
| `over_global_limit` | Muse used the site-wide MCP call ceiling today. |
| `too_many_agents` | This account already has its connected agents. |

The site ceiling in that file is 40,000 MCP calls a day, leaving the rest of the Workers free 100,000 requests for the app.

## When to look

Check once a week, or after a jump in sign-ups.

- At **50%** of any budget (2.5 GB egress, 250 MB database, 50,000 Worker requests in a day, 500 KV writes in a day), review who is active and whether the seed still matches real responses.
- At **70%**, lower the caps or raise `EXPECTED_ACCOUNTS`, then redeploy. Do not wait for the provider to throttle.

## Where the official numbers are

- Supabase: Project → Settings → Usage, or the usage report. Egress and database size there are the numbers that matter. The SQL below is Muse's own counters, not the bill.
- Cloudflare: Workers & Pages → `muse-mcp` → Metrics for requests. Workers KV → Metrics for reads and writes.
- `scripts/cloudflare-usage.mjs` reads the same analytics from the GraphQL API. It needs `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` in the environment. The token needs Analytics Read. The script prints counts only. It does not print the token or the account id.

## Muse's own counters

Run `supabase/queries/usage_summary.sql` in the SQL editor. It is read-only. It uses `public.usage_daily` for calls and new items, `pg_database_size` for the database, and `calls × 110119` as a rough egress estimate. Worker requests and KV writes are not in that table. Read those in Cloudflare.
