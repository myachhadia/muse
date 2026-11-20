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

   A confirmation link does not include the OAuth `state` value, so it does not finish the client connection. After confirming, connect the client again and sign in.

5. [x] Prefer asymmetric JWT signing (JWKS). Set `SUPABASE_JWT_SECRET` only if the project is still on HS256.
6. [x] Apply `supabase/migrations/20261120120000_init_user_state.sql`, then `supabase/migrations/20261120143000_bot_recommendations.sql`, before any real sign-in. The storefront shows only that person's bot recommendations. An empty rack says to connect their bot.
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
20. Open http://127.0.0.1:8765. Do not deploy the rack from this checklist.
21. A public host should request `/catalog.json?public=1` so remote image URLs are stripped. The local rack keeps the private catalog.

## Still open

- Supabase Free pauses after a week idle.
- Workers Free KV allows 100,000 reads and 1,000 writes a day, then fails rather than bills.
- Durable Objects were skipped, so there is no duration charge.
- Magic link, social login, Stripe, and affiliate feeds are not built. Stripe and affiliate feeds are seams only.
- A purchase record is an approval note. It does not place an order or take payment.
