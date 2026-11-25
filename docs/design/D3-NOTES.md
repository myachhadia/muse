# D3 HTML prototype notes (25 Nov 2026, fixtures only)
Prototype: `muse-d3-prototype.html` (self-contained; photos and logos inlined). Source: `src/proto.html` + `screens/src/app.js` + `screens/src/screens.css`, build `src/build.py`. Renders: `src/shot.mjs`. Click-through: `src/flow.mjs` (landing → sign-in → rack → drawer → reason) and `screens/src/flow.mjs` (Saved, Closet, Style against the merged file).
Routes: `#landing` → `#signin` (→ `#code`) → `#rack` → `#drawer` → `#reason`, plus `#saved`, `#closet`, `#style` (and `#saved-empty`, `#closet-empty`, `#style-empty`; drawers `#saved/<id>`, `#closet/<id>`, `#style/<id>`; dialogs `#saved/<id>/pass`, `#saved/<id>/bought`, `#closet/<id>/remove`, `#closet/add`, `#style/del-<rowid>`, `#signout`). Back, scrim, Esc and browser Back return one step. Screens fade 200ms; no transition under `prefers-reduced-motion`. Agents and Profile link out to `../d2/d2-preview.html#agents` and `#profile`. Help in the avatar menu goes to the landing `#faq`.
No photo is reused for two different pieces on one screen. On desktop the piece drawer may show the same photo as the card behind the scrim; on phones the drawer is full-screen so the photo appears once.

## Decisions (Mya, 25 Nov 2026)
- Sign-in: Google first, email code as backup. Text-only Google button (no logo) is fine.
- Phone drawer is full-screen so the photo only shows once.
- Lead agent is the first agent you connect. You can change it in Agents. Style note: "Closet scout writes this summary because it was your first agent. Change your lead agent in Agents." with "Agents" linking to the Agents screen.
- "In your words" is removed from Style. Muse no longer supports a personal free-text preference field. Chase is aware. The optional free-text box in the Pass and I bought this dialogs stays ("Or say it in your own words", Skip allowed).
- Closet page title is "My Closet", not "Your closet". Nav stays the short label "Closet". Coming-later copy ("More from your closet.", "Your closet helps your agents…") is unchanged.
- Keep the Bought filter on Style (tabs are All, Saved, Passed, Bought).
- On phones, Rack and Saved live in the avatar menu with Closet, Style and Agents (one-row header: MUSE, search, filter, menu).
- Closet totals (Pieces, Spent and Saved) count every piece in My Closet, including pieces you added yourself.

## CSS for a follow-up PR (`rack/muse-facelift.css`)

### Rack, cards, drawer
- Cards: `.card .dismiss-photo` to `left: var(--space-2)`; `.card .save` `right: var(--space-2)`; `top: var(--space-2)`; 36px disc in 44px target; drop the 6px/46px/5px offsets.
- Price: hide `.price-off`; compare-at = `<s>` in `--color-muted`, text-small.
- States: saved = filled ink heart; bought = well "Bought" tag under price; passed = photo at .35 opacity with "Passed / Undo" centred, meta at .55.
- First pick: 1px ink ring offset 3px on `.photo` + "New" surface pill bottom-left; coach row above the grid (surface, border, radius-md).
- No-photo: flat well `#F2F0EB` + Georgia name (replaces `.type-card` gradient).
- Rack header: solid surface, pill search on subtle, current nav = well pill, orb; ≤720px one row MUSE · search · filter · orb menu (Rack, Saved, Closet, Style and Agents all live in that menu).
- Toolbar: chips 36px pill, selected ink; chips scroll sideways inside their row on phones. `.fld` / `.sel` for sort and closet filters (44px, radius-sm).
- Grid: 4 cols, 48/24 gap at 1280; 2 cols, 32/12 gap at 390.
- Drawer: 480px right sheet, radius-lg left corners, shadow-l, flat scrim (no blur), full-bleed on phone; back link top-left, heart top-right; primary "Open at <retailer>" full width 52px, then "I bought this" + "Pass"; sections collapsed with centred titles; reason block on subtle with Georgia quote. Closet drawer adds a danger-outline "Remove from closet".
- Dialogs (`.dlg` / `.dialog`): 440px, radius-lg, padding space-8; phone bottom-aligned with stacked 48px buttons. Toast: inverse, 48px, 6s, Undo underlined; on ≤720px full width minus 24px with safe-area offset.
- Screen fade: opacity 200ms `var(--ease-standard)`, off under reduced motion.

