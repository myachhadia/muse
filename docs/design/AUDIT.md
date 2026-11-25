# D0 baseline audit

Captured 25 Nov 2026 from the local preview at `http://127.0.0.1:8765` with `rack/preview-fixtures.js`. Account mode was the local fixture. No real account, no production sign-in. Viewport sizes: 1440×900, 1280×800, 390×844, 375×667. Document screens are full-page. Sheets and dialogs are the visible viewport, because a full-page capture of a fixed overlay stitches the page underneath.

Screens live in `docs/design/screenshots/d0/`. Six rack files at 1440 and 1280 are WebP so each stays under 1 MB (`rack`, `rack-hover`, `rack-category`). Everything else is PNG. `scrollWidth === innerWidth` on the landing page, rack, About, empty search, and `#profile` at all four widths.

The code step of sign-in is behind `window.MUSE_EMAIL_AUTH_MODE = "code"` on this page. The default path on `main` is a magic link. Both are captured. The fixture email was `preview-d0@example.com`. The wrong code was `000000`. The agents sheet was filled locally with an empty list so the preview did not call the hosted MCP.

## What already matches

Warm off-white canvas, ink type, cobalt limited to the primary button and small accents. Inter for UI, Geist Mono available for the connector URL. Cards use a 12px photo radius. The drawer opens with sections collapsed (`Why this piece`, `Fit and pattern`), and **Open at retailer** is the primary button. **I bought this** and **Dismiss** stay in the drawer. Sign out and Remove from closet both ask “Are you sure?” and the confirm button is the danger colour. The landing page names agents in plain text (Grok, Claude, Gemini, Copilot, ChatGPT) with no logos. Photos on the fixture cards use `object-fit: cover`. The product name is a button that opens the piece.

## Known findings (verified on the screenshots)

| Rank | Finding | Evidence |
|---|---|---|
| High | Dismiss and save both sit top-right. The decided layout is a small X at the top-left of the photo, opposite the heart. | `rack-hover-1280.webp`. On the dress card the photo runs from x=48 to x=366. The X hit target is x=276–320. The heart is x=316–360. Same top (y=221). CSS: `.card .save { right: 6px }`, `.card .dismiss-photo { right: 46px }`. |
| High | Display type is still Source Serif 4. `.home-card h2` computes to Source Serif 4 at weight 600. `--text-h2` is `600 24px/30px` Source Serif 4. `.type-name` is also weight 600 in the stylesheet. Georgia has no 600, so those styles need weight 700 when the stack becomes `Georgia, "Times New Roman", serif`. The landing h1 is already 700, on Source Serif 4. | `landing-1280.png`. Computed on `.home-card h2` (“Connect in a minute”) and on `:root`. |
| High | `.price-off` is a cobalt pill that reads as a sale badge. The dress shows “29% off” on `#EDF1FD` with accent text, next to a struck `$320`. Padding computes to `1px 6px`. | `rack-hover-1280.webp`, `drawer-390.png`. |
| Medium | The account control is a peach-to-cobalt radial gradient. The no-photo placeholder in CSS is a warm gradient (`.type-card`, `#F3EEE5` to `#E6DFD2`). The only fixture piece without a photo (Narrow leather belt) is already dismissed, so the rack never paints `.type-card`. Style shows that row with an empty thumb. | Gradient computed on `.account-initial`. `style-1280.png` for the empty thumb. |
| Medium | The shop header is a translucent white bar with `backdrop-filter: saturate(1.4) blur(12px)`. The historical face-lift spec asks for this blur. The current taste direction does not want glass. | `rack-hover-1280.webp`. Computed on `.retail-sticky`. |
| Medium | `rack/muse-facelift.css` has no `prefers-reduced-motion` rule. The photo hover zoom is a 300ms transform in that file. `rack/index.html` does carry a reduce rule that turns transitions off, so a visitor who asks for reduced motion is covered today. The guard is not in the stylesheet this work owns. | File check on `muse-facelift.css`. The head style is in `index.html`. |
| Medium | Spacing outside the 4px scale, in `muse-facelift.css`: `top: 6px` and `right: 6px` on the card controls, `inset: 5px` on the disc, `right: 46px` on dismiss, `margin: 0 36px` on the sign-in title, `min-height: 36px` on About nav, `line-height: 46px` on the code boxes, `font-size: 36px` on the drawer placeholder name, and `padding: 1px 6px` on `.price-off`. | Computed padding `1px 6px` on `.price-off`. The 6px and 46px offsets match the card measurements above. |

## Per screen

### Landing (`landing-<size>`)

The page is calm: one serif headline, a short lead, two buttons, a plain “Works with” row, four feature cards, a three-step row, and a dark band. That matches the face-lift landing notes.

- **Medium.** There is no storefront hero. The approved landing wants a real-looking rack in a browser frame, with agent names writing picks into it. This page is type only. That work is D3. O2 now says to design that hero with the real retailer photos, and Mya will blur them before the page is public.
- **Low.** “Connect in a minute” is firmer than the approved “a few minutes,” which stays until a measured time exists. Copy stays with Chase and Mya.
- **Low.** At 390 the Works-with names wrap onto two lines (`landing-390.png`). The row is still readable.

### Sign-in (`signin-email`, `signin-link`, `signin-code`, `signin-error`, `signin-paused`)

The dialog is a 16px white sheet on a dimmed page. Labels are sentence case. Inputs are quiet. The paused state reads “Too many emails just now, try again in a few minutes.” The wrong code reads “That code is wrong or expired.” The link step shows “Resend in 60s.”

