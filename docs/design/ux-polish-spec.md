> Written by Chase on 23 Nov 2026. Interaction observations from Vuori and Aritzia. Which UX-xx items already shipped is NOT verified: diff against main before building any of them.

# Muse storefront: UX polish spec (agent-ready)

Written by Chase for Mya Chhadia, Nov 23, 2026. Research done the same evening, about 8:55–10:00 PM PT.
Audience: Cursor cloud agents working in `mya-chhadia/muse` (front end is `rack/`, server is `server/`).
Scope: small interaction and visual details that make Muse feel like a professional storefront. **Nothing here changes what Muse is.**

---

## 0. How to use this spec

* Every item has an ID (`UX-xx`). Ship items in the **PR batches in §3**, one batch per PR. Do not mix in work from other batches.
* Each item says one of **Implement now**, **Later**, or **Skip**, and why. Only build items marked Implement now unless Mya says otherwise.
* Items marked **Needs Mya's call** change something she can see beyond pure polish. Build them only after she says yes.
* Every timing is in ms. Breakpoints match the existing CSS: mobile `<=480px`, tablet `<=720px` / `<=899px`, desktop `>=900px`. Hover-only behavior must sit behind `@media (hover: hover) and (pointer: fine)`.
* **Reduced motion:** `index.html` and `app.css` (`@media (prefers-reduced-motion: reduce)`) already turn off every animation and transition. New motion must not get around that (no JS-driven animation without checking `matchMedia('(prefers-reduced-motion: reduce)')`).
* **Testing:** keep `rack/test_hosted.py` and the in-page self-test (`?selftest=1`, which needs `python3 rack/build.py` first) green. Add a self-test `check(...)` for each new behavior where the harness allows it. Before asking Mya to merge, attach desktop (1440×900) and iPhone (390×844) screenshots of every changed state.

### Hard constraints (Muse's concept, do not change)
1. Buying happens only on retailer sites, through **Open at retailer** (new tab, `rel="noopener noreferrer"`). Never add a bag, cart, checkout, size picker to buy, quick-add, or payment UI.
2. The user's own agent writes the picks. The core actions are **Save** (heart, then the "What do you like about it?" popup with Skip), **Dismiss** (with reason), and **Purchased**.
3. Views: Rack (10 categories with subcategories, from `taxonomy.js`), Saved, Closet, Style, About, and the account circle. The signed-out root shows the landing page.
4. Store **image URLs only**. Never download, proxy, or re-host images.
5. Copy speaks to the user as "you". Spacing is uniform and centered. The mobile (<=480px) header stays one row: MUSE, search, filter, menu.
6. No new SQL unless an item says so. Mya runs any SQL herself (§4).

---

## 1. Principles (what "pro" feels like, distilled from the research)

1. **Never lose the user's place.** Back, closing a drawer, dismissing a piece, and reloading all return the user to the exact spot they were at, instantly, with no visible scroll animation. (Vuori restored 96 loaded products and the exact scroll offset after a product page and Back.)
2. **Intent before motion.** Hover menus open after a short intent delay (~150–200ms) and close after a short grace period (~200ms), so passing the cursor over them never makes them flicker. (Measured on Vuori.)
3. **Instant, quiet feedback.** Hovering a photo swaps it right away. Saving gives a small confirmation. Removing a piece is animated and undoable. Motion stays at or under 200ms.
4. **State lives in the URL when it's worth sharing or going back to** (category, subcategory). Transient UI (drawer, menus) belongs in history only so that **Back closes it**.
5. **Show the count and the active filters** at all times ("9 pieces", removable chips, Clear all).
6. **Touch is not hover.** Anything shown on hover needs a touch equivalent: swipe for photos, tap for menus.
7. **Less text per card.** The photo does the work, and secondary actions stay quiet.

---

## 2. Reference observations (what I actually saw)

Method: headless Google Chrome via Playwright on the box. Pages were loaded at 1440×900 desktop and at 390×844 with an iPhone user agent and touch, and the DOM and computed styles were inspected. Everything below was observed unless marked *(inferred)*. Checked Nov 23, 2026.

