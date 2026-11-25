# Requests between design and engineering

Open section: written only by the design bot. Each entry's "Chase's answer" line: written only by Chase. Move done entries to "Closed".

Entry template:

```
### R-001 <short title>
Asked (PT): 
Frame or file link: 
Need: (markup, class name, id, behavior, build-list change, copy)
Selectors involved: 
Why: 
Blocks: (which design PR)
Chase's answer:
```

## Open

### R-001 Publish list and fonts check
Asked (PT): 10:26 AM Nov 25, 2026
Frame or file link: `rack/muse-facelift.css`, `rack/fonts/`, `rack/build_hosted.py`
Need: Confirm `rack/build_hosted.py` publishes every file in `rack/fonts/` that `rack/muse-facelift.css` references, and tell the design bot the exact publish list so new design assets can be added through Chase. As of the D1 branch the stylesheet references self-hosted Inter and Geist Mono only. `copy_fonts` copies the whole `rack/fonts/` directory (woff2 and license text), not a named file list.
Selectors involved: none
Why: A new file in `rack/` is not published until Chase adds it. D1 needs the real list before any new font or asset.
Blocks: D1 typography, later design assets
Chase's answer:

### R-002 Drop unused Source Serif 4 files now that Georgia ships
Asked (PT): 10:26 AM Nov 25, 2026. Updated 11:10 AM PT: Georgia is in this branch.
Frame or file link: `rack/fonts/`, `rack/build_hosted.py` (`copy_fonts`), `rack/test_hosted.py`
Need: `rack/muse-facelift.css` on `muse/design/d1-tokens-georgia` no longer names Source Serif 4. Display headlines use the system stack `Georgia, "Times New Roman", serif`. Please drop these files from the repo so `copy_fonts` stops publishing them: `source-serif-4-latin-500-italic.woff2`, `source-serif-4-latin-500-normal.woff2`, `source-serif-4-latin-600-normal.woff2`, `source-serif-4-latin-700-normal.woff2`, `source-serif-4-latin-ext-500-italic.woff2`, `source-serif-4-latin-ext-500-normal.woff2`, `source-serif-4-latin-ext-600-normal.woff2`, `source-serif-4-latin-ext-700-normal.woff2`, and `OFL-SourceSerif4.txt`. In the same change, update `rack/test_hosted.py`. It still asserts `font-family: "Source Serif 4"` in the published CSS and still asserts those woff2 names. The design bot does not edit that test. The font files stay in this PR so the file assertions keep passing. The CSS assertion will fail until Chase updates it.
Selectors involved: `--font-display` in `rack/muse-facelift.css`
Why: Georgia is a system font and is not bundled. The hosted CSP is `font-src 'self'`.
Blocks: publish hygiene after this PR merges
Chase's answer:

### R-003 Delete the old taste JSON files
Asked (PT): 10:26 AM Nov 25, 2026
Frame or file link: `muse-ui-upgrade/MUSE_FEEDBACK.json`, `muse-ui-upgrade/NIGHTLY_PICKS.json`
Need: Delete those two files from the repo. Mya decided this on 25 Nov 2026 (O6).
Selectors involved: none
Why: They may hold personal taste data. They are not part of the design handoff. The design bot has not opened or deleted either file.
Blocks: repo hygiene
Chase's answer:

### R-004 Move the card dismiss control to the top-left
Asked (PT): 11:10 AM Nov 25, 2026
Frame or file link: `docs/design/AUDIT.md` (dismiss and save both sit top-right). Decided layout in `docs/design/HANDOFF.md`.
Need: Put the dismiss X on the top-left of the photo, opposite the heart. `rack/app.css` already has `.card .dismiss-photo { left: 4px }` and `.card .save { right: 4px }`. `rack/muse-facelift.css` still overrides the X to `right: 48px` so the two discs stay a pair on the right. This PR only snaps that offset onto the 4px scale. Please move the control in `rack/app.js` / the card markup, then tell the design bot to drop the right-hand override.
Selectors involved: `.card .dismiss-photo`, `.card .save`, `[data-action="dismiss"]`
Why: Mya decided the X is top-left. Doing it only by deleting the facelift override may be enough, and it may also disturb the hit targets. That call is Chase's.
Blocks: card layout polish after D1
Chase's answer:

