# Design status

Last updated: 2026-11-25 4:10 PM PT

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
| (none) | D4 CSS and docs PRs are open. See Waiting on Mya. | | | | |

## FREEZE windows (rack/ closed to Chase)

| Files | Reason | Opened (PT) | Closes when |
|---|---|---|---|
| (none) | | | |

## Waiting on Mya

- Approve D1 tokens and component sheet: approved 25 Nov 2026. Merged as PR #83. Component sheet in Figma is still open.
- Approve D2 frames (Profile, Agents): approved 25 Nov 2026. Merged as PR #86.
- Approve D3 frames (Rack, landing, hero): prototype signed off 25 Nov 2026. Merged as PR #87.
- D4 decisions (25 Nov 2026) are in `DECISIONS.md`: Help is Tips, FAQ, and Privacy; first-run keeps the chips and drops "What to avoid"; the rack shows a "No agent connected" banner that links to Agents.
- Merge the open D4 PRs when Chase has reviewed them. The design bot does not merge.
- D4 brief: design-bot store `muse-design/d4/D4-PLAN.md` (25 Nov 2026). It is not in this repo. D1–D3 shipped the implementation sequence that the handoff originally called D4. These PRs are the remainder.

## Waiting on Chase

- R-001 publish list and fonts check
- R-002 drop unused Source Serif 4 files now that Georgia ships in this branch, and update `rack/test_hosted.py`
- R-003 delete `muse-ui-upgrade/MUSE_FEEDBACK.json` and `NIGHTLY_PICKS.json`
- R-004 move the card dismiss control to the top-left
- R-005 seed the account avatar colour and render a photo when one exists
- R-006 `#profile` route, no orb colour picker (`data-avatar` from the user-id hash, as in R-005)
- R-007 `#agents` page replacing the pop-up
- R-008 agent status, last-pick time, and thumbnails
- R-009 real usage counters and the reset time
- R-010 pause rejects that agent's writes
- R-011 phone header moves Closet, Style, and Agents into the avatar menu
- R-012 store "Ask for a reason when I pass" (no Prices in control)
- R-013 a disconnected agent frees its slot
- R-014 ship the official app marks on agent cards (`data-app`, confirm brand use)
- R-015 lead agent field, tag, and Make lead agent control
- R-016 through R-034, D3 markup and copy (see REQUESTS.md). CSS for those classes is on main as of PR #87 and waits on the markup.
- R-035 through R-039 are in the open D4 CSS PRs (Help, first-run, empty and filters). They are not in this branch's REQUESTS.md until those PRs merge. R-035 trims Help. R-036 drops "What to avoid". R-037 keeps zero-count pills out of the tab order. R-038 makes "N of M" match the visible cards. R-039 adds the no-agent banner.

## Recently merged design PRs (keep last 8)

- PR #87 — design(rack): D3 rack, drawer, landing, Saved, Closet and Style — 25 Nov 2026
- PR #86 — design(rack): D2 Profile and Agents styles — 25 Nov 2026
- PR #83 — design(rack): Georgia headlines and D1 tokens — 25 Nov 2026
- PR #82 — docs(design): D0 baseline screenshots and audit — 25 Nov 2026

## Ownership note

Bau stays on Mya's main account and is not retired. He does not edit this folder, Muse Figma frames, or other Muse repo files while the design bot owns Muse design.

## Known issues (design)

- Display headlines on `main` are Georgia Bold (`Georgia, "Times New Roman", serif`, weight 700) as of PR #83. Georgia is not bundled. PR 62 stays closed and was not cherry-picked. `rack/test_hosted.py` still asserts `font-family: "Source Serif 4"` (R-002). That test is Chase's file. This docs PR does not change it.
- The in-page self-test on main (`d67b978`) fails only `no-network`, `zoom-overflow`, `scan-shape`, `scan-header`, and `scan-retry`. 352 passed. No new failures. Root `STATUS.md` still omits `zoom-overflow`.
- Which UX-xx items from `ux-polish-spec.md` already shipped is not fully verified. D0 saw the name open the piece, cover-fit photos, collapsed drawer sections, and confirm dialogs. Hover photo swap was not the thing under test. Detail is in `AUDIT.md`.
- The style phone query at the end of `rack/muse-facelift.css` is missing its closing brace on main. The focus PR closes it. This docs PR does not edit the stylesheet.

## Drift (checked 25 Nov 2026, 4:10 PM PT)

`origin/main` is `d67b978` (PR #87, D3). PR #86 (D2) and PR #83 (D1) are merged. `facelift-spec.md` on this branch now matches that: self-hosted fonts, Georgia Bold, X top-left, confirms already in the product. Root `STATUS.md` may still lag. Trust an open PR over this file when they disagree.

## Drift (checked 25 Nov 2026, 11:29 AM PT)

`origin/main` is `de0ae8e` (PR #85, edit preferences). PR #83 (D1 tokens) is merged. Root `STATUS.md` may still lag. Trust an open PR over this file when they disagree.

## Drift (checked 25 Nov 2026, 11:10 AM PT)

The 10:26 AM note below recorded `origin/main` as `d3555a4`. At 11:10 AM PT, `origin/main` is `313317a` (PR #79, the Agents page). Root `STATUS.md` is still behind that. Trust an open PR over this file when they disagree.

## Drift (checked 25 Nov 2026, 10:26 AM PT)

Trust the open PR if it disagrees with this file. This note is the disagreement between root `STATUS.md` and `origin/main`.

- `origin/main` is `d3555a45843eb4bc5d21e140ce5535cd579ada7c` (PR #77, the design handoff). Root `STATUS.md` still says main is `470476dd9929636f32e3857276558f19b1c297b8` and claims PR #51 (`muse/chief/handoff-status-2026-11-24`). PR #51 merged 24 Nov 2026 at 21:42 UTC. The D0 brief named `183441a7` as origin/main. That prefix resolves to a tree object, not a commit, and it is not `origin/main`.
- Root known self-test failures are `no-network`, `scan-shape`, `scan-header`, `scan-retry`. They omit `zoom-overflow`. The in-page self-test on this baseline failed exactly those four plus `zoom-overflow`. No new failures. See `AUDIT.md`.
- `docs/design/facelift-spec.md` still describes a Google Fonts `@import` and dismiss plus save together at the top right. `main` self-hosts the fonts (no `@import`). The CSS still places both controls top-right, which disagrees with the decided top-left X. The spec's "open conflict" on confirm dialogs is stale: Sign out and Remove from closet already ask "Are you sure?"