### Landing (rev 3, 25 Nov)
- Type-led hero unchanged (kicker, Georgia Bold 80/84 and 44/48, lead, CTAs, fine print, canvas→well gradient). Official AI app marks float around the type at 1280 as surface pills, slightly larger (42px tall, 24px mark, 15px label, no blur) and scattered (Claude mid-left; ChatGPT high-right near the headline; Copilot mid-right; Grok inset lower-left; Gemini low-right). On 390 they become a slightly staggered centred wrap row between the lead and the CTAs. The Works-with row is now a single line: “Works with any AI app that supports custom connectors (MCP).” (HANDOFF.md: “MCP connector”). The old logo list and “Up to three at once, sharing one rack” are gone; the three-agent cap lives on the fourth feature card. Logo files live in `src/logos/` (see SOURCES.md). Do not redraw or recolor them.
- Features (`#features`, rev 3): 4-col grid at 1280, stacked 1-col on phone. Titles are Georgia Bold 20/24, white-space nowrap, and all four fit on one line at 1280: "Picks with a reason", "It learns your taste", "Your closet, stored", "Add up to three agents" (24/28 on phone). `.viz` is 408px at 1280 so the rack 2×2 (names + prices) is not cropped; auto/min 300 on phone; padding space-4, content centred. Tile names/prices sit 8px below photos. Learning callouts are a 3-col grid, chips width 100% and top-aligned to the tile; the pass reason wraps. One centred stem+arrow into the notes panel (no 3 connector lines). Agent rows use the official app logo in place of the orb + app-name subtitle, then stack into the shared "Your style · shared by all three" panel.
- How-it-works still follows as 3 short steps that do not repeat the cards.
- Sign-in: page-style card 440px, Google secondary + email primary, 6 code boxes in Geist Mono 22px.

### Saved, Closet, Style
- Saved: same card grid as the rack, plus category chips with counts and Sort (Newest / Price / Brand).
- Closet: stats row (`.stats` / `.stat`) for Pieces, Spent, Saved; source chips; `.filters` (Category, Subcategory, Brand, Color, Sort); `.insights`; `.soon-panel` (dashed, outfits and scheduling "Coming later"). On phones, filters collapse into a `.fgroup` disclosure the filter icon opens; stats stack into one card.
- Style: `.page` max-width 880; `.panel` surface + 1px border + radius-md, padding space-8 (space-5 on phone); summary Georgia 400 26/36 (22/32 on phone); `.attrib` + lead-agent pill; `.sum-share` note with an underlined Agents link; `.reasons` / `.rlist` / `.rrow` with a always-present 56×72 thumb slot (48×64 on phone), kind + date, inline Edit reason, danger-hover delete.

Full rule listings: landing and rack styles live in `src/proto.html`; Saved, Closet and Style additions live in `screens/src/screens.css` (inlined into the prototype at build).

