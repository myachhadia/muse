# Muse status

Last updated: 2026-11-24 1:15 PM PT by Lane

## Live

- URLs (service / version / deploy time):
  - https://muse-app.mya-chhadia.workers.dev (`muse-app` / `90a6ddc7` / 7:24 AM PT Nov 24)
  - https://muse-mcp.mya-chhadia.workers.dev/mcp (`muse-mcp` / `5f038850` / 10:37 AM PT Nov 24)
- `main` SHA: `470476dd9929636f32e3857276558f19b1c297b8`
- Notes (outages, caps, known issues):
  - No outages or cap alerts.
  - Known self-test failures: `no-network`, `scan-shape`, `scan-header`, `scan-retry` (environmental).
  - `server/test/rls.test.ts` fixture failure.
  - Live token renewal untested.
  - Sign-up confirm-email link lands on the muse-mcp root instead of the storefront (account is confirmed; redirect target is wrong). Investigating.

## Claimed work

Claim here before you branch. Clear the row when the PR merges or you drop it.

| Owner | Task | Branch | PR | Started (PT) | Blocked on |
| ----- | ---- | ------ | -- | ------------ | ---------- |
| Lane | docs refresh | `muse/chief/handoff-status-2026-11-24` | #51 | 1:13 PM Nov 24 | |
| Claude Code | Passed card leaves the Rack, round avatar photo, agent sign-off on reasons, landing marks and flat hero | `muse/ux/pass-avatar-reason-landing` | #108 | 2:45 PM Nov 26 | |

Branch prefixes: `muse/chief/`, `muse/ux/`, `muse/auth/`, `muse/data/`, `muse/platform/`, `muse/qa/`, `muse/growth/`. Do not push to another owner's branch.

## Waiting on Mya

- Merge: #51 (`docs: refresh HANDOFF.md and add STATUS.md`)
- Deploy (which service):
- SQL to run (file path only, no secrets): none
- Other:
  - Revoke Chase's old Cloudflare token
  - Remove `user-muse` and `user-muse--test` connectors on the main account (keep `user-muse--mya-personal`)

## Recently merged (keep last 8)

- PR #50 — docs(server): commit the muse-mcp production Wrangler config — Nov 24, 12:30 PM PT — no deploy needed
- PR #49 — fix(platform): refresh Supabase before the quota check — Nov 24, 10:35 AM PT — deployed muse-mcp (`5f038850` at 10:37 AM PT)
- PR #48 — fix(platform): replace enterWith in rememberPlatformToken — Nov 24, 9:26 AM PT — deployed muse-mcp (`5f038850` at 10:37 AM PT)
- PR #47 — Add a handoff for the next engineer — Nov 24, 9:21 AM PT — docs, no deploy
- PR #44 — Let list_feedback notice an edited reason — Nov 24, 7:44 AM PT — deployed muse-mcp (`6625d8a2` at 7:48 AM PT, superseded)
- PR #45 — Collapse the piece drawer and rename the buy button — Nov 24, 7:18 AM PT — deployed muse-app (`90a6ddc7`)
- PR #46 — Bind OAuth KV calls to the real namespace — Nov 24, 7:05 AM PT — deployed muse-mcp (superseded)
- PR #43 — Edit a save or dismiss reason from Style — Nov 24, 6:45 AM PT — unknown