### Vuori: https://vuoriclothing.com/collections/womens (fully observable)
| Behavior | What it does exactly | Evidence |
|---|---|---|
| Card photo hover | Two stacked `<img>`, both `loading="lazy"`. The second sits `position:absolute; opacity:0; aria-hidden="true"`. On hover they swap within ≤50ms (effectively instant, no crossfade). On mouse-leave they swap back. The "Best Seller" badge hides and a full-width **"Quick View"** bar appears at the bottom of the photo. | `shots/compare-vuori-card-rest-vs-hover.png` |
| Card markup | The whole card is one `<a>` with a full `aria-label` ("Name, Color, 4 colors available. $118. Press Enter to show quick view"). Name is 12px/18px #333; color and price are 12px #727272. Grid gap is 4px. Images are 4:5 (`aspect-ratio: 0.8`) on a #F8F8F8/#EDEDED placeholder. | `local/vuori-card.html` |
| Color swatches | Circles under the photo, with "Previous colors / More colors" arrows when there are many. | rest/hover shots |
| Mobile card | Horizontal **swipe between 4 photos** (JS transform, no dots). Images past the first load lazily (empty `src` until needed). | `shots/ref-vuori-m-card-swipe.png` |
| Mega-menu hover | After hovering "Women", the panel stays absent for ~150–200ms (intent delay), then fades in `opacity 0.1s cubic-bezier(.4,0,.2,1)`. After leaving, it stays open ~200ms, then fades out in ~100ms. Quickly crossing to the next nav item (~120ms) does **not** swap the panel. The page behind is dimmed. | `shots/ref-vuori-d-megamenu.png` |
| Header | `position: sticky`, 80px desktop / 56px mobile, **always visible** (no hide-on-scroll-down). | scrolled shots |
| Filters (desktop) | The "Filters" button toggles to "Hide Filters" and opens a **left sidebar** of accordions (Category, Size, Color…). The grid goes from 4 to 3 columns. The filter bar is sticky under the header on desktop and scrolls away on mobile. | `shots/ref-vuori-d-filters.png` |
| Applying a filter | Results update in place. The count changes ("Showing 697" → "Showing 70 results"). Pills appear next to the sort control: **"Leggings ×"** (aria "Remove Filter: Leggings") and **"Clear all"**. The URL updates (`?refinementList[...]=Leggings`) **without adding a history entry** (replaceState), and opening that URL fresh reproduces the filtered view. | `shots/ref-vuori-d-filter-applied.png` |
| Filters (mobile) | A left drawer about 90% wide, with Filters title, ×, and accordion rows. | `shots/ref-vuori-m-filters.png` |
| Pagination | 48 per page, a **"Show More"** button, and "Showing N results". After Show More (96 items) → product page → **Back**, all 96 items and the exact scroll position (10745px) were restored within about 1.2–3s. The URL doesn't change on Show More. | measured in `scripts/v5.py` |
| Interruptions | A Klaviyo "20% off" modal covers the page a few seconds after load. Muse should **not** copy this. | — |

### Aritzia: https://www.aritzia.com/us/en/new/this-week (partly blocked)
Aritzia's bot protection returned **HTTP 403** for its JavaScript bundles and for `curl` from the box, so the product grid never rendered in headless Chrome. It stayed on 24 skeleton tiles, and the screenshot is black behind the cookie banner (`shots/ref-aritzia-d-plp.png`). **No hover, filter, or scroll behavior on Aritzia could be observed.** What I could read from the server-rendered HTML and a text fetch:
* Nav category links have `aria-expanded`, `aria-controls`, and an `aria-label` like "New, level 1 category. Press Enter for subcategories, or Tab for the next category." Each opens a `role="region"` mega-menu (6-column grid, collapsed with `max-height:0`), with "Featured Category" image tiles.
* The product grid shows skeleton tiles while loading: `role="status" aria-busy="true"`, a 370/610 ratio (photo plus text), and a `skeletonShimmer` keyframe (translateX −100% → 100%).
* The page heading is an `<h1>` with a superscript result count (`NumberOfHits`). It also has "promoted filters" (quick filter chips) and a "current refinements" (applied filters) row.
* Cards show "Add to list" (wishlist), price, and a "+3" swatch overflow count. Campaign images are 3:4 (2100/2800).
* Toast component and skip links ("Skip to main content").
* *(not observed)* Hover image swap, mega-menu timing, scroll restoration. Any Aritzia-specific claim beyond the list above would be a guess, so this spec doesn't make one.

### Muse today (audited from code in `rack/` as deployed 8:18 PM PT plus a box-local render with preview fixtures)
Already built, and easy to miss:
* **Hover photo swap exists** (`app.css` lines ~146–174, `cardFrame()` in `app.js`). It crossfades in 200ms to the second photo **only if the item has ≥2 image URLs** (`image_urls` → `remote_images`), only on hover-capable pointers, and only once the second image has loaded. Cards with 1 photo just dim to 0.92 opacity. The `image_urls` column, MCP fields (`add_recommendations`, `save_item`: "at most 8"), and the setup prompt ("image URLs only… up to 8") all exist. **If Mya doesn't see the swap, her agent's picks probably have only `image_url`.** (I didn't read her real data, so I couldn't confirm this.)
* **Hover category dropdown exists** (desktop ≥900px): opens 160ms after hover, closes 200ms after leaving, opens on keyboard focus, chevron toggle for touch (`app.js` ~8276–8300). It's a plain list ("Shop all Dresses, Mini, Midi, Maxi, Other") with no fade and no counts.
* Category and subcategory are in the URL hash (`#discover/tops/t-shirts`). Back and forward between categories work.
* Drawer close, dismiss, and save keep the scroll position (measured: 0px drift on desktop and mobile).
* Skeleton while the rack loads, image fade-in (`.pending`), reduced-motion handling, 44px tap targets on mobile, focus return on dialogs.