## REQUESTS.md candidates (Chase)
1. **Card markup (rack and Saved):** move `.dismiss-photo` before `.save` (or a class) so the X can sit top-left; add a passed/undo state and a "Bought" tag; Saved uses a filled ink heart that unsaves. Add Saved sort (Newest / Price / Brand) and category chips with counts (Saved has no toolbar today).
2. **First-pick flag** (first item ever written, or first since sign-up) + coach row copy + "See why" opening the drawer with "Why this piece" expanded.
3. **Rack drawer:** "Pass" button, "Picked by <agent name>" pill, reason attribution (agent + app + date), Esc/scrim/back close (UX spec), Fit and details section.
4. **Landing:** type-led hero markup (kicker, h1, lead, CTAs, fine print), floating official app-mark pills (`.floats` / `.float`), Works-with row, and the `#features` section: 4 `<article class="feat">` each with `.viz` (native HTML mini UI with live text, `role=img` + `aria-label`) and `.feat-body` (h3 + p). Official logo files (ChatGPT, Claude, Grok, Gemini, Copilot) will need to ship with the landing (`src/logos`, see SOURCES.md) — confirm legal/brand-use with Mya before production. Sample photos in the visuals use 11 distinct fixture URLs (no repeats on the page); Chase should source real hero-safe ones. Agent rows should use the official app logo + the agent display name, with status from connected-agents data when/if shown live. New copy (needs Mya + Chase approval), FAQ, privacy panel; reduced-motion still.
5. **Sign-in:** Google button as the main path, email code as the backup (Mya, 25 Nov 2026). Text-only Google button is fine. (Supersedes the open DECISIONS vs PAGES conflict.)
6. **Fixtures:** several photos don't match their titles (merino crew = poncho, cropped poplin top = handbag, linen midi dress = clothes rail, exercise dress = gym group) — swap preview image URLs. Closet also needs sizes and colors on fixtures, and a no-photo treatment for pieces added by hand (`preview-belt` already has no photo).
7. **Landing privacy copy:** "Muse never sells your data" style claims are not in the prototype; privacy lines used are factual — confirm wording.
8. **Closet: one grid with a source filter.** Today Closet has two blocks (purchases, "Pieces you added"). The design merges them into one grid with chips All / Bought / Added by you, and the same Category / Subcategory / Brand / Color / Sort filters on both. Needs a `source` per row (bought | added), a `paid` price, `color`, `size`, `bought_at` and `added_at`. `closetRows()` should include added pieces. Subcategory stays disabled until a category is chosen.
9. **Closet totals:** Pieces, Spent and Saved all count every closet piece, including pieces you added (Mya, 25 Nov 2026). Use the paid price when the piece was marked bought, otherwise the listed price; Saved is still versus original / compare-at prices. Today the app only totals purchases — extend the counters.
10. **Closet insights** "Why you bought" (today "Purchase reasons"): top reason labels from bought rows, at most two or three short labels.
11. **Remove from closet** confirm: keep "Remove this piece from your closet?". The added body line ("Your agents will stop treating it as something you own.") is design copy — confirm it is true.
12. **Add a piece** dialog: same fields as `#add-piece` today minus the Subcategory select (design drops it; Chase can keep it). Primary = "Add to closet"; Cancel as a secondary button (today a text button). No-photo pieces render the flat well with the Georgia name.
13. **Style:** (a) Replace the "training data" caption with "Your agents learn from every reason you leave." (b) Show who wrote the summary: agent name + app, a "Lead agent" pill and update date; needs `style_summary_author` and which agent is the lead. Note copy: "<agent> writes this summary because it was your first agent. Change your lead agent in Agents." with Agents linking to `#agents`. (c) Drop `ownWordsForm` / "In your words" from Style (Mya, 25 Nov 2026). (d) Reasons: rename "Dismissed" → "Passed"; add a Bought tab; always render the 56px thumb slot; "Add a reason" when blank; delete uses a confirm dialog instead of the inline "Delete this? Yes / Cancel". (e) The name form ("What should Muse call you?") leaves Style; D2 Profile owns "Name on your cards".
14. **Drawer from Saved, Closet and Style rows:** `data-action="open"` on the row title and thumb (Style rows today link out). Style-row drawer shows "Your reason" + Edit reason; passed pieces show "Undo pass".
15. **Reason dialogs** for Pass and I bought this: chips + one 140-char optional note, Skip allowed (Mya kept this free-text box). Sample chips in the design are placeholders; real chips come from the app's reason list.
16. **Undo toast** after Save / Unsave / Pass / Remove / Delete: 6s, Undo underlined. Needs an undo for each mutation.
17. **Phone nav:** Rack, Saved, Closet, Style and Agents all live in the avatar menu (one-row header: MUSE, search, filter, menu). The filter icon opens Closet's Filters disclosure or jumps to Saved's chips. Style has no filter icon.
18. **Lead agent:** the first agent you connect is the lead by default; you can change it in Agents (Mya, 25 Nov 2026). Needs a `lead_agent_id` (or equivalent), set on first connect, and a "Make lead agent" control on each non-lead Agents card (short confirm: this agent will start writing the Style summary). The current lead card shows the "Lead agent" pill and no button. If the lead has been changed, the Style note should say they are the lead (not "first agent") — confirm exact wording when reassignment ships.
19. **Design-written copy** still needing approval where not already decided: the Closet coming-later panel, empty-state lines, toast and dialog lines. Lead-agent note, page titles and Closet totals wording are decided.

## 5-second test script (D3 acceptance)
Show landing-1280.png (or 390 on a phone) for 5 seconds, then hide. Ask: 1) What does Muse do? 2) Whose AI picks the clothes? 3) Does Muse sell you the clothes? 4) What would you click first? Pass = 4 of 5 testers answer 1 and 2 correctly ("picks clothes for me" + "my own AI app").
