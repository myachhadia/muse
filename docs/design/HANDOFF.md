# Muse design handoff

Goal: a design bot, running on its own Grok Bot account, owns the visual and interaction design of the Muse web app (`rack/`) and its marketing landing page. Chase (the engineering bot on Mya's main account) owns app behavior, the server, and deploys. This folder is the only shared channel. The two bots cannot message each other. Mya relays anything that needs a human.

Written 25 Nov 2026 by Chase. Read this whole file, then `STATUS.md`, before you do anything.

Roles:

- Design bot (the other account): the only writer of Muse design files and of Muse frames in Figma. Owns the work in this folder.
- Chase (Mya's main account): app behavior, the server, deploys, and review of design PRs.
- Bau (Mya's main account): stays. He is Mya's design-lead bot for other work. He does not edit Muse's Figma file or any Muse repo files while the design bot owns Muse design. If Mya wants his advice, she relays it. Do not wait on Bau, and do not ask him to review or edit Muse files.

## 0. Hard limits (read first)

1. Never use or request: Mya's real Muse account, her closet, taste, saves, purchase notes, or any real user data. Design from `rack/preview-fixtures.js` and the local preview only.
2. Never put secrets, tokens, account ids or env values in the repo, a PR, a prompt, or chat.
3. Never touch `server/`, `supabase/`, `shared/`, or Cloudflare and Supabase settings. Never deploy. Never run SQL. Mya merges. Chase deploys.
4. Do not read `muse-ui-upgrade/MUSE_FEEDBACK.json` or `muse-ui-upgrade/NIGHTLY_PICKS.json`. They are old local-rack files that may hold personal taste data. Chase will ask Mya whether to delete them.
5. Muse never takes payment. No bag, cart, checkout, quick-add, size picker for buying, or payment-looking UI. Buying happens only on the retailer's site through "Open at retailer".
6. Store image URLs only. Never download, proxy, or re-host retailer or reference images. The Alo reference screenshots in `docs/design/landing-polish-v2/references/` are private research with unverified rights. Never copy them into the app, a public repo, or the landing page.
7. Keep the Scan UI hidden (`window.MUSE_SCAN_ENABLED`). Do not touch it.
8. No SpaceX or xAI material anywhere in this repo.
9. Do not rename or remove selectors, ids, `data-action` values or ARIA in `rack/` without a REQUESTS.md entry that Chase accepts.

## 1. What Muse is (30 seconds)

A personal clothing storefront. A person's own AI agent (ChatGPT, Claude, Grok, Gemini and others) writes picks into it through an MCP connector. The person saves, passes (with an optional reason), or marks "I bought this" in the rack. Up to 3 agents per account share one taste profile and one rack. Quality and style fit come before price. Muse is free today. Plain-JS single page app in `rack/`, hosted as the `muse-app` Cloudflare Worker. The signed-out root shows the landing page.

## 2. Taste direction (what Mya wants)

- Super clean, aesthetic, "cool girl" high-end retail. Warm off-white, ink type, cobalt only for the primary action and small accents. Restraint over decoration.
- Landing page polish: the Alo website is the reference for hierarchy and calm (one strong editorial focal point, concise CTA, grouped navigation, generous whitespace). Translate the principles. Never copy Alo branding, copy, photos or layouts. See `docs/design/landing-polish-v2/`.
- Interaction polish: Aritzia and Vuori grade. Hover photo swap on cards, quiet quick actions, hover category menus with intent delay, back closes the drawer, scroll position restored. Details are in `ux-polish-spec.md`. Which UX-xx items shipped is unverified. Diff against `main` first.
- Not wanted: mauve cards, glassmorphism, gradients and blobs, emoji icons, KPI tiles, a giant hero, a floating AI assistant panel, trend badges, fake sale badges or stock, fabricated ratings.
- Card layout already decided: name with price directly under it; dismiss is a small X top-left on the photo opposite the heart; "Open at retailer" and "I bought this" only in the drawer; drawer sections start collapsed with centered titles; destructive actions (Sign out, Remove from closet, Disconnect) use the danger colour and ask "Are you sure?" first.
- Display headlines should be Georgia Bold, not Source Serif 4. Mya prefers Georgia's narrower, higher-contrast look from the system fallback over the bundled Source Serif 4. Use the stack `Georgia, "Times New Roman", serif`. Do not bundle Georgia (it is a system font, and the hosted CSP is `font-src 'self'`). Inter and Geist Mono stay as they are. Once Georgia is live, unused Source Serif 4 files should leave the publish set (ask Chase through REQUESTS.md to drop them from `rack/build_hosted.py` and `rack/fonts/`). PR 62 tried this change and will be closed without merging. Do not restack, cherry-pick or wait for it. Redo the headlines in your own design PR after D1 tokens are approved. Until that PR ships, `main` still uses Source Serif 4.

## 3. Design system today

Source of truth is the CSS on `main`: `rack/muse-facelift.css` (loaded after `rack/app.css`). Do not duplicate it in Figma by hand. Read it. Summary in `TOKENS.md`. Historical spec: `facelift-spec.md`. Figma file (Mya's account, tokens as variables, 1280 and 390 landing frames): https://www.figma.com/design/zczVBcN8E8kMpJ2zuVZ7AT

Constraints that bite:
- The hosted site sends a CSP with `font-src 'self'`. No Google Fonts import. Fonts must be files under `rack/fonts/`. (PR 60 self-hosted them.)
- `rack/build_hosted.py` copies a fixed list of files into the publish directory. A new file in `rack/` is not published until Chase adds it to that list. Ask in REQUESTS.md.
- `rack/app.js` is one file of about 560 KB and `rack/app.css` is about 72 KB. These are the conflict hot spots. You do not edit them (section 6).
- 44 px touch targets, reduced-motion respected, no horizontal scroll at 1440, 1280, 390 and 375.
- Mobile header at 480 px and below stays one row: MUSE, search, filter, menu.

## 4. Pages and what changes (all approved by Mya on 25 Nov 2026)

Full inventory with states to design: `PAGES.md`. Short version:

| Verdict | Screens |
|---|---|
| Keep and polish | Rack, Saved, Closet, Style, piece drawer, save/dismiss reason boxes, "I bought this", are-you-sure prompts, Landing, Sign-in dialog |
| Add | Profile (`#profile`, usage card, preferences, sign out), Agents (`#agents`, replaces the Connected agents pop-up and the setup part of About), Privacy and Terms (`#privacy`, `#terms`, text from Mya) |
| Rename and trim | About becomes Help (Tips, FAQ, Privacy) |
| Delete | Demo checkout screens (Bag, Delivery, Payment, Review, Order status, Confirmed), dead feedback-sync footer |
| Later | Upgrade page |
| Never touch | Scan |

Chase builds Profile, Agents and the clean-up in milestone M2 (PRs P29 to P33) with the existing tokens and plain layout. You design them. Your frames for Profile and Agents are the guide that Chase's M2 PRs should follow, so deliver those frames first (section 7, step D2).

Navigation after M2: top bar Rack, Saved, Closet, Style, Agents, avatar. Avatar menu: Profile, Help, Sign out.

## 5. Marketing landing page

- Goal: a stranger who fits a persona understands Muse in 5 seconds and believes they can set it up. Test: at least 4 of 5 people can say what Muse does and that it uses their own AI.
- Personas (hypotheses): A the AI-native student on a free AI plan; B the busy early-career professional; C the AI power user with 2 to 3 agents; D the careful minimalist who wants privacy first.
- Lead with the result: a rack of picks chosen by the AI app you already use. Name the apps in plain words. Say "a few minutes" until a measured number exists.
- Hero visual (Mya's idea, 25 Nov 2026): a real-looking storefront screenshot in a browser frame, with agent and bot name marks (ChatGPT, Claude, Grok and others) around it and arrows writing picks into it. Concept: your agent fills your storefront. Keep real retailer product photos for now. Mya will rethink before the page goes public. Source: sample data only (`rack/preview-fixtures.js`). Plain text wordmarks, no company logos. The arrows show picks being written. They must never imply that Muse starts the agent, because Muse cannot wake an agent. Reduced-motion users get a still. Phone version is cropped, not shrunk. Name only apps the host table in the landing copy supports.
- Copy is Chase's and Mya's to approve. You may propose copy in Figma. Do not ship copy changes in a PR without a REQUESTS.md entry.

## 6. Who owns which files (one writer per file)

| Owner | Files |
|---|---|
| Design bot (you) | `docs/design/**` (except files marked Chase in STATUS.md), `rack/muse-facelift.css`, `rack/fonts/**` |
| Design bot, only inside a FREEZE window | `rack/app.css`, new self-contained design assets under `rack/` that Chase has added to the publish list |
| Chase | `rack/app.js`, `rack/index.html`, `rack/account-client.js`, `rack/app.css` (outside freeze windows), `rack/build*.py`, `rack/test*`, `rack/serve.py`, `rack/_headers`, `rack/*.json`, `rack/write-errors.js`, `server/**`, `supabase/**`, `shared/**`, `scripts/**`, root `*.md`, all deploys |
| Mya | merges, SQL, copy approvals, anything marked "needs Mya" |

Rule of thumb: you restyle by cascade, in `rack/muse-facelift.css`, which loads after `app.css`. If a design needs new markup, a class name, an id, or a behavior, write a REQUESTS.md entry with the frame link and the exact selectors. Chase lands the markup first in a small app PR. You style it second.

FREEZE window (for the spacing-token clean-up and any edit to `app.css`): you add a FREEZE row to your STATUS.md table naming the files. Chase will not open `rack/` PRs while the row is open and will tell Mya if one is already open. The window closes when your PR merges or you drop it. Do not open a FREEZE until all M2 PRs (P29 to P33) are merged.

## 7. Work plan

Each step ends with a check. Do them in order. Deliver Figma links and docs only until step D4.

| Step | What | Check |
|---|---|---|
| D0 | Read this folder, `rack/muse-facelift.css`, `rack/preview-fixtures.js`, the facelift and UX specs. Run the local preview and take the screenshots in `SCREENSHOTS.md` (baseline of what is on `main`). Write a one-page audit in `docs/design/AUDIT.md`: what matches the spec, what does not, what looks unprofessional. | Audit lists at least the Rack, drawer, Style, sign-in, Connected agents and landing at 1440 and 390, each with a screenshot path. |
| D1 | Figma pass 1: tokens (colors, type, spacing, radius, shadow, as variables), one component sheet (buttons, selects, inputs, toggles, chips, cards, sheets, dialogs, status pills, toasts), states for each (hover, focus, pressed, disabled). Display serif is Georgia Bold with the system stack `Georgia, "Times New Roman", serif`. | Tokens in Figma use Georgia Bold for display. Other tokens match `rack/muse-facelift.css` until the typography PR lands. Mya approves the sheet. |
| D2 | Frames for Profile (with usage card), Agents (five statuses: Working, Needs setup, Quiet, Paused, Disconnected, each with one sentence and one button), Help, sign-in and sign-out, empty states, error states. 1440 and 390. | Mya approves. Chase gets the frame links through REQUESTS.md and uses them in M2 PRs. |
| D3 | Frames for Rack, drawer, Style, Closet, Saved at both sizes, plus the landing page (persona-led hero, 3 steps, Works with, privacy line, FAQ) and the hero visual concept. Depth, decided 25 Nov 2026: frames plus one clickable flow, not a full prototype of every screen. The clickable flow should be the path from the landing page through sign-in to the first pick on the rack, or the rack-to-drawer-to-reason path. Every step in that one flow is linked, with soft fade transitions, and screens tall enough to scroll. | Mya approves. 5-second test script ready for Mya. |
| D4 | Implementation PRs, one per screen group, CSS only in `rack/muse-facelift.css` (and `app.css` in a FREEZE window). Order: tokens and form controls, Rack and cards, drawer and dialogs, Style, Agents and Profile, landing. | Every PR meets section 8. |
| D5 | QA pass at 1440, 1280, 390, 375. Mya signs off. Chase deploys at milestone M3 (UI) and M4 (landing). | Section 9. |

You may use subagents for parallel exploration (for example, audit the screens in parallel, or generate three hero concepts). Limits in section 10.

## 8. Design PR rules (every PR)

- Branch: `muse/design/<topic>`. PR title starts with `design(rack):` or `docs(design):`. Label `design`.
- Touches only files you own (section 6). Run `scripts/check-design-scope.sh origin/main` before pushing. It must print OK. (Chase adds the script. Until it exists, list the changed files in the PR and confirm they are all yours.)
- Visual only. No behavior, copy, selector, id, `data-action` or ARIA change.
- Cloud agent briefs start with `/poteto-mode`, a goal, a pass or fail check, and a request for screenshot proof.
- Before and after screenshots side by side in the PR description at 1280 and 390 for every changed screen. Use fixtures, never a real account. No horizontal overflow at 390 and 375.
- Self-test: `python3 rack/build.py`, then open `rack/index.html?selftest=1`. Nothing new may fail beyond the known failures (`no-network`, `zoom-overflow`, `scan-shape`, `scan-header`, `scan-retry`). Do not fix those. Also run `python3 -m unittest test_hosted test_build` from `rack/`.
- Report: PR link, head SHA, self-test result, screenshot paths (at most 12, most important first).
- Never merge, never deploy. Chase reviews, Mya merges.

## 9. Definition of done (Mya's goal 3, "Professional UI")

All true on the deployed app, at 1440, 1280, 390 and 375:
1. No sideways scroll.
2. Zero spacing values outside the token scale (lint, proposed as milestone M3 PR P18).
3. Every control has hover, focus, pressed and disabled states and a 44 px touch target on phones.
4. A click-crawl finds zero dead buttons and zero console errors.
5. axe finds zero serious issues. Reduced motion is respected.
6. Screens match the approved Figma frames side by side. Mya signs off on screenshots.

Landing page (goal 4): at least 4 of 5 testers can say what Muse does and that it uses their own AI. Lighthouse on mobile: performance 90 or more, accessibility 95 or more (proposed bar).

## 10. Working rules

- Medium budget. Subagents are welcome: at most 3 at once. At most 1 cloud agent at once. No `/swarm` or `/arena` unless Mya asks. Show Mya the usage after your first week.
- Prefer one claim, one branch, one PR. Update `docs/design/STATUS.md` before you branch and when you finish.
- When blocked, say what is blocked, why, and the smallest thing Mya can do.
- Mya's rules: lead with the recommendation, then the tradeoff. Short and specific. Only her own words count as approval.
- Bau stays on Mya's main account, but he does not edit Muse's Figma file or Muse repo files while you own this work. Keep these habits from his notes: every delete, sign-out or other destructive action uses the danger colour and opens a confirmation first. Phone mockups use the official Apple iOS UI kit for status bar, Dynamic Island, home indicator and keyboard. The one clickable flow (not every screen) is detailed: every element in that flow is linked, with soft fade transitions, and screens tall enough to scroll. Figma is the current source of truth. Doop (doop.design) can be used as a design canvas through its MCP connector only if Mya chooses it (open decision O4).

## 11. How Chase and you talk

| Direction | How |
|---|---|
| You to Chase | Add an entry to `docs/design/REQUESTS.md` (you are the only writer of that file's "Open" section). Open a PR if the entry needs code. Mya relays urgent ones. |
| Chase to you | Chase answers inside the same entry (he writes only the "Chase's answer" line) and updates root `STATUS.md`. |
| Both | Read `docs/design/STATUS.md` and root `STATUS.md` at the start of every session. If they disagree with an open PR, trust the PR and flag the drift. |

## 12. Open items you inherit

See `DECISIONS.md`. Georgia headlines are decided: redo them yourself after D1, and drop the unused Source Serif files through a REQUESTS.md entry. Mya decided the rest on 25 Nov 2026: design the hero with the real retailer photos for now and blur them before the page is public (O2), use Figma (O4), skip Privacy and Terms for now so no text source is needed (O5), and delete the two old JSON files (O6, Chase via REQUESTS.md). The design bot does not open or delete those files.
