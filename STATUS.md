# Muse status

Last updated: 2026-11-26 1:02 PM PT by Claude Code (Live, claims and merged only; the rest is Lane's Nov 24 text)

## Live

- URLs (service / version / deploy time):
  - https://muse-app.mya-chhadia.workers.dev (`muse-app` / `0468bc3a` / 1:02 PM PT Nov 26, from `main` `7d9b0d9`, PR #108; before it, live matched #107)
  - https://muse-mcp.mya-chhadia.workers.dev/mcp (`muse-mcp` / `5f038850` / 10:37 AM PT Nov 24; not re-checked on Nov 26)
- `main` SHA: `7d9b0d9063017d76866a5a3abd6fef474e19007a`
- Notes (outages, caps, known issues):
  - No outages or cap alerts.
  - Known self-test failures: `no-network`, `scan-shape`, `scan-header`, `scan-retry` (environmental).
  - `server/test/rls.test.ts` fixture failure.
  - `server/test/oauth-workers-als.test.ts`: 2 of 143 server tests fail on Node v26.13.1 (500 "Something went wrong" on sign-in and token exchange). Not investigated yet. Check before the next `muse-mcp` deploy.
  - Live token renewal untested.
  - Sign-up confirm-email link lands on the muse-mcp root instead of the storefront (account is confirmed; redirect target is wrong). Investigating.

## Claimed work

Claim here before you branch. Clear the row when the PR merges or you drop it.

| Owner | Task | Branch | PR | Started (PT) | Blocked on |
| ----- | ---- | ------ | -- | ------------ | ---------- |
| Lane | docs refresh | `muse/chief/handoff-status-2026-11-24` | #51 | 1:13 PM Nov 24 | |
| Claude Code | Agents page refreshes after setup, setup step spacing, closet Coming soon note, signed Style summary | `muse/ux/agents-refresh-setup-spacing` | #116 | 2:06 PM Nov 26 | |
| Claude Code | Removed agents free their slot on the server (too_many_agents) | `muse/server/free-agent-slots` | #115 | 1:58 PM Nov 26 | |
| Claude Code | Drop counts and the first-pick coach, centered reason box caret, closet reason box | `muse/ux/no-counts-no-coach` | #114 | 1:49 PM Nov 26 | |
| Claude Code | Drop the passed overlay, rack header, landing, drawer, Style and Agents polish | `muse/ux/polish-pass-header-landing-drawer` | #112 | 1:38 PM Nov 26 | |
| Claude Code | Faster pass and Undo toasts, drop See new picks, Remove agent on Agents, pass shows on Style at once | `muse/ux/faster-toasts-agent-remove` | #110 | 1:14 PM Nov 26 | |

Branch prefixes: `muse/chief/`, `muse/ux/`, `muse/auth/`, `muse/data/`, `muse/platform/`, `muse/qa/`, `muse/growth/`. Do not push to another owner's branch.

## Waiting on Mya

- Merge: #51 (`docs: refresh HANDOFF.md and add STATUS.md`)
- Deploy (which service):
- SQL to run (file path only, no secrets): none
- Other:
  - Revoke Chase's old Cloudflare token
  - Remove `user-muse` and `user-muse--test` connectors on the main account (keep `user-muse--mya-personal`)

## Recently merged (keep last 8)

- PR #108 — Let a passed piece leave the Rack, and tidy the avatar, reason sign-off, and landing — Nov 26 — deployed muse-app (`0468bc3a` at 1:02 PM PT)
- PR #50 — docs(server): commit the muse-mcp production Wrangler config — Nov 24, 12:30 PM PT — no deploy needed
- PR #49 — fix(platform): refresh Supabase before the quota check — Nov 24, 10:35 AM PT — deployed muse-mcp (`5f038850` at 10:37 AM PT)
- PR #48 — fix(platform): replace enterWith in rememberPlatformToken — Nov 24, 9:26 AM PT — deployed muse-mcp (`5f038850` at 10:37 AM PT)
- PR #47 — Add a handoff for the next engineer — Nov 24, 9:21 AM PT — docs, no deploy
- PR #44 — Let list_feedback notice an edited reason — Nov 24, 7:44 AM PT — deployed muse-mcp (`6625d8a2` at 7:48 AM PT, superseded)
- PR #45 — Collapse the piece drawer and rename the buy button — Nov 24, 7:18 AM PT — deployed muse-app (`90a6ddc7`)
- PR #46 — Bind OAuth KV calls to the real namespace — Nov 24, 7:05 AM PT — deployed muse-mcp (superseded)
