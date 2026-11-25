# Decisions

## Decided by Mya (25 Nov 2026 unless noted)

- Page changes: add Profile and Agents, rename About to Help, delete demo checkout screens. Privacy and Terms are skipped for now (O5). Approved.
- Sign-in: Google sign-in, no sending domain. (Chase builds it in M2. Design the button and states.)
- Landing hero: design with the real retailer photos for now. Mya will blur them before the landing page goes public. Decided later on 25 Nov 2026 (O2).
- Agents per account: 3. Gemini and Copilot stay on the shopper list.
- Taste is learned from optional reasons on save, buy, and dismiss, and from editable Style rows. "In your words" is removed from Style (Mya, 25 Nov 2026). The optional note on Pass and I bought this stays. No separate free-text preference field.
- Cards: name with price under it; dismiss X top-left; drawer holds the retailer and bought buttons; destructive actions confirm.
- Deploys happen at milestones, not per PR.
- Display headlines: Georgia Bold, with the system stack `Georgia, "Times New Roman", serif`. Not bundled. Inter and Geist Mono stay. Unused Source Serif 4 files leave the publish set once Georgia ships. PR 62, which tried this change, will be closed without merging. The design bot redoes the headlines from scratch after D1. Decided later on 25 Nov 2026.
- Bau stays on Mya's main account. He is not retired. He does not edit Muse's Figma file or any Muse repo files while the design bot on the other account owns Muse design. If Mya wants his advice, she relays it. Decided later on 25 Nov 2026.
- Prototype depth: frames plus one clickable flow, not a full prototype of every screen. Up to 3 subagents and 1 cloud agent at a time. Decided later on 25 Nov 2026.
- Design canvas: Figma. Decided later on 25 Nov 2026 (O4).
- Privacy and Terms pages are skipped for now, so no text source is needed. Decided later on 25 Nov 2026 (O5).
- Delete `muse-ui-upgrade/MUSE_FEEDBACK.json` and `muse-ui-upgrade/NIGHTLY_PICKS.json`. Chase deletes them (R-003). The design bot does not open or delete the files. Decided later on 25 Nov 2026 (O6).
- D2 Profile and Agents, decided 25 Nov 2026:
  - A disconnected agent frees its slot right away. It does not count toward the 3.
  - Profile usage caps in the preview come from `rack/limits.json`, not the earlier placeholders. See the values below.
  - The status sentences and the 6-day Quiet threshold are approved as written in the D2 preview.
  - On phones (390), Rack, Saved, Closet, Style, and Agents all live in the avatar menu. The header is one row: MUSE, search, filter, menu. This replaces the earlier line that kept Rack and Saved in the header (Mya, 25 Nov 2026, D3).
  - Keep the preference "Ask for a reason when I pass". Remove "Prices in".
  - Profile has no orb colour picker. The avatar is a real photo when there is one, otherwise a flat orb. The colour (sand, sage, clay, or mist) comes from a stable hash of the user id. The person does not choose it. Same rule as R-005.
  - The agent name field has no "Shows as" caption. At 1280 the name text box bottom-aligns with the "Let it write picks" / "Turn off to pause" section, with no extra offset. At 390 those groups stack with the usual gap.
  - The first agent you connect is the lead by default, and you can change the lead on Agents. The lead writes the style summary. The tag is quiet ink on well, not cobalt.
  - Profile usage caps in the preview come from `rack/limits.json` (25 Nov 2026): picks today 60 (`picks_per_account_per_day`), agents 3 (`agents_per_account`), writes today 40 (`write_calls_per_account_per_day`), learn 80 (`learn_calls_per_account_per_day`), reads today 400 (`read_calls_per_account_per_day`), edits today 40 (`user_edit_calls_per_account_per_day`), rack storage 500 (`picks_stored_per_account`). The amounts already used on the meters stay fixture examples. Writes used were scaled so they stay under 40 (7, 24, and 30). `picks_stored_global` and `mcp_calls_per_day` are not on this card.
- D4, decided 25 Nov 2026:
  - Help is Tips, FAQ, and Privacy only. What Muse is, Set up my agent, and About me leave that page. Setup and connect stay on Agents. Chase cuts the article (R-035, in the Help PR).
  - First-run and Edit preferences keep the chip questions (brands, styles, fits, budget). Drop the free-text "What to avoid" step. Chase removes the step (R-036, in the first-run PR).
  - When no agent is connected, the rack shows a "No agent connected" banner that links to Agents. Chase adds the markup (R-039, in the empty-filters PR). The empty line stays.

## Open

| Id | Question | Who decides | Blocks |
|---|---|---|---|
| (none) | | | |