Problems I observed (each becomes an item below):
* **Back while the piece drawer is open does not close it.** The hash changes underneath and the drawer stays open over the new page (`shots/muse-d-back-drawer-stale.png`). On a phone, Back is the natural way to close it.
* **Restoring scroll on Back is animated.** `html { scroll-behavior: smooth }` makes the browser's restore visibly scroll (measured 75px → 2187px → 2200px over about 600ms) after Saved → Back to Rack.
* **Picking a category from mid-page leaves you mid-page.** On iPhone I picked Pants after scrolling 2500px and landed at scrollY 984 with the top of the results 615px above the screen, so the heading and subcategory pills were hidden (`shots/muse-m-after-category-midpage.png`).
* **After Dismiss, keyboard focus falls to `<body>`.** The card disappears instantly and the next card snaps into place with no motion.
* **Mobile card photos can't be swiped.** Swipe exists only inside the drawer. Cards show dots, but swiping does nothing.
* **Photos are letterboxed** (`object-fit: contain` on a gray well), so cards look uneven (`shots/muse-d-rack.png`).
* **Subcategory pills show zero counts** ("Tanks & Camis 0", "Long Sleeve 0") as normal, clickable pills.
* **Filter drawer:** the Maximum price input runs off the right edge at 1440px. It also shows demo-era controls to real users: "Reset demo state", "Available in my size" (first person, plus "Confirmed XS is not availability"), fixed colors Blue/Gray/Cream/Black, "Tentative Use", and "Relationship: Owned favorite / Liked reference". `fillFilters()` doesn't gate these on `isHosted()` (`shots/muse-d-filter-dialog.png`).
* **The Undo toast lasts 3000ms** (`undoTimer`) and appears behind the Save reason popup at the same time.
* **Search text is lost on reload.** Search and sort are kept in memory only, not in the URL.
* **Drawer layout on desktop:** the photo sits at the top with an empty gray block under it, and **Purchased** is the filled blue primary button while **Open at retailer** is secondary (`shots/muse-d-drawer.png`).

---

## 3. Items, grouped into PR batches (ordered by impact ÷ effort)

### Batch A: "Never lose your place" (app-only, no server, no SQL)

#### UX-01: Back closes the piece drawer (and other overlays)
* **Journey:** You open a piece on your phone, read "Why this piece", then swipe back or press Back. *Now:* the page under the drawer changes and the drawer stays open over it, which is confusing. *After:* Back closes the drawer and you're on the same rack at the same spot.
* **Reference:** Standard behavior for modal sheets on mobile web. Vuori's quick view and product pages return you to the grid with state kept (observed for the product page).
* **Recommendation:** **Implement now.** It fixes a bug as well as adding polish.
* **Behavior:**
  * Applies to the piece drawer (`#drawer`), the zoom dialog (`#zoom`), the filter drawer (`#filters`), the mobile app menu (`app-menu`), and the category filter menu (`#cat-filter-menu`). The Save/Dismiss reason modal (`#modal`) is **excluded**: Back there should not silently skip or save a reason.
  * On open: `history.pushState({ museOverlay: "<name>", id: <pieceId|null> }, "")` with the **URL unchanged**, so no `hashchange` fires and canonical hashes are unaffected.
  * On close through the UI (×, Esc, backdrop, or selecting a menu item that navigates): if `history.state && history.state.museOverlay === name`, call `history.back()` and do the real close in the `popstate` handler. Otherwise close directly.
  * On `popstate`: if an overlay is open and `history.state?.museOverlay !== name`, close it without re-rendering the page or changing scroll. Focus returns to the opener (existing `bindDialog` behavior).
  * Menu item → navigate: close the overlay entry first (replace it), then `go(hash)`, so Back from the new page goes to the previous page and not to a reopened menu.
  * Opening the drawer from inside the drawer (if added later) uses `replaceState`, not stacking.
  * Reload with an overlay entry on top: the overlay stays closed. That's acceptable; don't reopen it.
* **Data needs:** none.
* **Acceptance:**
  1. Rack → open piece → Back: drawer closed, URL is the same rack hash, `scrollY` unchanged (±1px), focus on that card's photo button.
  2. Rack → Tops → open piece → Back → Back: first Back closes the drawer, second goes to All (the existing category history).
  3. Mobile menu → tap Saved: Saved shows, menu closed. Back → Rack (not the menu).
  4. Esc and × still close everything. History length doesn't grow after repeated open/close cycles (each close removes its entry).
  5. The reason modal ignores Back (it stays as today).
* **Risks:** `hashchange` handler double-render (guard with `renderedHash`, as today). Self-tests that dispatch Escape. iOS Safari's edge-swipe back fires `popstate`, which is fine.

#### UX-02: Instant scroll restoration (remove global smooth scrolling)
* **Journey:** Rack (scrolled) → Saved → Back. *Now:* you see the page fly down from the top. *After:* you're simply there.
* **Reference:** Vuori restores without visible scrolling (observed).
* **Recommendation:** **Implement now** (one line plus a check).
* **Behavior:** Change `html { scroll-behavior: smooth; }` to `auto` in `app.css`. Where smooth scrolling is wanted (About "jump to section", landing "See how it works"), pass `{ behavior: "smooth" }` explicitly and only when reduced motion is off. `scrollPageTop()` and the about-jump code already force `auto`, so leave them alone.
* **Acceptance:** Rack scrolled to 2200 → Saved → Back: `scrollY` ≥ 2190 at 100ms after the `hashchange` (today it's 75). The landing's "See how it works" still scrolls smoothly when reduced motion is off.
* **Risks:** Very low. Search the code for anything relying on implicit smooth scrolling.

#### UX-03: Remember the scroll position per view (works on reload and after an async load)
* **Journey:** You're deep in the rack, you reload, or the signed-in rack loads asynchronously after Back. *Now:* the browser restores the position only when the content is already there. The hosted rack renders skeletons first, so the restore can clamp to the top *(inferred from code: `rackLoading` → skeleton → data; I didn't sign in to the live site)*. *After:* the same position every time.
* **Reference:** Vuori restored 96 items and the exact offset after Back (observed).
* **Recommendation:** **Implement now.**
* **Behavior:**
  * Set `history.scrollRestoration = "manual"` at boot.
  * Keep `scrollMemory` in `sessionStorage` under key `muse.scroll.v1`: `{ [canonicalHash]: { y, anchorId, anchorOffset } }`. `anchorId` is the `data-product` of the first card whose top is ≥ the sticky header's bottom, and `anchorOffset` is its top minus the header bottom. Save it (throttled to 150ms) on `scroll`, on `pagehide`, and right before any `go()`.
  * **Restore** only for history traversal (`popstate`/`hashchange` not started by `go()`; set a flag in `go()`) and on reload (`performance.getEntriesByType('navigation')[0].type === 'reload'`). Restore after the view's real content has rendered (`rackLoading === false`): scroll so the anchor card sits at the same offset, or fall back to `y`. Retry on the next 2 animation frames if layout is still settling.
  * Clicks on header nav, category, or subcategory scroll to the top (UX-04). They never restore.
  * Wipe `muse.scroll.v1` together with the other Muse keys on sign-out (`wipeMuseStore`).