- **Medium.** The default path is “Check your email,” a magic link (`signin-link-1280.png`). The approved inventory is email, then a 6-digit code. The code UI exists and is captured (`signin-code-1280.png`) only after the page flag is set. Google sign-in, which is decided, is not on the dialog.
- **Low.** The close control sits tight to the title. The title’s right margin is 36px, off the spacing scale.

### Rack (`rack`, `rack-hover`, `rack-category`, `rack-chips`)

Nine fixture cards, name under the photo, price under the name, retailer in caps. Hover keeps the X and the heart on the photo. Category menus open from the nav at 1440 and 1280. At 390 and 375 the same control is the filter menu (`rack-category-390.png`). Active filters become removable chips (`rack-chips-1280.png`: Dresses, Mini, Clear all).

- **High.** Dismiss and save, as in the table above.
- **High.** The cobalt “29% off” pill.
- **Medium.** The category title wears its count as a superscript (`Mini` plus a raised `1`, from `.count-sup`). It reads as a typo. `rack-chips-1280.png`.
- **Medium.** Subcategory pills still show zero counts (“Maxi 0”, “Other 0”) and stay clickable. The same issue is in the UX spec.
- **Low.** The count reads “9 of 12” while three dismissed pieces are not on the grid.
- **Low.** A third chip, “Dresses · Mini ×”, is in the header’s mobile filter slot. On desktop its box is 0×0, so it takes no space, and it is a second copy of the visible chips.

### Piece drawer (`drawer`, `drawer-section`)

Desktop is a right sheet. Phone is full-bleed. Sections start collapsed. One section opens from the summary. **Open at retailer** spans the width. **Saved** is the filled ink button when the piece is already saved.

- **High.** The same “29% off” pill is in the drawer header (`drawer-390.png`).
- **Low.** On the phone the photo is strong and the actions are clear. The sheet matches the decided drawer more closely than the cards do.

### Reason sheets (`save-reason`, `dismiss-reason`, `bought`)

- Save: “What do you like about it?” with Skip.
- Dismiss: “Why not?”
- Bought: “Why did you buy this?” The hint says saving does not place an order.

No separate rank. These match the decided optional-reason pattern. The sheets use the same 16px dialog as sign-in.

### Saved, Closet, Style

Saved and Closet show the fixture pieces (`saved-1280.png`, `closet-1280.png`). Closet empty, after the fixture session replaces the sample feed, says the closet is empty (`closet-empty-1280.png`). Style lists bought, saved, and dismissed reasons, and the long belt note wraps instead of running under the delete control (`style-1280.png`).

- **Medium.** “Feedback not synced · Sync · Export feedback” is still in the footer on Rack, Style, and About. The page inventory says to delete that footer.
- **Low.** Style’s “In your words” field is empty in this fixture. The summary line says the bot has not written one yet. The callout talks about “training data,” which is internal language on a shopper page.

### Connected agents (`agents`, `agents-step-1` through `agents-step-3`)

The current UI is a right sheet, not a `#agents` page. Empty state: “No agents connected yet.” The walkthrough opens. Step 1 is the app list, step 2 is the connector URL, step 3 is “Sign in and approve.” Next stays disabled on step 3 until a real connection exists, so steps 4 and 5 (test pick, ready) are not on this baseline.

- **Medium.** The approved Agents screen is a page with five statuses (Working, Needs setup, Quiet, Paused, Disconnected). This sheet is the current connect flow. The five-status page is M2.
- **Low.** The sheet title uses `--text-h2`, so it is Source Serif 4 at 600, same as the headline finding.

### Profile (`profile-<size>`)

`#profile` is not a screen. The hash falls through to an empty rack: “The Rack” and “Nothing to show.” (`profile-1280.png`). The approved profile (usage card, preferences, sign out) is M2. Nothing here to polish yet.

### Confirms (`signout-confirm`, `remove-confirm`)

Both say “Are you sure?” Sign out: “Sign out of Muse on this device?” Remove: “Remove this piece from your closet?” Cancel plus a danger button. This matches the decided destructive pattern. The face-lift spec still describes these confirms as an open conflict. The UI has moved past that sentence.

### About (`about-<size>`)

Title is “About Muse,” Display/L serif. The page is still About, not Help. Renaming and trimming to Tips, FAQ, and Privacy is M2.

### Empty states (`empty-picks`, `empty-search`, `skeleton`)

- No picks, after the fixture session replaces the sample feed: “Nothing from your bot yet.” (`empty-picks-1280.png`).
- No search results: “Nothing matches these filters.” with Clear all (`empty-search-1280.png`).
- Loading: skeleton tiles (`skeleton-1280.png`, including `skeleton-375.png`).

- **Low.** On the signed-in empty rack the grid can read “0 of 0” / “Nothing from your bot yet” while the nav still shows the fixture counts (Saved 3, Closet 2) until that session’s own lists replace them. Seen on `profile-1280.png` and behind the agents sheet.

## Spec drift to fix in docs, not in this PR

`facelift-spec.md` still says the CSS loads Source Serif 4, Inter, and Geist with a Google Fonts `@import`, and that dismiss and save sit together at the top right. `main` already self-hosts the fonts (no `@import`, `font-src 'self'`). The top-right pair is still true in the CSS, and it disagrees with the decided top-left X. The spec’s “open conflict” on confirm dialogs is stale: the confirms are in the product.

## Self-test

`python3 -m unittest test_hosted test_build` from `rack/`: 23 tests, OK.

In-page `?selftest=1` after `python3 rack/build.py`: 339 passed, 5 failed. The failures are `no-network`, `zoom-overflow`, `scan-shape`, `scan-header`, `scan-retry`. Those are the known set, including `zoom-overflow`, which root `STATUS.md` does not list. No new failures. `rack/catalog.js` was restored after the run so this PR does not carry a catalog diff.
