# Muse handoff

Written for an engineer who has not seen this project. The repo is the source of truth, plus the deploy notes dated below. This file has no secret values and no personal shopping data.

Muse is a personal storefront. A person's own bot writes picks through an MCP server. The person saves, dismisses, and notes reasons in the rack. Clothes are bought on the retailer site. Muse does not take payment.

Two Cloudflare Workers:

- `muse-app` is the storefront. Static files only.
- `muse-mcp` is the OAuth resource server and the MCP tools. It talks to Supabase with the signed-in person's token.

## 1. Current state

As of Tuesday, Nov 24, 2026, 1:15 PM Pacific.

`main` is `470476dd`, pull request 50, "docs(server): commit the muse-mcp production Wrangler config."

Lane (this Premium account's Grok Bot) now owns Muse dev and deploys.

Deployed and verified:

- Pull request 45 merged at 7:18 AM and is the live storefront. `muse-app` version `90a6ddc7` was deployed at 7:24 AM PT. No `rack/` changes have landed since, so the storefront did not need a redeploy.
- `muse-mcp` version `5f038850-d0aa-4f30-924b-4138a8c0d94f` was deployed at 10:37 AM PT from `main` `318efb9f`, which includes pull requests 48 (the `enterWith` fix) and 49 (Supabase refresh before the quota check). It replaced `c89e58df`, which had only pull request 48. Chase confirmed this deploy is live; Mya relayed that at 1:11 PM PT.
- Pull request 50 merged at 12:30 PM and only changed deploy config, so nothing needed redeploying after it. The next `muse-mcp` deploy uses `--config wrangler.production.jsonc` from `server/`.

Pending SQL: none. Leftover `cursor/*` branches are being cleaned up (approved by Mya). Everything worth keeping is on `main`.

Public hosts:

- Storefront: `https://muse-app.mya-chhadia.workers.dev`
- MCP issuer: `https://muse-mcp.mya-chhadia.workers.dev`
- MCP endpoint: `https://muse-mcp.mya-chhadia.workers.dev/mcp`

### Sign-in incident (fixes deployed)

Status: **both root-cause fixes are merged and deployed.** A real expired-token renewal has not been tested live yet.

Fake-client probes pass after pull request 46. An unknown client on `/authorize` returns 400. A bogus token on `/oauth/token` returns JSON `invalid_client` or `invalid_grant`. Those probes do not throw `Illegal invocation`. They also never reach the consent callback, which is why they stayed green.

Root cause 1, fixed in pull request 46 and already deployed. `guardKvWrites` in `server/src/platform.ts` used `Object.create(kv)` and overrode only `put`. Inherited `get`, `getWithMetadata`, `list`, and `delete` then ran with the wrapper as `this`. Workers threw `Illegal invocation: function called with incorrect this reference`. That started at commit `dfb5b13b` on Nov 22. `OAUTH_KV.get('client:…')` inside the OAuth provider's client lookup threw. `server/src/index.ts` caught it and returned 500 "Something went wrong" on `/authorize` (with a client id) and on `/oauth/token` (refresh and auth code). Token checks on `POST /mcp` hit the same path and returned 503 "validation unavailable." Pull request 46 replaced the wrapper with a proxy that binds every method to the real namespace. `put` still checks the site write ceiling, then calls `kv.put` on that namespace.

Root cause 2, diagnosed at 9:15 AM Pacific from a live `wrangler tail`. `rememberPlatformToken()` in `server/src/platform.ts` calls `AsyncLocalStorage.enterWith()`. Cloudflare Workers does not implement that method. It throws `asyncLocalStorage.enterWith() is not implemented`. `index.ts` returns 500 "Something went wrong" on every real `POST /oauth/token` (refresh and code exchange inside `tokenExchangeCallback`) and on `POST /callback` after consent.

Ruled out at the same time: discovery metadata (`/.well-known/oauth-protected-resource/mcp` and `oauth-authorization-server` return 200), `POST /oauth/register` (201), `GET /authorize` with a registered client (200 consent page), and KV quota (7 of 1,000 writes that day). Secrets and env vars are fine.

Gotcha: registration is `POST /oauth/register`, not `/register`. The protected-resource metadata document exists only at the `/mcp` suffix.

Fix: pull request 48 replaced `enterWith` with a `run()`-scoped mutable store, the same shape as `envStorage.run()` in `server/src/mcp.ts`. It merged at 9:26 AM PT. Pull request 49, merged at 10:35 AM PT, refreshes the Supabase session before the quota check on `refresh_token`, so an expired stored access token is no longer reported as the site being busy.

#### Live checks

Last written: 2026-11-24 13:15 PT. Status: both fixes are merged and deployed. A real expired-token renewal has not been tested live yet.

`muse-mcp` version `5f038850-d0aa-4f30-924b-4138a8c0d94f` was deployed at 10:37 AM PT from `main` `318efb9f` (pull requests 48 and 49). Chase confirmed these post-deploy checks passed:

- `GET /mcp` with no token returns 401 with `WWW-Authenticate`.
- Protected-resource metadata at `/.well-known/oauth-protected-resource/mcp` returns 200.
- A bogus `refresh_token` returns 400 `invalid_grant`, not 503.
- `wrangler tail` is clean: no `enterWith`, `Illegal invocation`, `platform quota rejected`, or `Muse is busy`.

Fresh sign-in was verified earlier, on the pull request 48 build: Muse connected, wrote an item, and read the storefront. A real expired-token renewal has not been tested live yet.

## 2. Open work

Origin listed no open pull requests when this file was written.

Pull request 32, "Show sample clothing cards in the local preview rack" (`cursor/preview-rack-cards-c3cf`), is **merged**, not open. It added `rack/preview-fixtures.js`: twelve local sample cards for Design Mode. The hosted publish set does not copy that file. The hosted build test checks that the sample titles stay out of the publish directory. Photos in that fixture are https URLs only.

Planned, not started:

- Multi-agent connections. One account connects several agents from different companies. All of them write to one storefront. The daily caps are the sum of the connected agents' writes, not a separate cap per agent.
- A paid tier, offered when an account hits its daily cap. Muse is fully free today. There is no Stripe integration and no payment table.

## 3. Deploys

Do not deploy from CI. Deploy from Lane's box, which already has `CLOUDFLARE_API_TOKEN` in its environment. Do not print that token.

Lane (this Premium account's Grok Bot) now owns Muse dev and deploys.

### muse-app

Assets-only Worker. No Worker script and no KV.

1. Put `SUPABASE_URL` and `SUPABASE_ANON_KEY` in an env file with mode `600`. Do not commit that file.
2. Run `python3 rack/build_hosted.py` with that env. It writes `rack/publish`.
3. The publish set is exactly eight files: `index.html`, `app.css`, `app.js`, `account-client.js`, `taxonomy.js`, `local-config.js`, `account-config.json`, `_headers`. `preview-fixtures.js` is not one of them. A value that contains a bypass key is refused and nothing is written.
4. From `server/`, deploy with `./node_modules/.bin/wrangler deploy --config ../rack/wrangler.jsonc`.

`rack/wrangler.jsonc` names the Worker `muse-app` and points `assets.directory` at `./publish`. It has no account id and no secrets.

### muse-mcp

From `server/`:

```
CLOUDFLARE_ACCOUNT_ID=5abc6fb1dcfcfabc54d582e287536e0d npx wrangler deploy --config wrangler.production.jsonc
```

`server/wrangler.production.jsonc` is the production config. It sets:

- `ISSUER` = `https://muse-mcp.mya-chhadia.workers.dev`
- `MCP_SERVER_URL` = `https://muse-mcp.mya-chhadia.workers.dev/mcp`
- `OAUTH_KV` id `d1f6dc672fd74e5d9f7a9fe2218eb8ab`
- `DAILY_CAPS_ENABLED` = `"true"`
- `EXPECTED_ACCOUNTS` = `"10"`
- `SCAN_COOLDOWN_SECONDS` = `"600"`

Never deploy `server/wrangler.jsonc` to production. That file is the local placeholder. Its issuer and MCP URL are `http://127.0.0.1:8787`, and its KV id is all zeros.

`server/wrangler.production.jsonc` also sets `compatibility_flags` to `nodejs_compat` and `global_fetch_strictly_public`, webhook host `api2.cursor.sh`, scan origins for the storefront and local `127.0.0.1:8765` / `localhost:8765`, and a cron `15 4 * * *`. That cron runs `purgeExpiredData` on OAuth storage. It is not the nightly shopping scan.

### Verify a deploy

- `/authorize` with an unknown client returns 400.
- `/oauth/token` with a bogus token returns JSON `invalid_client` or `invalid_grant`.
- `/mcp` with no token returns 401 and a `WWW-Authenticate` header.
- `wrangler tail` is clean of `Illegal invocation`.
- Live `app.js` and `app.css` SHA1s match `main`.
- `preview-fixtures.js` on the storefront returns 404.
- The deploy output shows the KV id from `server/wrangler.production.jsonc`, not the all-zero placeholder in `server/wrangler.jsonc`.

### Known test failures

- The in-page rack self-test (`rack/app.js`, `?selftest=1`) fails only `no-network`, `scan-shape`, `scan-header`, and `scan-retry`. Those are environmental HTTP checks, not product regressions.
- `server/test/rls.test.ts` has a fixture failure. The file both checks migration text and applies the SQL in PGlite.

## 4. Supabase

Project ref `eoprhqneuiqevctphfqv`.

SQL editor: https://supabase.com/dashboard/project/eoprhqneuiqevctphfqv/sql/new

Supabase Auth is the account system. The Worker calls PostgREST with the person's access token. Every user table is row-level security, forced, with an owner policy of `user_id = auth.uid()`. There is no key that bypasses row level security.

`public.feedback_events` triggers:

- `feedback_events_assign_user` calls `assign_user_id` and sets `user_id` from `auth.uid()` on insert.
- `feedback_events_lock_user` calls `lock_user_id` and rejects a changed `user_id`. It does not read `auth.uid()`.
- `feedback_events_own_item` calls `own_item_guard`. That checks `items.user_id = auth.uid()` (a context note with a null `item_id` is the exception).
- `feedback_events_touch_reason` calls `touch_feedback_reason`. It moves `updated_at` only when `reason`, `note`, or `reason_chips` change. Marking a row learned does not move it.

Gotcha: the SQL editor runs as `postgres`, and `auth.uid()` is null. An `UPDATE` on `feedback_events` fires `own_item_guard` and raises `item_not_found`. A backfill must `disable trigger feedback_events_own_item` around the update, then `enable trigger` again. `lock_user_id` can stay on. See `supabase/migrations/20261124120000_feedback_reason_updated_at.sql`.

Migrations, in apply order. All of these have been applied as of Nov 24, 2026, including the `updated_at` migration from pull request 44, and `usage_daily`, `scan_requests`, and `scan_webhooks`.

| File | What it adds |
| --- | --- |
| `20261120120000_init_user_state.sql` | Profiles, brands, styles, items, saves, dismissals, purchase notes, closet. Owner RLS. |
| `20261120143000_bot_recommendations.sql` | Bot source on items. `feedback_events`. |
| `20261122120000_daily_caps.sql` | `usage_daily` and `consume_daily_quota`. |
| `20261122200000_feedback_reads.sql` | `agent_read_at` and `learning_batches`. |
| `20261122210000_item_image_urls.sql` | Extra https image URLs. No file storage. |
| `20261122230000_feedback_context.sql` | Context notes with a null `item_id`. |
| `20261122240000_item_subcategory.sql` | Optional subcategory text. |
| `20261122250000_category_aliases.sql` | Optional rewrite of denim/jean/jeans to Jeans. The rack already treats those as Jeans without this. |
| `20261123040000_items_user_created_idx.sql` | Index for newest-first across bot and user-added items. |
| `20261123050000_daily_caps_generous.sql` | Raises the stored daily ceiling. Adds `scan_requests` and `scan_webhooks`. |
| `20261123070000_bounded_reads.sql` | Worker-supplied call and item limits, still capped by SQL. |
| `20261123080000_platform_daily.sql` | Site-wide `platform_daily` ceilings. Clients cannot read that table. |
| `20261123150000_platform_daily_owner_write.sql` | Lets the security-definer quota function write `platform_daily` under forced RLS. |
| `20261124120000_feedback_reason_updated_at.sql` | `updated_at` on `feedback_events`, backfilled from `created_at`, plus `touch_feedback_reason`. |

Process: the account owner runs every SQL statement in the Supabase SQL editor. Bots never run SQL. Bots never use a key that bypasses row level security.

## 5. Secrets and environment

Names and locations only. Do not paste values into chat, commits, or this file.

Worker secrets on `muse-mcp` (set with `npx wrangler secret put`, not in git):

- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`
- `SUPABASE_JWT_SECRET` (optional in the type, read when verifying a Supabase access token)
- `WEBHOOK_ENC_KEY` encrypts each account's scan webhook URL and sender key. Never regenerate it. A new key cannot decrypt webhooks already saved, so every connected routine breaks.

Wrangler vars, in `server/wrangler.production.jsonc` (`server/wrangler.jsonc` has the same names with local defaults):

- `ISSUER`
- `MCP_SERVER_URL`
- `DAILY_CAPS_ENABLED`
- `EXPECTED_ACCOUNTS`
- `SCAN_COOLDOWN_SECONDS`
- `WEBHOOK_HOSTS`
- `SCAN_ALLOWED_ORIGINS`

Binding, not a secret: `OAUTH_KV`.

Deploy machine environment:

- `CLOUDFLARE_API_TOKEN` (required to deploy; never print it)
- `CLOUDFLARE_ACCOUNT_ID` (the id in the deploy command above)

`muse-app` build env file, mode `600`, not committed:

- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`

Other reads, not production Worker config:

- `scripts/cloudflare-usage.mjs` reads `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`. It prints counts only.
- `rack/serve.py`, `rack/build_hosted.py`, `rack/test_hosted.py`, and `rack/test_serve.py` read `SUPABASE_URL` and `SUPABASE_ANON_KEY`.
- `server/scripts/mock-supabase.mjs` reads `MOCK_PORT`.
- `observations/connector.py` reads `MUSE_CONNECTOR_TOKEN`, `MUSE_OWNER_ID`, and `MUSE_CONNECTOR_PORT`. That is a local connector, not the hosted Worker.

Never accept a webhook sender key in chat. The rack stores it only by sending it to `PUT /scan-webhook`, which encrypts it. The plaintext is not in Postgres.

## 6. Decisions to respect

Muse is fully free. Fixed cost is the Cloudflare Workers free tier plus the Supabase free tier. Per-account daily caps are the free-plan budgets split by `EXPECTED_ACCOUNTS`, with a 30% margin left unused (`PLAN_SAFETY` is 0.7 in `server/src/quota.ts`). At ten accounts that is 119 tool calls and 60 new recommendation items per account per UTC day, and at most 500 stored bot rows. There is also a site-wide ceiling: 70,000 Worker requests and 700 KV writes per UTC day. Over that ceiling the Worker says Muse is busy today and does not do the work. Review usage at 50% of a budget. Rescale at 70% by changing `EXPECTED_ACCOUNTS` and redeploying `muse-mcp`. The numbers and the seed size live in `docs/limits.md` and `server/src/quota.ts`.

Clothes are bought on retailer sites, never in the app. Store image URLs only. Do not store image files.

UI copy speaks to the person as "you." The look is a clean, high-end retail grid in the style of American Eagle and Alo: brand, then a name clamped to two lines, then the price directly under the name. A sale shows the current price, the original struck through, and a small percent-off tag, and only when an original price is on file. The dismiss X sits at the top-left of the photo. The heart sits at the top-right. Open at retailer and I bought this appear only in the drawer, never on the card. A click on the card, other than the X or the heart, opens the drawer. Drawer sections start collapsed. Section titles are centered in a 44px row, with a chevron. Do not show "Picked for you." Demo filter controls are hidden on the hosted rack. Spacing is a uniform 12px and centered. Categories are a two-level hierarchy in the Reformation style: Dresses, Tops, Sweaters & Knits, Jeans, Pants, Skirts & Shorts, Outerwear, Activewear, Sets & Matching, Accessories, each with subcategories. Jeans and Accessories have fixed subcategory lists in the About sample prompt.

Dismiss asks for a reason and offers Undo. The heart opens one "why you like it" box, with Skip. Reasons show on the Style page. Every reasoning row can be edited, with a nudge to edit if you changed your mind. Editing updates `feedback_events.reason` for that account and clears `agent_read_at`. It does not change save or dismiss.

Scan for more and Refresh show only on the Rack, and only for a signed-in account that has saved a webhook. Cooldown is 10 minutes (`SCAN_COOLDOWN_SECONDS` 600). A scan write counts toward the daily cap.

Process: batch related fixes. Split app-only pull requests from server pull requests so the two Workers can deploy separately. Review screenshots of the running app before a merge. The account owner merges. Then deploy and verify live.

Bots never spend money and never sign the account owner up for a service.

Never use a Node API that workerd does not implement. `AsyncLocalStorage.enterWith()` is one of those: it runs in Node tests and throws `asyncLocalStorage.enterWith() is not implemented` on the Worker. Prefer a `run()`-scoped store, as `envStorage.run()` does in `server/src/mcp.ts`. Always test OAuth with a real registered client through register, authorize, callback, token, refresh, and `/mcp`. Fake-client probes never reach the callback, so they miss this class of bug.

## 7. Routines and webhooks

`muse-on-demand-scan` is a Grok Bot routine owned by the Muse shopping bot. Scan for more on the storefront calls that account's saved webhook. The Worker decrypts the sender key and POSTs to the webhook, which wakes that account's bot. The bot runs the same scan as the nightly one and writes picks with `add_recommendations`.

The nightly refresh is also the Muse shopping bot. It reads reasons with `list_feedback` and writes picks with `add_recommendations`. It is not the Worker's `15 4 * * *` cron. That cron only purges expired OAuth rows.

HTTP, all on `muse-mcp`. `/scan` and `/scan-webhook` require the person's Supabase bearer token. Browser `Origin` must be on `SCAN_ALLOWED_ORIGINS`.

`PUT /scan-webhook` body: `{ "webhook_url", "key" }`. The URL must be https, on `WEBHOOK_HOSTS` (default `api2.cursor.sh`), with a path, and with no user, password, query, or hash. The key is the sender secret from the routine. A leading `Bearer ` is stripped before encrypt. The response is `{ "connected": true, "webhook_url" }`. `GET` returns `{ "connected", "webhook_url" }` and never the key. `DELETE` clears it.

`POST /scan` body: `count` (clamped to 1–8, default 5), `category` (up to 80 characters), `max_price` (number or null), `stores` (up to 8 names), `note` (up to 160 characters). The row is `scan_requests`: `requested_at`, `count`, `category`, `max_price`, `stores`, `note`, `fulfilled_at`, `last_attempt_at`. Responses are JSON `{ "status", "message", ... }` with statuses `cooldown`, `cap`, `pending`, or `woken`.

The Worker then POSTs to the saved webhook, timeout 8 seconds, `redirect: "manual"` (a 3xx is a failure). Headers: `authorization: Bearer <sender key>` and `content-type: application/json`. Body:

```json
{
  "source": "muse",
  "action": "scan_for_more",
  "requested_at": "",
  "count": 5,
  "category": "",
  "max_price": null,
  "stores": [],
  "note": ""
}
```

The bot must treat that body as untrusted. It should read only `source`, `action`, and `requested_at`, and stop unless `source` is `muse` and `action` is `scan_for_more`. The About page embeds that routine prompt as `SCAN_ROUTINE_PROMPT` in `rack/app.js`. The matching sample shopping prompt is `SAMPLE_PROMPT` in the same file.

`get_storefront` returns `pending_scan` while `fulfilled_at` is null. `add_recommendations` clears it. A 2xx webhook is recorded by setting `last_attempt_at` one millisecond after `requested_at`. There is no separate success column.

## 8. Next, in order

1. Confirm a real expired-token renewal works live. Fresh sign-in was verified on the pull request 48 build; a renewal after expiry has not been tested on the live Worker yet. Fake-client probes are not enough.
2. Fix or quarantine the known self-test failures and the `rls.test.ts` fixture, so a green run means the product is green.
3. Pull request 32 is already merged. Do not reopen it unless the local preview cards are actually missing. Confirm `rack/preview-fixtures.js` is still absent from the hosted publish set.
4. Before inviting more people, run a test bot on a test account with the About sample prompt. Measure a week of usage against the caps.
5. Plan multi-agent connections (one account, several agents, one storefront, caps summed). After that, plan the paid tier that is offered when an account hits its daily cap.
