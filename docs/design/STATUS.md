# Design status

Last updated: 2026-11-25 11:10 AM PT

Single writer: the design bot and its cloud agents. Chase reads this file and never edits it. Chase's state lives in the root `STATUS.md`, which the design bot reads and never edits.

## Protocol

1. Start of every session: read this file, root `STATUS.md`, open PRs (`list_pull_requests`), and `docs/design/REQUESTS.md`.
2. Claim before you branch. Add a row to "Claimed work". Clear it when the PR merges or you drop it.
3. Branches: design work uses `muse/design/<topic>`. Engineering uses the existing prefixes in root `STATUS.md` plus `muse/app/` and `muse/server/`. Cloud agents may auto-name branches `cursor/...`. The PR title prefix (`design(rack):`, `docs(design):`) and the `design` label say whose it is. Never push to another owner's branch.
4. Design PRs touch only design files: `docs/design/**`, `rack/muse-facelift.css`, `rack/fonts/**`, and `rack/app.css` only inside a FREEZE row. Run `scripts/check-design-scope.sh origin/main` before pushing.
5. FREEZE: add a row below naming the files. Chase opens no `rack/` PR while it is open. Do not open one until all M2 PRs (P29 to P33) are merged.
6. Review and deploy: Chase reviews each design PR (scope check, screenshots, self-test). Mya merges. Chase deploys, at milestones only (M3 UI, M4 landing). The design bot never deploys and never holds Cloudflare or Supabase access.
7. Screenshots in PRs use fixtures only. Never a real account.
8. If this file and an open PR disagree, trust the PR and flag the drift here.

## Claimed work

| Owner | Task | Branch | PR | Started (PT) | Blocked on |
|---|---|---|---|---|---|
| Design bot | D1 tokens and Georgia headlines | `muse/design/d1-tokens-georgia` | (opening) | 10:54 AM Nov 25 | |

## FREEZE windows (rack/ closed to Chase)

| Files | Reason | Opened (PT) | Closes when |
|---|---|---|---|
| (none) | | | |

## Waiting on Mya

- Approve D1 tokens and component sheet: approved 25 Nov 2026. This branch applies them in `rack/muse-facelift.css`. Component sheet in Figma is still open.
- Approve D2 frames (Profile, Agents, Help, sign-in):
- Approve D3 frames (Rack, landing, hero):
- Merge:
- Other:

## Waiting on Chase

- R-001 publish list and fonts check
- R-002 drop unused Source Serif 4 files now that Georgia ships in this branch, and update `rack/test_hosted.py`
- R-003 delete `muse-ui-upgrade/MUSE_FEEDBACK.json` and `NIGHTLY_PICKS.json`
- R-004 move the card dismiss control to the top-left
- R-005 seed the account avatar colour and render a photo when one exists

## Recently merged design PRs (keep last 8)

- PR #82 — docs(design): D0 baseline screenshots and audit — 25 Nov 2026

## Ownership note

Bau stays on Mya's main account and is not retired. He does not edit this folder, Muse Figma frames, or other Muse repo files while the design bot owns Muse design.

## Known issues (design)

- This branch switches display headlines to Georgia Bold (`Georgia, "Times New Roman", serif`, weight 700). `main` still serves Source Serif 4 until Mya merges. PR 62 stays closed and was not cherry-picked. D0 measured `.home-card h2` and `--text-h2` at weight 600. Those are 700 here. Georgia is not bundled.
- Which UX-xx items from `ux-polish-spec.md` already shipped is not fully verified. D0 saw the name open the piece, cover-fit photos, collapsed drawer sections, and confirm dialogs. Hover photo swap was not the thing under test. Detail is in `AUDIT.md`.

## Drift (checked 25 Nov 2026, 11:10 AM PT)

The 10:26 AM note below recorded `origin/main` as `d3555a4`. At 11:10 AM PT, `origin/main` is `313317a` (PR #79, the Agents page). Root `STATUS.md` is still behind that. Trust an open PR over this file when they disagree.

## Drift (checked 25 Nov 2026, 10:26 AM PT)

Trust the open PR if it disagrees with this file. This note is the disagreement between root `STATUS.md` and `origin/main`.

- `origin/main` is `d3555a45843eb4bc5d21e140ce5535cd579ada7c` (PR #77, the design handoff). Root `STATUS.md` still says main is `470476dd9929636f32e3857276558f19b1c297b8` and claims PR #51 (`muse/chief/handoff-status-2026-11-24`). PR #51 merged 24 Nov 2026 at 21:42 UTC. The D0 brief named `183441a7` as origin/main. That prefix resolves to a tree object, not a commit, and it is not `origin/main`.
- Root known self-test failures are `no-network`, `scan-shape`, `scan-header`, `scan-retry`. They omit `zoom-overflow`. The in-page self-test on this baseline failed exactly those four plus `zoom-overflow`. No new failures. See `AUDIT.md`.
- `docs/design/facelift-spec.md` still describes a Google Fonts `@import` and dismiss plus save together at the top right. `main` self-hosts the fonts (no `@import`). The CSS still places both controls top-right, which disagrees with the decided top-left X. The spec's "open conflict" on confirm dialogs is stale: Sign out and Remove from closet already ask "Are you sure?"