### R-005 Seed the account avatar and show a photo when one exists
Asked (PT): 11:10 AM Nov 25, 2026
Frame or file link: `rack/muse-facelift.css` (avatar rules)
Need: On `button.account-nav` and `.account-initial`, set `data-avatar` to one of `sand`, `sage`, `clay`, `mist` from a stable hash of the user id. When the account has a photo URL, render an `img` inside those elements (cover, circular). Do not render initials. CSS already paints a flat orb from that attribute, hides the letter, and shows the image when it is present. Until this lands, every signed-in account uses sand.
Selectors involved: `button.account-nav`, `.account-initial`, `[data-avatar]`
Why: Mya approved a flat seeded orb (sand `#D8C6AE`, sage `#B7C0AA`, clay `#C99A82`, mist `#AFB9D9`) or a real photo. No gradient, blur, or initials. The seed and the photo element need markup.
Blocks: avatar colour variation
Chase's answer:

### R-006 Profile route, no orb colour picker
Asked (PT): 11:29 AM Nov 25, 2026. Updated 11:35 AM PT: no colour picker.
Frame or file link: `docs/design/previews/d2/d2-preview.html#profile`, `docs/design/previews/d2/profile-390.png`
Need: (markup) A `#profile` view whose root has class `page`. Account fields and a 72px orb (`.profile-orb`, or `.orb` inside `.account`). There is no orb colour picker and no control that writes `data-avatar`. Set `data-avatar` from a stable hash of the user id, the same way as R-005 (`sand`, `sage`, `clay`, or `mist`), on `button.account-nav`, `.account-initial`, and the profile orb. When the account has a photo, show that photo. The person never chooses the colour. When the current view is profile, add class `is-current` on `button.account-nav` for the current-page ring. The sign-out row opens the existing `#sure` confirm.
Selectors involved: `.page`, `.profile-orb`, `.account .orb`, `[data-avatar]`, `button.account-nav.is-current`, `#sure`
Why: D2 Profile. Mya, 25 Nov 2026: the avatar is a photo when there is one, otherwise a flat orb coloured from the user id. Users never choose it.
Blocks: D2 profile, after this PR
Chase's answer:

### R-007 Agents page replacing the pop-up
Asked (PT): 11:29 AM Nov 25, 2026
Frame or file link: `docs/design/previews/d2/d2-preview.html#agents`, `docs/design/previews/d2/agents-1280.png`
Need: (markup) Make the Agents destination a page, `#agents-page` with class `page`, and retire the Connected agents pop-up (`#agents` dialog) and the setup part of About once that page is the path. The page holds agent cards (`.agent`), per-agent settings (name, pause toggle `.tog`, disconnect opening `#sure`), a walkthrough per app (`.apps` / `.app`, or the existing `.agent-app` pills, numbered `.step` / `.step-num`, connector `.copybox` or `.agent-connector`, `.agent-prompt` left as it is), and a `.limit` banner when three seats are taken. Keep the dialog id `#agents` until the page replaces it. Do not restyle the dialog by reusing that id as the page.
Selectors involved: `#agents-page`, `.page`, `.agent`, `.apps`, `.app`, `.agent-app`, `.step`, `.step-num`, `.copybox`, `.agent-connector`, `.agent-prompt`, `.limit`, `#sure`
Why: D2 replaces the pop-up and the About setup with one page. Styles are in this PR.
Blocks: D2 agents, after this PR
Chase's answer:

