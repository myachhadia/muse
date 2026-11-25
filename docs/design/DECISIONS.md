# Decisions

## Decided by Mya (25 Nov 2026 unless noted)

- Page changes: add Profile and Agents, rename About to Help, delete demo checkout screens, add Privacy and Terms later. Approved.
- Sign-in: Google sign-in, no sending domain. (Chase builds it in M2. Design the button and states.)
- Landing hero: keep real retailer photos for now. Rethink before the page goes public.
- Agents per account: 3. Gemini and Copilot stay on the shopper list.
- Taste is learned only from optional reasons on save, buy and dismiss, editable Style rows, and "In your words". No free-text box.
- Cards: name with price under it; dismiss X top-left; drawer holds the retailer and bought buttons; destructive actions confirm.
- Deploys happen at milestones, not per PR.
- Display headlines: Georgia Bold, with the system stack `Georgia, "Times New Roman", serif`. Not bundled. Inter and Geist Mono stay. Unused Source Serif 4 files leave the publish set once Georgia ships. PR 62, which tried this change, will be closed without merging. The design bot redoes the headlines from scratch after D1. Decided later on 25 Nov 2026.
- Bau stays on Mya's main account. He is not retired. He does not edit Muse's Figma file or any Muse repo files while the design bot on the other account owns Muse design. If Mya wants his advice, she relays it. Decided later on 25 Nov 2026.
- Prototype depth: frames plus one clickable flow, not a full prototype of every screen. Up to 3 subagents and 1 cloud agent at a time. Decided later on 25 Nov 2026.

## Open

| Id | Question | Who decides | Blocks |
|---|---|---|---|
| O2 | Before the landing page goes public: blur retailer photos, swap for neutral sample cards, or keep them? | Mya | Hero visual, D3 |
| O4 | Figma or Doop as the design canvas on the new account? Figma is the current source of truth. | Mya | D1 |
| O5 | Privacy and Terms text source (template she edits, or a lawyer). | Mya | Privacy and Terms frames |
| O6 | Delete `muse-ui-upgrade/MUSE_FEEDBACK.json` and `NIGHTLY_PICKS.json` from the repo (may contain personal taste data; not read by Chase for this handoff)? | Mya, then Chase | Repo hygiene |