* **Acceptance:** (a) Rack → scroll to card #30 → Saved → Back: card #30 is at the same screen offset (±4px), including when the data arrives 1s late (simulate with a delayed fixture). (b) Reload at card #30: same. (c) Header "Rack" click while on Rack goes to the top. (d) Sign out clears the key.
* **Risks:** Interacts with UX-01 (overlay entries share the URL, so the key is the same and restore is a no-op). Don't restore while a dialog is open.

#### UX-04: Changing category or subcategory takes you to the top of the results
* **Journey:** You scroll a long rack, open the filter menu, and pick Pants. *Now:* you land mid-page and see the end of the results, with the heading and pills out of view. *After:* the "Pants" heading, pills, and first row are right under the header.
* **Reference:** Vuori puts results in place with the count visible at the filter bar (observed). Standard listing behavior.
* **Recommendation:** **Implement now.**
* **Behavior:** After any change to `ui.category` or `ui.subcategory` started by a click or tap (not by Back), if the top of `#outlet` is above the bottom of the sticky header, scroll instantly so it sits right under the header (`scrollPageTop()` is fine when the outlet starts at 0). Focus stays on the control that was activated, or on the first pill if the menu closed. Announce through `#live`: "Pants, 5 pieces".
* **Acceptance:** On mobile, scroll 2500 → filter menu → Pants: the grid's `getBoundingClientRect().top` is ≥ the header height and ≤ header height + 140. The live region text equals "Pants, N pieces". Back restores the previous scroll (UX-03).
* **Risks:** Don't scroll when the change comes from Back or forward.

---

### Batch B: Card polish (app-only)

#### UX-05: Make the hover photo swap feel like a pro storefront (it already exists; tune it)
* **Journey:** You move across the rack with a mouse. *Now:* the second photo crossfades in over 200ms linear, but only for items with a second URL, and the 5px dots also show on desktop. *After:* the swap feels instant and clean, with no dots on desktop.
* **Reference:** Vuori swaps instantly (≤50ms) and hides badges on hover (observed).
* **Recommendation:** **Implement now** (CSS plus a small JS preload).
* **Behavior:**
  * Inside `@media (hover:hover) and (pointer:fine)`: `.gallery .shot { transition: opacity 120ms ease-out; }`. Hide `.dots` on hover devices entirely (`display:none`). They stay on touch devices (UX-06).
  * Preload: the alt image is `loading="lazy"` and stays `.pending` until loaded. On the card's first `pointerenter`, set `alt.loading = "eager"` so it starts at once. If it isn't loaded yet, nothing swaps (as today), with no flash of an empty frame.
  * The swap applies to hovering anywhere on the **photo button** only, not on the text, to avoid flicker while you move toward "Open at retailer".
  * Cards with one photo keep the subtle 0.92 dim.
  * Reduced motion: an instant swap is fine. Transitions are already disabled.