### R-008 Agent status, last-pick time, and thumbnails
Asked (PT): 11:29 AM Nov 25, 2026
Frame or file link: `docs/design/previews/d2/d2-preview.html#agents-statuses`, `docs/design/previews/d2/agents-statuses-1280.png`
Need: (behavior) Compute Working, Needs setup, Quiet, Paused, and Disconnected per agent. Quiet means no write in 6 days. Put the matching class on `.agent-status`: `is-ready` (Working), `is-setup`, `is-quiet`, `is-paused`, `is-disconnected`. One sentence and one button each. The approved sentences, with that agent's own counts and dates filled in, are: Working "Wrote 4 picks today. Its last pick landed 2 hours ago." Needs setup "Connected, but it hasn't written a pick yet. Send it the first message." Quiet "No picks in 6 days. Ask it in its own app to look again." Paused "You paused it. It can't write picks until you resume." Disconnected "Its access ended on 20 Nov. Reconnect to keep its picks coming." Expose the last-pick time and the latest 3 pick thumbnails (`.thumbs`).
Selectors involved: `.agent-status.is-ready`, `.agent-status.is-setup`, `.agent-status.is-quiet`, `.agent-status.is-paused`, `.agent-status.is-disconnected`, `.thumbs`, `.pill`
Why: Mya approved the sentences and the 6-day Quiet threshold on 25 Nov 2026.
Blocks: D2 agent cards
Chase's answer:

### R-009 Real usage counters and the reset time
Asked (PT): 11:29 AM Nov 25, 2026
Frame or file link: `docs/design/previews/d2/d2-preview.html#profile`, `docs/design/previews/d2/profile-80-1280.png`, `docs/design/previews/d2/profile-100-1280.png`
Need: (behavior) Real limits and counters for picks, writes, learn, reads, edits, and rack storage, plus the reset time. The preview caps now match `rack/limits.json`: picks today 60, agents 3, writes today 40, learn 80, reads today 400, edits today 40, rack storage 500. The amounts already used on those meters are still fixture examples. Markup for the card: `.plan`, `.meters`, `.meter` (`.lead-meter` on picks), `.track`, `.fill`, and `.note` for the calm line at 80% and at 100%. The note is ink on subtle. Do not paint the meter red or cobalt at 80% or 100%.
Selectors involved: `.plan`, `.meters`, `.meter`, `.meter.lead-meter`, `.track`, `.fill`, `.note`, `#profile-reset`
Why: The usage card should show the account's real numbers. The calm note is the approved 80% and 100% treatment.
Blocks: D2 usage card
Chase's answer:

### R-010 Pause rejects that agent's writes
Asked (PT): 11:29 AM Nov 25, 2026
Frame or file link: `docs/design/previews/d2/d2-preview.html#agents-statuses` (Paused card)
Need: (behavior, server) While an agent is paused, the server rejects that agent's writes, and other agents on the account still write. The Paused sentence ("It can't write picks until you resume.") depends on this. `add_recommendations` already returns `paused` when `paused_at` is set. Confirm every write path for that grant does the same, and that the pause toggle sets and clears `paused_at`.
Selectors involved: `.tog` on the agent settings row, `.agent-status.is-paused`
Why: The Paused state has to be true on the server, not only on the screen.
Blocks: D2 paused state
Chase's answer:

### R-011 Phone header moves Closet, Style, and Agents into the avatar menu
Asked (PT): 11:29 AM Nov 25, 2026
Frame or file link: `docs/design/previews/d2/profile-390.png`, `docs/design/previews/d2/agents-390.png`
Need: (markup) At the existing phone header (480px and below, which is what a 390px phone uses), move Closet, Style, and Agents out of `#store-nav` and into `#account-menu`. The header keeps Rack and Saved, plus search, filter, and the avatar. Desktop keeps Rack, Saved, Closet, Style, Agents, and the avatar. This is a markup move, not a CSS hide: the in-page self-test still expects those three buttons inside `#store-nav` (`closet-nav`, `about-link`, `app-menu-closet`). Update those checks in the same change. The design bot does not edit `rack/app.js`.
Selectors involved: `#store-nav [data-view="closet"]`, `#store-nav [data-view="style"]`, `#store-nav [data-view="agents"]`, `#account-menu`
Why: Mya, 25 Nov 2026. On phones, Closet, Style, and Agents move into the avatar menu. The header keeps Rack and Saved.
Blocks: D2 phone header
Chase's answer:

