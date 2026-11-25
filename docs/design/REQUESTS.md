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

## Closed

(none)
