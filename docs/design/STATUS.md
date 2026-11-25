# Design status

Last updated: 2026-11-25 10:26 AM PT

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
| Design bot | D0 baseline screenshots and audit | `muse/design/d0-audit` | opening | 10:14 AM Nov 25 | |

## FREEZE windows (rack/ closed to Chase)

| Files | Reason | Opened (PT) | Closes when |
|---|---|---|---|
| (none) | | | |

## Waiting on Mya

- Approve D1 tokens and component sheet:
- Approve D2 frames (Profile, Agents, Help, sign-in):
- Approve D3 frames (Rack, landing, hero):
- Merge:
- Other:

## Waiting on Chase

- R-001 publish list and fonts check
- R-002 drop unused Source Serif 4 files once Georgia ships
- R-003 delete `muse-ui-upgrade/MUSE_FEEDBACK.json` and `NIGHTLY_PICKS.json`

## Recently merged design PRs (keep last 8)

(none)

## Ownership note

Bau stays on Mya's main account and is not retired. He does not edit this folder, Muse Figma frames, or other Muse repo files while the design bot owns Muse design.

## Known issues (design)

- Display headlines on `main` are still Source Serif 4. The agreed direction is Georgia Bold (system stack, not bundled). PR 62, which tried this, will be closed without merging. The design bot redoes the change from scratch after D1. Do not restack or cherry-pick PR 62. D0 measured `.home-card h2` and `--text-h2` at weight 600. Georgia has no 600, so use 700.
- Which UX-xx items from `ux-polish-spec.md` already shipped is not fully verified. D0 saw the name open the piece, cover-fit photos, collapsed drawer sections, and confirm dialogs. Hover photo swap was not the thing under test. Detail is in `AUDIT.md`.

## Drift (checked 25 Nov 2026, 10:26 AM PT)

Trust the open PR if it disagrees with this file. This note is the disagreement between root `STATUS.md` and `origin/main`.

- `origin/main` is `d3555a45843eb4bc5d21e140ce5535cd579ada7c` (PR #77, the design handoff). Root `STATUS.md` still says main is `470476dd9929636f32e3857276558f19b1c297b8` and claims PR #51 (`muse/chief/handoff-status-2026-11-24`). PR #51 merged 24 Nov 2026 at 21:42 UTC. The D0 brief named `183441a7` as origin/main. That prefix resolves to a tree object, not a commit, and it is not `origin/main`.
- Root known self-test failures are `no-network`, `scan-shape`, `scan-header`, `scan-retry`. They omit `zoom-overflow`. The in-page self-test on this baseline failed exactly those four plus `zoom-overflow`. No new failures. See `AUDIT.md`.
- `docs/design/facelift-spec.md` still describes a Google Fonts `@import` and dismiss plus save together at the top right. `main` self-hosts the fonts (no `@import`). The CSS still places both controls top-right, which disagrees with the decided top-left X. The spec's "open conflict" on confirm dialogs is stale: Sign out and Remove from closet already ask "Are you sure?"