### R-012 Store "Ask for a reason when I pass"
Asked (PT): 11:29 AM Nov 25, 2026
Frame or file link: `docs/design/previews/d2/d2-preview.html#profile`
Need: (behavior) Persist the preference "Ask for a reason when I pass". Passing stays optional and Skip still works. "Show bought pieces on the rack" already exists (`#show-purchased`). Do not add a "Prices in" control. Mya removed it on 25 Nov 2026.
Selectors involved: `.pref`, `.tog`
Why: The pass-reason prompt should follow a saved preference. Prices in is not part of Profile.
Blocks: D2 preferences
Chase's answer:

### R-013 A disconnected agent frees its slot
Asked (PT): 11:29 AM Nov 25, 2026
Frame or file link: `docs/design/previews/d2/d2-preview.html#agents`, `docs/design/previews/d2/agents-disconnect-1280.png`
Need: (behavior, server) A disconnected agent does not count toward the 3-agent cap, on the Agents page and on the server, as soon as it is disconnected. The page count in `agentsPage` already ignores a grant whose status is disconnected. The server `countConnections` path should ignore disconnected grants too, so a new agent can connect without waiting.
Selectors involved: `#agents-cap`, `.limit`
Why: Mya, 25 Nov 2026. A disconnected agent frees its slot right away, so it does not count toward the 3.
Blocks: D2 agent limit
Chase's answer:

### R-014 Ship the official app marks on agent cards
Asked (PT): 12:25 PM Nov 25, 2026
Frame or file link: `docs/design/previews/d2/d2-preview.html#agents`, `docs/design/previews/d2/logos/`, `docs/design/previews/d2/logos/` is the preview copy only
Need: (markup, build-list) On each agent card, set `data-app` to `claude`, `chatgpt`, `grok`, `gemini`, or `copilot`. Put the official mark in `<img class="agent-app-mark" alt="" width="20" height="20">` to the left of the agent name, inside `.agent-id`, and keep the app name as the small line under the name (`.agent-app`, for example "Claude", not "on Claude"). Ship the files from the preview folder (`chatgpt.svg`, `claude.svg`, `grok.svg`, `gemini.svg`, `copilot.png`) into `rack/` and add them to the publish list. Do not redraw them. Confirm brand use with Mya before they ship on the public site. CSS for size and alignment is already `.agent-app-mark` and `.agent-id` in `rack/muse-facelift.css`.
Selectors involved: `[data-app]`, `.agent-id`, `.agent-app-mark`, `.agent-name`, `.agent-app`
Why: The Agents cards should show the same official app mark the landing uses, at 20px, centred on the name, with the app name still in text.
Blocks: D2 agent cards, after this PR
Chase's answer:

### R-015 Lead agent on the Agents page
Asked (PT): 12:30 PM Nov 25, 2026
Frame or file link: `docs/design/previews/d2/d2-preview.html#agents`
Need: (markup, behavior) Store which agent is the lead. The first agent the person connects is the lead by default, and they can reassign it on Agents. On the lead's card, render a `.lead-tag` reading "Lead agent" in `.agent-flags`, beside the status pill. On every other card, put a secondary button "Make lead agent" (`.btn-secondary`, `data-make-lead`) inside `.settings-actions`, on the same row as Disconnect and to its left. One helper line, `.agent-lead-note`: "Your lead agent writes your style summary. The first agent you connect starts as lead." The lead is the agent that writes the style summary. Each card shows its own connection id and date.
Selectors involved: `.lead-tag`, `.agent-flags`, `.settings-actions`, `[data-make-lead]`, `.agent-lead-note`
Why: Mya, 25 Nov 2026. The first connected agent starts as lead, and the person can change it on Agents.
Blocks: D2 agent cards, after this PR
Chase's answer:

## Closed

(none)
