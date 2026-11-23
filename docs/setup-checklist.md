# Setup checklist

Do these in order. The Worker is deployed. No real keys, KV ids, or account ids are in the repo.

## Deployed Worker

Checked 2026-11-20.

- Name: `muse-mcp`
- MCP URL: `https://muse-mcp.mya-chhadia.workers.dev/mcp`
- OAuth metadata returns 200: `GET /.well-known/oauth-authorization-server`
- An unauthenticated POST to `/mcp` returns 401.

`server/wrangler.jsonc` is unchanged. It still has the local issuer, the local MCP URL, and the local placeholder KV id for `wrangler dev --local`.

## Review the pull requests

1. [Pull request 1](https://cursor.com/codebase/mya-chhadia/muse/pull/1) is the remote MCP server. Merge this before pull request 3.
2. [Pull request 3](https://cursor.com/codebase/mya-chhadia/muse/pull/3) wires the rack. It is stacked on pull request 1. Merge it after pull request 1.
3. [Pull request 2](https://cursor.com/codebase/mya-chhadia/muse/pull/2) is only the `plugin/` folder. It can merge on its own.

## Supabase

4. [x] Create a free Supabase project and leave email/password auth on.

   The Muse sign-in page can also create an account. Supabase Auth → Providers → Email → Confirm email decides what Create account does.

   - Confirm email off: Create account returns a session and the page continues to the OAuth callback.
   - Confirm email on: the page stays put and says "Check your email to confirm, then sign in." The person confirms, then signs in with the same email and password. The password goes only to Supabase.

   Set Authentication → URL Configuration so confirmation emails return to the deployed Worker:

   - Site URL: `https://muse-mcp.mya-chhadia.workers.dev`
   - Redirect URLs: `https://muse-mcp.mya-chhadia.workers.dev`

   The public rack also needs its own redirect URLs. Add those in step 23 before Create account on the hosted rack can return from a confirmation email.

   A confirmation link does not include the OAuth `state` value, so it does not finish the client connection. After confirming, connect the client again and sign in.

5. [x] Prefer asymmetric JWT signing (JWKS). Set `SUPABASE_JWT_SECRET` only if the project is still on HS256.
6. [x] Apply `supabase/migrations/20261120120000_init_user_state.sql`, then `supabase/migrations/20261120143000_bot_recommendations.sql`, before any real sign-in. The storefront shows only that person's bot recommendations. An empty rack says to connect their bot. The daily cap migration in step 22 is optional and stays off until you choose it.
7. [x] Do not create or store a service-role key.

## Cloudflare Worker

8. [x] Create a Workers Free account.
9. [x] Create the `OAUTH_KV` namespace for the deployed Worker. The namespace id is not recorded here and is not committed. `server/wrangler.jsonc` keeps its local placeholder id.
10. [x] The deployed Worker uses `ISSUER` `https://muse-mcp.mya-chhadia.workers.dev` and `MCP_SERVER_URL` `https://muse-mcp.mya-chhadia.workers.dev/mcp`.
11. [x] `SUPABASE_URL` and `SUPABASE_ANON_KEY` are set with `npx wrangler secret put`. The values are not in the repo.
12. [x] Deployed with `npx wrangler deploy` using `server/wrangler.jsonc` only. `wrangler.exercise.jsonc` was not deployed.
13. [ ] Connect an MCP client and confirm a second account cannot see the first account’s storefront or saves. Pending a live test: no live two-account sign-in against the deployed Worker has been done. Only the automated isolation test exists.

## Public plugin repo

14. The empty public repo `myachhadia/muse-plugin` now exists. This environment can read GitHub and cannot push that repo.
15. Publish only these files, at the repo root: `.cursor-plugin/plugin.json`, `.mcp.json`, `mcp.json`, `plugin.json`, `LICENSE`, `README.md`, `PRIVACY.md`, `agents/muse.md`, `skills/curate-storefront/SKILL.md`, `skills/log-decision/SKILL.md`, `skills/plan-outfit/SKILL.md`.
16. Both MCP manifests in this repo use `https://muse-mcp.mya-chhadia.workers.dev/mcp`. Do not push the plugin to a public GitHub repo from here.
17. Do not push rack code, photos, catalog data, personal data, or secrets.

## Local rack

18. Apply the migration in step 6 before a real sign-in.
19. Export `SUPABASE_URL` and `SUPABASE_ANON_KEY` in the same shell as `python3 rack/serve.py`. Leave them unset to use the local fixture, which discards the password and stores none.
20. Open http://127.0.0.1:8765. This process is the local rack. The public rack is the assets Worker in the next section.
21. A public host should request `/catalog.json?public=1` so remote image URLs are stripped. The local rack keeps the private catalog. The hosted `muse-app` publish set does not include the catalog or the photos.

## Public rack (`muse-app`)

22. Daily caps are off. `DAILY_CAPS_ENABLED` in `server/wrangler.jsonc` defaults to `"false"`, so the Worker skips `consume_daily_quota` and does not need the `usage_daily` table. To turn caps on, run `supabase/migrations/20261122120000_daily_caps.sql` in Supabase, then set `DAILY_CAPS_ENABLED` to `"true"` and redeploy. That SQL adds `public.usage_daily` with forced row level security. Each account can then write 100 recommendation items and make 500 MCP tool calls per UTC day. Over the cap, the tool returns "Daily limit reached for this account; try again tomorrow" and writes nothing. Do not count them in KV. Do not create a service-role key.

23. [ ] Authentication → URL Configuration → Redirect URLs, add both of these and leave the existing MCP URL in the list:

    - `https://muse-app.mya-chhadia.workers.dev`
    - `https://muse-app.mya-chhadia.workers.dev/**`

    Site URL can stay `https://muse-mcp.mya-chhadia.workers.dev`. The rack signup asks Supabase to send the confirmation link back to the rack origin, and that origin has to be allowed.

24. [ ] Build the publish directory from the repo root. Use the public anon key. The script refuses a value that contains `service_role`, including a service-role JWT. Nothing from that build is committed. `rack/publish/` is gitignored.

    ```bash
    SUPABASE_URL="https://YOUR_PROJECT.supabase.co" \
    SUPABASE_ANON_KEY="YOUR_ANON_KEY" \
    python3 rack/build_hosted.py
    ```

    The directory contains only `index.html`, `app.css`, `app.js`, `account-client.js`, `taxonomy.js`, `local-config.js`, `account-config.json`, and `_headers`. It does not contain `catalog.js`, `serve.py`, or local photos. `account-config.json` holds the public anon key for the browser. That file stays in the gitignored directory.

25. [ ] Deploy the assets Worker yourself when the build looks right. Do not put an account id or a secret in the repo. `rack/wrangler.jsonc` names the Worker `muse-app` and points at `./publish`.

    ```bash
    npx wrangler deploy --config rack/wrangler.jsonc
    ```

    Wrangler uses the Cloudflare account you are logged in to. This checklist does not record that account id.

## Daily caps and Scan for more

Do these in order. Do not run the SQL from the app, and do not put the webhook secret in the repo.

1. In the Supabase SQL editor, run `supabase/migrations/20261123050000_daily_caps_generous.sql`. It is safe to run more than once. It sets the daily cap at 250 tool calls and 40 recommendation items, and adds `public.scan_requests` and `public.scan_webhooks` with owner-only row level security.
2. From `server/`, create the encryption secret. Paste the value when asked. Do not print it or commit it.

   ```bash
   openssl rand -base64 32
   npx wrangler secret put WEBHOOK_ENC_KEY
   ```

3. Redeploy `muse-mcp` so `DAILY_CAPS_ENABLED` is `"true"` and `/scan` is live.
4. Rebuild and redeploy `muse-app`. The rack content security policy adds `https://muse-mcp.mya-chhadia.workers.dev` to `connect-src`. It does not add `api2.cursor.sh`. The browser talks only to the rack, Supabase, and the Muse Worker. The Worker calls the webhook.

## Still open

- Supabase Free pauses after a week idle.
- Workers Free KV allows 100,000 reads and 1,000 writes a day, then fails rather than bills. Daily caps live in Supabase, not KV. The current cap is 250 tool calls and 40 recommendation items per account per UTC day, after the migration in Daily caps and Scan for more.
- Durable Objects were skipped, so there is no duration charge.
- Magic link, social login, Stripe, and affiliate feeds are not built. Stripe and affiliate feeds are seams only.
- A purchase record is an approval note. It does not place an order or take payment.
- Run these two SQL files in Supabase, in this order, then redeploy `muse-mcp`. The rack (`muse-app`) also needs a rebuild and redeploy so the Style tab and extra photos show. Until the SQL is applied, the rack still loads: it shows every reason and one photo from `image_url`.
  1. `supabase/migrations/20261122200000_feedback_reads.sql` adds `feedback_events.agent_read_at` and `public.learning_batches`. Row level security stays owner-only.
  2. `supabase/migrations/20261122210000_item_image_urls.sql` adds `items.image_urls` (https links only, at most 8). Row level security on `items` is unchanged. Muse stores the URLs and does not download the files.
  3. `supabase/migrations/20261122230000_feedback_context.sql` lets a Style-tab context note have no item. It makes `feedback_events.item_id` nullable, adds the `context` action, and keeps row level security owner-only. Run it, then redeploy `muse-mcp`. A first name does not need SQL. It is stored in Supabase Auth user metadata. Redeploy `muse-mcp` so `get_taste_summary` can return `first_name`.
  4. `supabase/migrations/20261122240000_item_subcategory.sql` adds nullable `items.subcategory` (1–80 characters, not an enum). Category `Accessories` already fits the existing category length check. Run this after the context file, then redeploy `muse-mcp`. Until it is applied, writes still succeed and the subcategory is dropped.
