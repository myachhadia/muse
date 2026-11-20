# MUSE / editorial retail, not a dashboard

## Intent
A tightly curated, self-assured clothing store: the clothes carry the atmosphere. Original MUSE wordmark, quiet typography, generous but useful image area, disciplined alignment. “Cool girl” means effortless proportions and confident restraint, not trend-label badges or excessive decoration. No copied retailer logo, proprietary component, exact site clone or implied partnership.

## Tokens
| Token | Value / rule |
|---|---|
| Canvas | #FAF9F6 off-white |
| Surface | #FFFFFF; image backdrop #F0EFEB only when needed |
| Ink | #191919 |
| Secondary text | #595954 (do not use pale gray for body text) |
| Rule | #DDDCD6, 1px; not the sole control indicator |
| Accent / focus | #2448C8; white text on cobalt filled actions |
| Spacing | 4, 8, 12, 16, 24, 32, 48, 64px |
| Radius | 0–2px images/cards, 4px controls, chips optionally rounded |
| Typeface | system sans: Arial / Helvetica / sans-serif; optional Georgia only for short editorial headings |
| Type | wordmark 26px / .16em tracking; page title 32/38px desktop, 26/32 mobile; section 20/26; body 15/22; product 14/20; metadata 12/18; control 14/20 |
| Motion | 120–180ms opacity/transform only; none under reduced-motion |

Cobalt is a precise accent for focus, selected controls and one primary action—not blue backgrounds everywhere. Her loved saturated-blue garment is a color preference, not an instruction to tint the entire app. No mauve cards, glassmorphism, gradients/blobs, emoji icons, thick rounded containers, KPI tiles, giant hero or floating AI assistant panel.

## Layout / hierarchy
**1440px:** subdued design-pack chrome 40–44px tall outside the retail surface. Store header 72px with MUSE left, compact search center/right, Saved/Queue utility; 44px category bar with All, Tops, Bottoms, Layers. Main horizontal margins 48px, max width 1440px. Short title + one-line curation note, no viewport-filling hero. Toolbar: count left, compact Filter / Sort right; selected chips below only when active. Four equal columns with 24px gutters (three at 900–1199px). Aim to show most of the first product row plus the next-row cue at 900px viewport height. Do not inflate six items into 16 duplicate cards.

**390px mobile (also test 320px):** 16px outer margins, 12px gutters, two equal columns; 60px header, search row if needed, category rail scrolls internally with visible affordance. 44px minimum interactive targets. Compact sticky filter/sort row; no fixed panel obscures products. Bottom-sheet filters and full-screen detail; safe-area padding and no horizontal page overflow.

## Product imagery and cards
Use 4:5 image windows, natural aspect ratio retained, `object-fit:contain` by default; never stretch or crop garments to force matching poses. Warm-neutral editorial backgrounds from actual assets are enough; no generated replacements. Consistent white/off-white image well and aligned baseline. Check every photo at card and drawer size: preserve necklines, sleeve length and pant hems. Six photos supplied; no screenshot disguised as photography.

Borderless card: image → retailer (small) → product name (1–2 lines, reserved height) → truthful price or “Price not verified” → quiet reference-status line. No stars, sale badges, strike-throughs, fake stock or confidence score. Keep factual attribution visible without retailer logos. Save icon top right with accessible label and selected state; desktop hover may reveal Queue/Dismiss but they must also work via focus/tap/detail. Never hover-only controls. Keep “why selected” to a quiet optional line or detail accordion; avoid metadata walls over imagery.

## Interaction hierarchy
Storefront nav: Discover / Queue / Dismissed / History / Closet demo. Category and occasion are separate dimensions; occasion chips Work / Athleisure / Daytime / Cold weather are tentative use-case tags, not facts about dress-code suitability. Her common thread may be fitted/relaxed proportion balance and comfortable clean shapes; do not force identical outfits. Fuzzy vest is one specific desire, not a wholesale fleece aesthetic. User preference for Vuori comfort/quality is a reported experience, not independent durability proof.

Search names/retailers, categories and color families; meaningful sort (name/retailer; price disabled or explained when all null). Filter selected count, chips, clear all, honest zero-results state with Reset. Unknown stock must not pass “available in my size.” Do not offer a “buyable” feed that silently contains references. Small reference collection notice: “Real pieces · observed references, not live stock.”

## Detail drawer
Desktop 760–880px wide, roughly 55% image / 45% information or a generous stacked layout; mobile full screen. Clear close, name, source, color label with its evidence qualifier, size guidance and prominent unknown-stock state. Primary action “Queue — demo”; secondary Save and Dismiss. Expandable sections: Why this reference / Fit & sizing / Fabric & care / Reviews & evidence / Source & attribution. No inferred model measurements presented as user fit, no star ratings from another variant, no fabricated gallery views. One supplied photo is a valid gallery.

“Open source product page” only for verified non-null URLs, explicitly reference link (may be another market), no fake checkout button. Unknown URL: non-clickable “Source page not verified.” Product-page click is never purchase. “Mark purchased — demo only” is a separate confirmation flow and never overwrites the real owned-reference designation. History/Closet use empty states by default. Demo-only sandbox may separately illustrate stale/sold-out/final-sale states, labeled at scene and field level, with no real-product IDs.

## Accessibility
Semantic headings/landmarks; pack tabs use ARIA tab semantics, arrow keys and visible selected/focus states. All controls keyboard operable, minimum 44px hit targets, visible 2px cobalt focus with offset. Drawer focus trap, Escape close, inert backdrop, focus return. Announces filter count and undo feedback, no color-only state. Verify WCAG AA contrast, 200% text zoom, reduced motion, touch and keyboard. Use one 1.5px-stroke plain SVG icon family (search/heart/plus/close/sliders/chevron); no icon font or network dependency.

## Visual acceptance checklist
- [ ] Full mockup feels like MUSE retail; pack navigation is subordinate and visually separate.
- [ ] Desktop 4 columns / tablet 3 / mobile 2; clean alignment and useful shopping density.
- [ ] Four strongest anchors appear early: cobalt Cotton On top, gray bomber, Halo tee, cream Alpine vest; pants support balance.
- [ ] No distorted/cut-off clothes, banners, retailer logo hero, generic stock or invented imagery.
- [ ] No dashboard cards, mauve UI, giant hero, oversized pills or decorative clutter.
- [ ] Source and unknown/reference state remain legible; sparse annotation does not conceal uncertainty.

## Functional acceptance tests for Build
- [ ] Search/filter/sort/count/reset and zero-results work; references excluded from buyable filter.
- [ ] Save/queue/dismiss(reason)/undo/restore work and persist in namespaced demo state; reset clears only that namespace; storage failure uses memory fallback.
- [ ] Detail opens/closes via keyboard, Escape and pointer, focus returns correctly; mobile sheet scrolls.
- [ ] Unknowns stay unknown after variant changes; missing price never becomes 0; no fabricated rating/stock.
- [ ] Outbound links only verified supplied URLs with noopener/noreferrer; null links have no clickable destination. No payment fields or simulated purchase from outbound click.
- [ ] All four pack tabs preserved; architecture/auth/security remain proposed, not implemented.
- [ ] Single HTML opens offline with embedded images; no runtime fetch/CDN/font dependency; readable image failure fallback.
- [ ] Test at 1440×900, 390×844 and 320px wide; keyboard, 200% zoom, reduced motion and contrast. Report tested vs untested explicitly.