* **Data:** needs `image_urls` on items. **No schema change**: the column, MCP fields, and setup prompt already exist (`server/supabase/migrations/20261122210000_item_image_urls.sql` is in the repo. I didn't check whether it has been applied in production. The server falls back if the column is missing). See UX-17 for raising coverage.
* **Acceptance:** With a fixture item that has 2 URLs: hover → `.shot-alt` opacity reaches 1 within 150ms. Leave → back to `.shot-main` within 150ms. No `.dots` visible at 1440px. Dots visible at 390px.
* **Risks:** `:has()` is used today (Safari 15.4+, Chrome 105+). Fine.

#### UX-06: Swipe between photos on mobile cards
* **Journey:** On your phone you want a second angle without opening the piece. *Now:* swiping does nothing, even though dots suggest it should. *After:* swipe left or right on the card photo to flip photos, and the dots follow.
* **Reference:** Vuori mobile cards swipe through 4 photos (observed).
* **Recommendation:** **Implement now.**
* **Behavior:**
  * Touch only (`(hover: none)` or `pointerType === "touch"`). Only cards with ≥2 photos.
  * Show up to the first 4 URLs (main plus 3 alts). Keep at most 2 `<img>` in the DOM per card and swap `src` on index change, so 500 cards don't mean 2000 images.
  * Gesture: a horizontal swipe counts when |dx| ≥ 40px and |dx| > 1.5 × |dy|. Otherwise let the page scroll vertically (`touch-action: pan-y` on the frame). Animate with `transform: translateX` over 180ms ease-out (none under reduced motion).
  * The dots show the current index (`.dot.on`). Wrap around at the ends? **No.** Stop at the ends with a 12px rubber-band.
  * A tap (no swipe) still opens the drawer. A completed swipe must **not** open the drawer (reuse the `swiped` click guard from `bindSwipe`).
  * The drawer opens at the photo you swiped to (`ui.galleryIndex = cardIndex`).
* **Acceptance:** At 390px with a 3-photo item: swipe left → the second photo shows, the second dot is on, the drawer stays closed. A vertical drag of 200px scrolls the page and doesn't change the photo. Tap → drawer opens on that photo.
* **Risks:** Conflicts with iOS edge back-swipe (ignore touches starting within 16px of the screen edge). Memory use on long racks.

#### UX-07: Consistent photo framing (no letterboxing)
* **Journey:** You scan the rack. *Now:* some photos fill the tile and others float in gray bars, so the grid looks uneven. *After:* tiles look uniform, like a pro storefront.
* **Reference:** Vuori uses 4:5 tiles filled edge to edge (observed). Aritzia's campaign images are 3:4 (observed in HTML).
* **Recommendation:** **Implement now.**
* **Behavior:** Keep the 4:5 frame. After each image loads, compute `r = naturalWidth / naturalHeight`. If `0.66 ≤ r ≤ 0.9` (close to portrait), add `.fit-cover` → `object-fit: cover; object-position: 50% 20%`. Otherwise keep `contain` (landscape shots, bags, flat lays) on the existing `--well` background. Apply the same rule in the drawer stage and the Style and Closet thumbnails.
* **Acceptance:** A portrait 2:3 retailer image fills the frame with no gray bars. A landscape 3:2 image stays fully visible. No layout shift (the frame is already fixed at 4:5).
* **Risks:** Heads can crop on tall 2:3 images, so object-position 20% keeps the top. Accessories stay contained.

#### UX-08: The whole card opens the piece (title too)
* **Journey:** You click a product name. *Now:* nothing happens; only the photo opens the piece. *After:* the name opens it too.
* **Reference:** Vuori's entire card is one link with a descriptive `aria-label` (observed).
* **Recommendation:** **Implement now.**
* **Behavior:** Render the `.name` text inside a `<button type="button" class="name-btn" data-action="open" data-id=…>` that inherits the h2 styles. Keep the photo button. Hover: underline the name (1px, `text-underline-offset: 3px`). The heart, "Open at retailer", Purchased, and Dismiss stay separate controls; don't nest interactive elements.
* **Acceptance:** Clicking the title opens the drawer for that id. Tab order is photo → heart → title → Open at retailer → Purchased → Dismiss. Screen readers don't double-announce (photo button `aria-label="View <name>"`, title button text = name).
* **Risks:** Self-tests that query `.name` text: keep the `.name` class on the h2.

#### UX-09: Heart micro-interaction
* **Journey:** You tap the heart. *Now:* it fills instantly and the reason popup opens. *After:* a small pop gives the tap a satisfying confirmation, then the popup opens.
* **Reference:** Aritzia shows "Add to list" on cards (observed text). The animation itself is **not observed** and is a common pattern *(inferred)*.
* **Recommendation:** **Implement now** (tiny).
* **Behavior:** On save: the heart SVG scales 1 → 1.18 → 1 over 220ms `cubic-bezier(.2,.8,.2,1)` while the fill goes from transparent to ink in 120ms. On unsave: the fill fades out in 120ms with no scale. None under reduced motion. Keep `aria-pressed` and the label update.
* **Acceptance:** A class `is-popping` is added for 220ms on save and removed afterward. With reduced motion there's no transform.
* **Risks:** None.

#### UX-10: Dismiss with a graceful exit and focus that stays put
* **Journey:** You dismiss a piece. *Now:* the card vanishes, the next one snaps in, and keyboard focus is lost (`<body>`). *After:* the card fades and the grid closes up smoothly, and focus moves to the next piece.
* **Reference:** Common pro pattern *(inferred)*. Muse already has the Undo toast.
* **Recommendation:** **Implement now.**
* **Behavior:** After the reason modal closes (Save or Skip): the card goes to `opacity:0; transform:scale(.98)` over 160ms, then is removed and the grid re-renders. Move focus to the next card's photo button (or the previous one if it was last, or the count/heading if the list is empty). Undo restores the card in place and focuses its photo button. Reduced motion: remove immediately, but the focus rule still applies.
* **Acceptance:** After dismissing card #13, `document.activeElement` is card #14's `.photo-btn`, and `scrollY` changes by ≤1px. Undo → card #13 is back at the same index and focused.
* **Risks:** Re-render timing with `render()` replacing `#outlet`. Do the animation before calling the state update.

---

### Batch C: Categories and filters (app-only)

#### UX-11: Refine the hover category menu (it exists; make it feel finished)
* **Journey:** You move across "Dresses, Tops, Sweaters…". *Now:* a plain box pops in after 160ms with no motion and no counts. *After:* the menu fades in, shows how many picks each subcategory has, and never flickers.
* **Reference:** Vuori: ~150–200ms intent, 100ms opacity fade in/out, ~200ms grace on leave, no switch while crossing quickly, page dimmed (observed). Aritzia: `aria-expanded`/`aria-controls` and keyboard instructions in the label (observed in HTML).
* **Recommendation:** **Implement now** for the fade, counts, and keyboard. **Skip** the full-width mega-menu and page dimming: Muse has 10 short lists, and a compact dropdown fits better.
* **Behavior:**
  * Timings: keep open 160ms and close 200ms. When moving directly from one open item to another, switch after **80ms** (the menu is already "engaged"), not 160.
  * Motion: `.cat-menu` changes from `display:none` to `visibility/opacity` with a `translateY(4px → 0)` over 120ms ease-out, and closes in 100ms. Keep `display:block` while hidden through `visibility:hidden; pointer-events:none`, so the transition runs.
  * Hover bridge: the menu already starts at `top: calc(100% - 2px)`. Add an invisible 8px `::before` above the menu so moving diagonally from the label doesn't count as leaving.
  * Counts: each sub button shows a right-aligned muted count from the current rack (`Midi  3`). Subs with 0 are muted with `aria-disabled="true"` and not clickable. "Shop all Dresses" shows the total.
  * Keyboard: label `Enter` navigates (as today). `ArrowDown` from the label or toggle opens the menu and focuses the first item. Arrow keys move inside it. `Esc` closes it and returns focus to the label. `Tab` past the last item closes it.
  * Touch tablets (≥900px with no hover): tapping the label navigates, and the chevron toggles the menu (as today).
* **Acceptance:** Hover "Dresses": menu `opacity` is 0 at 100ms and 1 at ≤300ms. Leave: still visible at 150ms and gone by 350ms. Hover "Dresses" then move to "Tops" within 300ms: Tops' menu shows ≤120ms after entering Tops. Counts match the subcategory pill counts. Esc closes and focuses the "Dresses" label.
* **Risks:** Self-tests `cat-menu-open`/`cat-menu-one`/`cat-menu-closed` check classes and `aria-expanded`; keep those semantics (`.open` still added and removed).

#### UX-12: Category heading, count, and smarter subcategory pills
* **Journey:** You open Tops. *Now:* a breadcrumb, "9 of 56", a chip, and pills that include "Tanks & Camis 0". *After:* a clear "Tops" heading with "9 pieces", and pills that only offer choices that have pieces.
* **Reference:** Aritzia: `<h1>` with a superscript count (observed in HTML). Vuori: "Showing N results" plus removable pills and Clear all (observed).
* **Recommendation:** **Implement now.**
* **Behavior:**
  * Under the breadcrumb add `<h1 class="store-title">Tops <span class="count-sup">9</span></h1>` (subcategory: "Long Sleeve" as H1, with "Tops" in the breadcrumb). The All rack keeps the current layout and doesn't get a new H1.
  * Pills: keep the selected pill and pills with count >0 clickable. Pills with count 0 render muted with `aria-disabled="true"` and no click (don't hide them in this batch; hiding can come later).
  * Mobile (≤480px): the pills row scrolls horizontally with `scroll-snap-type: x proximity` and a 24px fade mask at the right edge when it overflows. The selected pill scrolls into view on render.
  * Chips: the "Tops ×" chip gets `aria-label="Remove filter: Tops"`. "Clear filters" is renamed "Clear all" (matches Vuori).
* **Acceptance:** On `#discover/tops` the H1 text is "Tops", the count matches the grid's `.card` count, pills with a count of 0 have `aria-disabled="true"`, and clicking one does nothing. At 390px the pills row has `overflow-x:auto` and the selected pill is fully visible.
* **Risks:** Self-tests look for specific `#subcats [data-sub=…]` (for example "Other"). Keep the elements and only change their disabled state. Update the tests' "Clear filters" text expectations if renamed.

#### UX-13: Filter drawer fixes **(part needs Mya's call)**
* **Journey:** You open Filter. *Now:* the Maximum price box is cut off, and you see demo controls ("Reset demo state", "Available in my size… Confirmed XS is not availability", fixed colors, "Tentative Use", "Relationship"). *After:* a clean drawer that only shows filters that work on your real picks, with a clear result count.
* **Reference:** Vuori: drawer or sidebar with grouped filters, count updates, "Clear all" (observed).
* **Recommendation:**
  * **Implement now:** fix the overflow (price inputs `min-width:0; width:100%`, grid `minmax(0,1fr)`). Add a sticky footer button "Show N pieces" that closes the drawer, with N updating live as filters change. Rename "Clear filters" to "Clear all".
  * **Needs Mya's call:** on hosted (`isHosted()`), hide "Reset demo state", "Available in my size", the fixed Color list, "Tentative Use", and "Relationship". Those depend on fields agent-written picks don't have. Keep Price and "Show purchased on the rack". If she wants Color later, derive the options from the colors present in her picks.
* **Behavior:** Filters still apply immediately (as today). The footer button just closes the drawer and focuses the results heading. Esc/Back closes it (UX-01).
* **Acceptance:** At 1440 both price inputs fit inside the drawer (`input.getBoundingClientRect().right ≤ drawer.right − 16`). The footer text equals the live grid count. Hosted build: the hidden groups aren't in the DOM.
* **Risks:** Self-tests rely on color and occasion filters in local catalog mode. Gate on `isHosted()` only, so local tests keep passing.

---

### Batch D: Piece drawer and feedback polish (app-only)

#### UX-14: Drawer layout and button order **(button emphasis needs Mya's call)**
* **Journey:** You open a piece on desktop. *Now:* the photo sits at the top with an empty gray block under it, and the filled blue button is **Purchased**. *After:* the photo fills the left column, and the main action is the one you came for, **Open at retailer**.
* **Reference:** Product pages on Vuori show full-height imagery (observed `shots/ref-vuori-d-pdp.png`). On every storefront the primary button is the buying path *(observed: the Vuori PDP layout. The button hierarchy is a general pattern)*.
* **Recommendation:** **Implement now** for the layout. **Needs Mya's call** for swapping emphasis (Open at retailer becomes filled primary, Purchased becomes outline). This is visual emphasis only; no flow changes.
* **Behavior:** Desktop ≥900px: `.drawer-photo` is full height (`height: 100dvh`) with the image fitted per UX-07 and centered vertically, and thumbnails in a vertical column on the left (as today). Arrow keys already flip photos; add visible ‹ › buttons on hover over the stage (40px circles, 60% white, fade in 120ms). Mobile: unchanged layout, swipe already works.
* **Acceptance:** At 1440×900 no gray area below the photo is taller than 24px for a portrait image. The ‹ › buttons appear on hover, have `aria-label` "Previous photo" / "Next photo", and work with Enter.
* **Risks:** Self-tests check `#drawer .price` and link text. Keep the text and the `href`/`target`/`rel` exactly the same.

#### UX-15: Toast timing and stacking
* **Journey:** You save something. *Now:* "Saved X · Undo" appears behind the reason popup and disappears after 3s, often before you've read it. *After:* it shows after the popup closes and stays long enough to use Undo.
* **Reference:** Aritzia has a dedicated Toast region (observed in HTML). The timing is general accessibility guidance *(inferred)*.
* **Recommendation:** **Implement now.**
* **Behavior:** Undo shows for **6000ms**. The timer pauses while the toast is hovered or has focus and resumes on leave or blur. If a dialog is open, queue the toast until it closes. Toast enter: fade plus translateY(8px → 0) in 160ms. The live region announces the label once.
* **Acceptance:** After Save → Skip, the toast appears after the modal closes and is still present at 5.5s. Hovering at 5s keeps it beyond 6s. It's gone 6s after the pointer leaves.
* **Risks:** The `expireUndo` logic relies on the timer, so update related self-tests.

#### UX-16: Skeleton shimmer that matches the card
* **Journey:** You open the app signed in. *Now:* flat gray boxes. *After:* card-shaped placeholders (photo plus 3 text lines) with a soft shimmer, which feels faster.
* **Reference:** Aritzia skeleton: `role="status" aria-busy="true"`, shimmer `translateX(-100%→100%)` (observed in HTML).
* **Recommendation:** **Implement now** (small).
* **Behavior:** Each `.rack-skeleton` gets a 4:5 block plus 3 bars (40%, 70%, 30% wide, 10px tall, 8px gap). The shimmer gradient runs 1200ms linear infinite, with none under reduced motion. The container has `role="status" aria-busy="true"` and an `.sr` label "Loading your rack". Render 8 on desktop and 4 on mobile.
* **Acceptance:** While `rackLoading`, the skeleton count is 8 at 1440 and 4 at 390, `aria-busy="true"` is present, and it's removed when the data arrives.

---

### Batch E: Later (bigger or lower value; don't build without Mya's go-ahead)

* **UX-17: Raise `image_urls` coverage** (needs-server, **no SQL**). **Later.** Have `get_storefront` (or the scan routine response) report `missing_alt_photos: <count>` so the agent can backfill extra angles with `update`/`add_recommendations` on the next run. This makes UX-05 and UX-06 visible on more cards. Server change plus tests; no schema change.
* **UX-18: Search, sort, and filters in the URL.** **Later.** Encode as a hash query (`#discover/tops?q=linen&sort=price&pmax=150`) with `replaceState` (no history entries, like Vuori), so reloads and bookmarks keep them. Risk: many self-tests compare exact hashes, and `canonicalHash()` would need to keep the query.
* **UX-19: "Show more" paging for big racks** (48 at a time, "Showing 48 of 212", restore count plus scroll on Back, as observed on Vuori). **Later.** Racks are capped at 500, and lazy images keep that workable today.
* **UX-20: Hover "View details" bar on the card photo** (like Vuori's Quick View, opening the drawer). **Later (optional).** UX-08 covers most of the value.
* **UX-21: Previous/next piece inside the drawer** (‹ › at the drawer edges, `J`/`K` keys). **Later.**
* **UX-22: Hide-on-scroll header.** **Skip.** Vuori keeps its header always visible (observed), Muse's header is short (61px on mobile), and hiding it would bury search.
* **UX-23: Color swatches, size pickers, quick-add, add-to-bag, sale badges.** **Skip.** They conflict with Muse's concept (no buying in-app) and need data Muse doesn't store.
* **UX-24: Email-capture or discount pop-ups.** **Skip.** Vuori's Klaviyo modal blocked the page during testing; it's the opposite of the feel Muse is going for.

---

## 3a. PR batch summary

| PR | Items | Touches | Server? | SQL? | Size |
|---|---|---|---|---|---|
| A: "Never lose your place" | UX-01, 02, 03, 04 | `rack/app.js`, `rack/app.css` | No | No | M |
| B: Card polish | UX-05, 06, 07, 08, 09, 10 | `rack/app.js`, `rack/app.css` | No | No | M |
| C: Categories and filters | UX-11, 12, 13 (13's hosted hiding after Mya's yes) | `rack/app.js`, `rack/app.css` | No | No | M |
| D: Drawer and feedback | UX-14 (emphasis after Mya's yes), 15, 16 | `rack/app.js`, `rack/app.css` | No | No | S–M |
| E: Later | UX-17 (server), 18, 19, 20, 21 | varies | UX-17 only | **No** | — |

Deploy for A–D: muse-app only. UX-17 would also need a muse-mcp deploy.

## 4. Schema and SQL
**No item in this spec needs SQL.** The second-photo data already exists as the `image_urls` column (`server/supabase/migrations/20261122210000_item_image_urls.sql`). I couldn't confirm from the box that this migration has been applied in production (I didn't touch Supabase). The server code falls back without it, so if the swap never shows even for picks that include `image_urls`, check that first. Any future SQL goes to Mya as an attached, SHA-verified file with the SQL-editor link; agents never run it.

## 5. Regression checklist for every batch
* Desktop 1440×900 and iPhone 390×844 screenshots: rack, a category, the drawer open, the filter drawer, mobile menu open, Saved, Closet, Style, About, and the signed-out landing page.
* "Open at retailer" still opens a new tab with `noopener noreferrer`, and nothing in the UI suggests buying in Muse.
* The mobile header is still one row with uniform 12px gaps. Scan for more and Refresh still show only on Rack and only when the webhook is connected.
* Reduced motion (emulate `prefers-reduced-motion: reduce`): no transforms or transitions.
* Keyboard only: Tab through the header, a category menu, a card, the drawer, and back. Focus is always visible and never lost to `<body>`.
* `rack/test_hosted.py` and the self-test pass. The hosted publish set is still 8 files with no `preview-fixtures.js`.

---

# Design improvements (visual and front-end notes)

These are separate from the interaction items. Ship them in their own small PR or fold them into the matching batch. All are app-only.

1. **Card text density.** Each mobile card has about 250px of text under a 260px photo: brand, name, a blank line, price, "Picked for you", "Open at retailer", then Purchased and Dismiss. Remove the empty gap between name and price (`priceRow` margin). Drop the repeated "Picked for you" line on the Rack, where every card says it; keep it in the drawer. Set brand 11px/16px with letter-spacing .08em, name 14px/20px, price 14px/20px tabular-nums. Vuori uses 12px/18px for all three lines (observed). **Needs Mya's call** on removing "Picked for you".
2. **Quieter secondary actions.** Show "Purchased · Dismiss" as 13px muted text links with a 16px gap, under "Open at retailer". On hover-capable desktops, optionally fade them to full ink on card hover (keep them always visible; don't hide them, since they're core Muse actions).
3. **Photo framing:** see UX-07. Uniform tiles are the biggest visual upgrade.
4. **Grid rhythm.** The desktop grid has a 24px column gap and a 48px row gap, with a lot of empty space between rows because of the text block. After item 1, use a 40px row gap. Mobile (measured: 2 columns, 12px column gap, 32px row gap): keep the gaps. After item 1 shortens the text block, consider a 24px row gap.
5. **Category page heading:** see UX-12. An H1 with a count gives each category page an anchor (Aritzia pattern).
6. **Drawer:** a full-height photo column, the primary button being **Open at retailer** (UX-14), and accordion headers ("Fit and sizing", "Reviews and evidence", "Source and attribution") with a chevron that rotates 90° in 160ms, matching the About chevrons already in `app.css`.
7. **Style page alignment.** Rows without a thumbnail (for example "Narrow leather belt") shift left of the rest. Always render the 36px thumbnail slot (with the type-card plate when there's no image) so titles line up.
8. **Landing hero tiles.** The three "Knit / Trouser / Coat" tiles are flat color blocks and read as placeholders. Replace them with a mini rack mock: 3 cards with a photo, brand, price, and a filled heart on one, plus a small "Because you saved the ivory knit" reason chip. That shows the "learns from you" idea at a glance. Use image URLs only (no re-hosting), or illustrated cards if image rights are a concern. This matches the v2 "real-looking product tiles" choice Mya already has pending on PR 37.
9. **Landing width.** At 1440px, the content column is about 360px wide inside a 1440px page. Widen the feature grid to max-width 960px (2×2 → 4 columns ≥1200px) and raise body copy from 13–14px to 15–16px for marketing readability.
10. **Toast placement.** Bottom-center at 24px, which collides with the bottom row of cards on mobile. On ≤480px, use full width minus 24px margins with `env(safe-area-inset-bottom)` padding.
11. **Empty states.** "Nothing matches these filters." plus "Clear filters". Add the active chips there too and say "Try removing a filter." in the "you" voice. For an empty rack ("Nothing from your bot yet."), add a single "Set up your bot" link to the About prompt section.
12. **Image placeholder color.** The `--well` gray behind loading photos is fine. Match Vuori's lighter #F8F8F8 tone for a cleaner look while images load (taste call).

---

## Appendix: files from this research (box-local)
* Screenshots: `/workspace/muse-ux/shots/` (`ref-*` reference sites, `muse-*` Muse, `compare-*` side by side).
* Scripts that produced the measurements: `/workspace/muse-ux/scripts/` (`v*.py` Vuori, `ref*.py` Aritzia attempts, `m*.py` Muse).
* Scratch render of Muse: `/workspace/muse-ux/local/rack/` (a copy of `rack/`, served on 127.0.0.1:8797 in fixture mode). The preview fixtures were padded to 53 items and given `image_urls` on 3 items, **in the copy only**. Nothing in `/workspace/muse-deploy` was edited.
