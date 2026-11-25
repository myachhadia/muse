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

### R-016 Card markup for the top-left X, passed, and bought
Asked (PT): 1:30 PM Nov 25, 2026
Frame or file link: `docs/design/previews/d3/muse-d3-prototype.html`, `docs/design/D3-NOTES.md`
Need: On rack and Saved cards, put `.dismiss-photo` before `.save` (or give it a class) so the X can sit top-left. Add a passed state with "Passed" and Undo, and a well "Bought" tag under the price. Saved uses a filled ink heart that unsaves. Add Saved sort (Newest / Price / Brand) and category chips with counts. Saved has no toolbar today.
Selectors involved: `.card .dismiss-photo`, `.card .save`, `.card.is-passed`, `.passed`, `.tag`, `.price-was`, `.chip`
Why: D3 card layout. CSS for the left X, the hidden percent-off, and the passed/bought classes is in `rack/muse-facelift.css`. The passed overlay, Bought tag, and Saved toolbar wait on this markup.
Blocks: D3 rack and Saved cards
Status: open
Chase's answer:

### R-017 First-pick flag and coach row
Asked (PT): 1:30 PM Nov 25, 2026
Frame or file link: `docs/design/previews/d3/muse-d3-prototype.html` (`#rack` coach)
Need: Flag the first item ever written, or the first since sign-up. Render a coach row above the grid and a "New" pill on that card. "See why" opens the drawer with "Why this piece" expanded.
Selectors involved: `.coach`, `.card.is-first`, `.newtag`
Why: D3 first-pick treatment. CSS is shipped. The flag and the row are not in the rack markup.
Blocks: D3 rack
Status: open
Chase's answer:

### R-018 Rack drawer: Pass, picked-by, and reason attribution
Asked (PT): 1:30 PM Nov 25, 2026
Frame or file link: `docs/design/previews/d3/muse-d3-prototype.html` (`#drawer`, `#reason`)
Need: A "Pass" button, a "Picked by <agent name>" pill, and reason attribution (agent, app, and date). Esc, the scrim, and Back close the drawer. Include the Fit and details section. The reason block is a Georgia quote on the subtle surface.
Selectors involved: `.picked-by`, `.reason`, `.reason q`, `#drawer`, `.drawer-actions`
Why: D3 drawer. The 480px sheet, flat scrim, centred section titles, and 52px primary are in the facelift CSS. Pass, the pill, and the quote markup are not.
Blocks: D3 drawer
Status: open
Chase's answer:

### R-019 Landing markup, official marks, and the four feature cards
Asked (PT): 1:30 PM Nov 25, 2026
Frame or file link: `docs/design/previews/d3/muse-d3-prototype.html` (`#landing`, `#features`), `docs/design/previews/d3/src/logos/SOURCES.md`
Need: Type-led hero markup (kicker, h1, lead, CTAs, fine print), floating official app-mark pills (`.floats` / `.float`), one Works-with line (“Works with any AI app that supports custom connectors (MCP).”), and `#features` as four `<article class="feat">` each with `.viz` (native HTML mini UI, `role=img` and `aria-label`) and `.feat-body` (h3 + p). Ship the logo files from `src/logos` with the landing. Confirm legal and brand use with Mya before production. Do not redraw or recolor the marks. Sample photos in the visuals use 11 distinct fixture URLs. Agent rows use the official app logo plus the agent display name. New copy needs Mya and Chase approval. FAQ, privacy panel, and reduced-motion stay.
Selectors involved: `.hero`, `.floats`, `.float`, `.works`, `.feat-grid`, `.feat`, `.viz`, `.feat-body`, `.steps3`
Why: D3 landing, rev 3, 25 Nov. The live landing is still `.home` / `.home-hero` / `.home-card`. CSS for both the live type scale and the prototype classes is in the facelift. The new structure waits on this request.
Blocks: D3 landing
Status: open
Chase's answer:

### R-020 Sign-in: Google first, email code as backup
Asked (PT): 1:30 PM Nov 25, 2026
Frame or file link: `docs/design/previews/d3/muse-d3-prototype.html` (`#signin`, `#code`)
Need: Google is the main path. Email code is the backup. A text-only Google button is fine. Six code boxes use Geist Mono.
Selectors involved: `#account`, `#account-google`, `.code-box`, `.s-card`, `.code`
Why: Decision source: Mya, 25 Nov 2026. This supersedes the open DECISIONS vs PAGES conflict. The live dialog CSS (440px card, mono code boxes) is in the facelift. The page-style sign-in and making Google the primary control are markup and behavior.
Blocks: D3 sign-in
Status: open
Chase's answer:

### R-021 Fixture photos, sizes, colors, and the no-photo piece
Asked (PT): 1:30 PM Nov 25, 2026
Frame or file link: `rack/preview-fixtures.js`, `docs/design/D3-NOTES.md`
Need: Several preview photos do not match their titles (merino crew shows a poncho, cropped poplin top shows a handbag, linen midi dress shows a clothes rail, exercise dress shows a gym group). Swap the preview image URLs. Closet fixtures also need sizes and colors. Pieces added by hand need a no-photo treatment (`preview-belt` already has no photo).
Selectors involved: `.type-card`, `.nophoto`
Why: The flat well and Georgia name are in the facelift. The fixture URLs are Chase's file. Design does not edit `preview-fixtures.js`.
Blocks: D3 rack and Closet honesty
Status: open
Chase's answer:

### R-022 Landing privacy wording
Asked (PT): 1:30 PM Nov 25, 2026
Frame or file link: `docs/design/previews/d3/muse-d3-prototype.html` (privacy panel)
Need: Confirm the privacy lines. The prototype does not say "Muse never sells your data". The lines it uses are factual. Confirm the wording before it ships.
Selectors involved: `.privacy` (prototype)
Why: Copy is Mya's and Chase's to approve. No privacy claim was added to the live landing in this PR.
Blocks: D3 landing copy
Status: open
Chase's answer:

### R-023 Closet: one grid with a source filter
Asked (PT): 1:30 PM Nov 25, 2026
Frame or file link: `docs/design/previews/d3/muse-d3-prototype.html` (`#closet`)
Need: Closet today has two blocks (purchases, and "Pieces you added"). Merge them into one grid with chips All / Bought / Added by you, and the same Category / Subcategory / Brand / Color / Sort filters on both. Each row needs `source` (bought | added), a `paid` price, `color`, `size`, `bought_at`, and `added_at`. `closetRows()` should include added pieces. Subcategory stays disabled until a category is chosen.
Selectors involved: `.closet-filters`, `.filters`, `.fgroup`, `.chip`, `#closet-grid`
Why: D3 closet. Filter and phone disclosure CSS is in the facelift. The single grid and the source field are not.
Blocks: D3 Closet
Status: open
Chase's answer:

### R-024 Closet totals count every piece
Asked (PT): 1:30 PM Nov 25, 2026
Frame or file link: `docs/design/previews/d3/muse-d3-prototype.html` (`.stats`)
Need: Pieces, Spent, and Saved count every closet piece, including pieces the person added. Use the paid price when the piece was marked bought, otherwise the listed price. Saved is still versus original / compare-at prices. Today the app only totals purchases.
Selectors involved: `.closet-stats`, `.stat`, `.stat-value`
Why: Decision source: Mya, 25 Nov 2026. The stats-card CSS is in the facelift. The counters still ignore added pieces.
Blocks: D3 Closet
Status: open
Chase's answer:

### R-025 Closet insights: short "Why you bought" labels
Asked (PT): 1:30 PM Nov 25, 2026
Frame or file link: `docs/design/previews/d3/muse-d3-prototype.html` (`.insights`)
Need: "Why you bought" (today "Purchase reasons") shows the top reason labels from bought rows, at most two or three short labels.
Selectors involved: `.insights`, `#closet-insights`
Why: D3 closet insights. The panel CSS is in the facelift. The label change is copy plus how the tops are chosen.
Blocks: D3 Closet
Status: open
Chase's answer:

### R-026 Remove-from-closet confirm body line
Asked (PT): 1:30 PM Nov 25, 2026
Frame or file link: `docs/design/previews/d3/muse-d3-prototype.html` (`#closet/<id>/remove`)
Need: Keep "Remove this piece from your closet?". Confirm the added body line: "Your agents will stop treating it as something you own." Ship it only if that sentence is true.
Selectors involved: `#sure`, `[data-action="remove-closet"]`
Why: The danger outline is already the remove control. The extra sentence is design copy and needs a yes before it is shown.
Blocks: D3 Closet
Status: open
Chase's answer:

### R-027 Add-a-piece dialog
Asked (PT): 1:30 PM Nov 25, 2026
Frame or file link: `docs/design/previews/d3/muse-d3-prototype.html` (`#closet/add`)
Need: Same fields as `#add-piece` today, minus the Subcategory select (the design drops it; Chase can keep it). Primary label is "Add to closet". Cancel is a secondary button, not a text button. A piece with no photo renders the flat well and the Georgia name.
Selectors involved: `#add-piece`, `.type-card`, `.nophoto`
Why: D3 add-a-piece dialog. Dialog width, radius, and padding are in the facelift. The label and button changes are markup.
Blocks: D3 Closet
Status: open
Chase's answer:

### R-028 Style summary, reasons, and dropping "In your words"
Asked (PT): 1:30 PM Nov 25, 2026
Frame or file link: `docs/design/previews/d3/muse-d3-prototype.html` (`#style`)
Need: (a) Replace the "training data" caption with "Your agents learn from every reason you leave." (b) Show who wrote the summary: agent name, app, a "Lead agent" pill, and the update date. This needs `style_summary_author` and which agent is the lead. Note copy: "<agent> writes this summary because it was your first agent. Change your lead agent in Agents." Agents links to `#agents`. (c) Drop `ownWordsForm` / "In your words" from Style. (d) Reasons: rename "Dismissed" to "Passed", add a Bought tab, always render the 56px thumb slot, "Add a reason" when blank, and delete through a confirm dialog instead of the inline "Delete this? Yes / Cancel". (e) The name form ("What should Muse call you?") leaves Style. D2 Profile owns "Name on your cards".
Selectors involved: `#style`, `.style-summary`, `.style-caption`, `.style-thumb`, `.sum-text`, `.attrib`, `.sum-share`, `.rrow`, `.rthumb`
Why: Decision source for dropping "In your words": Mya, 25 Nov 2026. Summary type, the 56×72 thumb, and the danger delete hover are in the facelift. The caption, the author line, the tabs, and removing the form are markup and copy.
Blocks: D3 Style
Status: open
Chase's answer:

### R-029 Open the piece drawer from Saved, Closet, and Style rows
Asked (PT): 1:30 PM Nov 25, 2026
Frame or file link: `docs/design/previews/d3/muse-d3-prototype.html`
Need: `data-action="open"` on the row title and thumb. Style rows today link out. A Style-row drawer shows "Your reason" and Edit reason. Passed pieces show "Undo pass".
Selectors involved: `.style-title`, `.style-thumb`, `.rthumb`, `.rtitle`, `#drawer`
Why: D3 drawers from the three screens. The sheet CSS is shared. The row actions are not.
Blocks: D3 Saved, Closet, Style
Status: open
Chase's answer:

### R-030 Pass and "I bought this" reason dialogs
Asked (PT): 1:30 PM Nov 25, 2026
Frame or file link: `docs/design/previews/d3/muse-d3-prototype.html` (`#saved/<id>/pass`, bought dialog)
Need: Chips plus one optional note, 140 characters, Skip allowed. The sample chips in the design are placeholders. Real chips come from the app's reason list.
Selectors involved: `#modal`, `.dialog`, `.reason-chips`, `#dismiss-note`
Why: Decision source: Mya, 25 Nov 2026, kept the optional free-text box ("Or say it in your own words", Skip allowed). Dialog size and the phone stack are in the facelift. Chip copy stays the app's list.
Blocks: D3 reason dialogs
Status: open
Chase's answer:

### R-031 Undo toast after each mutation
Asked (PT): 1:30 PM Nov 25, 2026
Frame or file link: `docs/design/previews/d3/muse-d3-prototype.html` (`.toast`)
Need: After Save, Unsave, Pass, Remove, and Delete, show an inverse toast for 6 seconds with Undo underlined. Each of those mutations needs an undo.
Selectors involved: `.undo-bar`, `.toast`
Why: The inverse bar, 48px height, underlined Undo, and the phone full-width offset are in the facelift. The 6 second timer and undo for every mutation are behavior.
Blocks: D3 toasts
Status: open
Chase's answer:

### R-032 Phone navigation in the avatar menu
Asked (PT): 1:30 PM Nov 25, 2026
Frame or file link: `docs/design/previews/d3/muse-d3-prototype.html` (`.menu`)
Need: On phones, Rack, Saved, Closet, Style, and Agents all live in the avatar menu. The header is one row: MUSE, search, filter, menu. The filter icon opens Closet's Filters disclosure or jumps to Saved's chips. Style has no filter icon.
Selectors involved: `.shop-bar`, `.menu-btn`, `.menu`, `.fgroup`, `#app-menu`
Why: Decision source: Mya, 25 Nov 2026. The one-row header CSS now runs at 720px and below. Putting Rack and Saved into that menu, and pointing the filter icon at Closet or Saved, is markup.
Blocks: D3 phone nav
Status: open
Chase's answer:

### R-033 Lead agent
Asked (PT): 1:30 PM Nov 25, 2026
Frame or file link: `docs/design/previews/d3/muse-d3-prototype.html` (`#style` note), Agents screen
Need: The first agent a person connects is the lead by default. They can change it in Agents. Needs a `lead_agent_id` (or equivalent), set on first connect, and a "Make lead agent" control on each non-lead Agents card. Short confirm: this agent will start writing the Style summary. The current lead card shows the "Lead agent" pill and no button. If the lead has been changed, the Style note should say they are the lead, not "first agent". Confirm the exact wording when reassignment ships.
Selectors involved: `.sum-share`, `.attrib`, `#agents`
Why: Decision source: Mya, 25 Nov 2026. The note CSS (`.sum-share`, underlined Agents link) is in the facelift. The field and the Agents control are not.
Blocks: D3 Style and Agents
Status: open
Chase's answer:

### R-034 Design copy still needing approval
Asked (PT): 1:30 PM Nov 25, 2026
Frame or file link: `docs/design/D3-NOTES.md` (candidate 19), `docs/design/previews/d3/muse-d3-prototype.html`
Need: Approve the design-written copy that is not already decided: the Closet coming-later panel, empty-state lines, toast lines, and dialog lines. The lead-agent note, the page titles, and the Closet totals wording are decided.
Selectors involved: `.soon-panel`, `.empty`, `.toast`, `.dialog`
Why: Copy stays with Mya and Chase. This PR does not change live copy.
Blocks: D3 copy
Status: open
Chase's answer:

### R-035 Trim Help to Tips, FAQ, and Privacy
Asked (PT): 2:20 PM Nov 25, 2026
Frame or file link: `docs/design/PAGES.md` (Help), `rack/muse-facelift.css` (D4 Help block)
Need: Cut the Help article (`#about`) down to three sections: Tips, FAQ, and Privacy. Remove "What Muse is" (including the six-node loop), "Set up my agent" (connector URL and sample prompt), and "About me". Setup and connect stay on Agents. Update the jump nav to those three links. FAQ still says "Your own words stay in In your words"; drop that clause. Leave Scan markup hidden. Do not change copy beyond that trim.
Selectors involved: `#about`, `.about-nav`, `#about-what`, `#about-setup`, `#about-tips`, `#about-faq`, `#about-privacy-section`, `#about-me`, `#about-connector`, `#about-prompt`, `.about-loop`
Why: Mya, 25 Nov 2026: Help is Tips, FAQ, and Privacy only. This PR styles that page. Removing the sections is markup.
Blocks: D4 Help
Status: open
Chase's answer:

## Closed

(none)
