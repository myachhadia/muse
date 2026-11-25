# Screenshots to capture

Rules: fixtures only (`rack/preview-fixtures.js` through the local preview). Never a real account. Sizes 1440x900, 1280x800, 390x844 and 375x667. Save under `docs/design/screenshots/<yyyy-mm-dd>/<name>-<size>.png`. Keep each file under 1 MB, convert to WebP if needed. Retailer product photos in the fixtures are hotlinked and shown for design review only.

## D0 baseline of main (take first)

1. Landing (signed out), full page
2. Sign-in dialog: email step, code step, error step
3. Rack grid, card hover (fine pointer), category hover menu, toolbar with active chips
4. Piece drawer collapsed and one section open
5. Save reason box, dismiss reason box, "I bought this"
6. Saved, Closet (with and without items), Style
7. Connected agents panel and each walkthrough step
8. Sign-out confirm and Remove-from-closet confirm
9. About page
10. Empty states: no picks, no search results, loading skeleton

## Per design PR

Before and after for each changed screen at 1280 and 390, side by side in the PR description. Check `scrollWidth === innerWidth` at 390 and 375.

## Marketing set (D3)

- Hero visual base: one Rack screenshot at 1440 and a cropped one at 390, built from fixture data only.
- Overlay assets (agent name marks, arrows) are SVG with alt text, delivered separately from the screenshot so they can be edited.
