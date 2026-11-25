# Design status

Last updated: (design bot writes the date and time in America/Los_Angeles)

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
| (none yet) | | | | | |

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

(Pointers to REQUESTS.md entries that are open.)

## Recently merged design PRs (keep last 8)

(none)

## Ownership note

Bau stays on Mya's main account and is not retired. He does not edit this folder, Muse Figma frames, or other Muse repo files while the design bot owns Muse design.

## Known issues (design)

- Display headlines on `main` are still Source Serif 4. The agreed direction is Georgia Bold (system stack, not bundled). PR 62, which tried this, will be closed without merging. The design bot redoes the change from scratch after D1. Do not restack or cherry-pick PR 62.
- Which UX-xx items from `ux-polish-spec.md` already shipped is not verified.
