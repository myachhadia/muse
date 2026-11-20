# MUSE / landing polish v2

## Outcome
Preserve the landing-page direction and formatting Mya already likes; refine it to original MUSE premium editorial retail quality. This is an additive polish pass, not a rebrand/rebuild. Reference principles in `references/ALO_NOTES.md` are observed desktop evidence; the MUSE decisions below are proposals. No current-MUSE visual defects have been observed by this brief's author.

## User priorities and constraints
Mya likes Alo's landing page and wants professional-grade refinement. MUSE remains its own store: no Alo wordmark, imagery, campaign copy or exact layout clone. Premium/cool-girl is expressed by disciplined typography, image composition, rhythm and shopping clarity—not gradients, dashboard panels or ornament. Preserve functional shopping and the Buy with Muse concept with clear truthful status: no backend/payment capture added, no approval click presented as a completed order, no invented integrations, stock, reviews, prices or checkout capability.

## Reference-led translation
Alo demonstrates an editorial hero → categories → story → products rhythm and grouped, progressively revealed navigation. Adapt that rhythm where it supports MUSE; retain Mya’s appreciated formatting. Its sizable story hero is evidence against blindly minimizing every hero. Copy neither campaign imagery nor merchant promises. Mobile behavior must be designed and tested, not attributed to Alo.

## Proposed MUSE direction (not Alo observations)
- Warm off-white #FAF9F6, ink #191919, secondary #595954, fine rules #DDDCD6. Cobalt #2448C8 used sparingly for active/focus states. Existing brand choices may be retained where effective; blue garment preference is not a mandate for blue UI.
- One restrained sans family, optional editorial serif for short headlines only. 4/8/12/16/24/32/48/64 spacing scale; consistent page gutters and card baselines. No unnecessary boxed cards, huge rounded controls or emoji icon mix.
- Navigation: clear MUSE identity, direct shopping categories, accessible search and queue/save utility, no duplicated competing navigation. Align hierarchy to actual existing functionality, not imagined backend features.
- Hero: one clear editorial proposition and shopping CTA. Choose image scale/crop from verified reference principles and actual MUSE imagery; do not reflexively remove or shrink a hero the user likes. Ensure the next shopping section is discoverable and the CTA usable on small screens. No stock-photo padding or fake claims.
- Product imagery: consistent aspect-ratio system, intentional focal points, preserve garment details, no stretching. Use existing source-backed product imagery and rights notes; research screenshots are not website assets.
- Grid/content rhythm: calm product-first modules, 4 desktop columns if appropriate to existing design, 2 mobile; restrained metadata and honest unknowns. Put bot rationale, confidence/evidence, source timestamps and fit detail behind progressive disclosure; the retail surface should not read like a bot dashboard. Keep reference-only/unknown-stock status discoverable and truthful. Smooth transition from editorial landing to shopping. Save/queue/dismiss remain reachable without clutter.

## P0 — assess and refine first
Build renders current app/PR and records actual issues before deciding changes. Preserve approved direction; prioritize consistency of type, alignment, spacing, nav/CTA hierarchy, hero crop and mobile layout. Address only issues demonstrated in the rendered app. Keep existing flows and truthful Buy with Muse semantics. Avoid architecture changes and generated-catalog churn.

## P1 — finish after P0 passes
Refine card details, hover/focus states, subtle transitions, empty states and image loading behavior. Make limited reusable style/component changes rather than brittle one-off overrides. No broad refactor, dependency upgrades, new feature scope or backend work.

## Acceptance matrix for Build
| Viewport / mode | Visual acceptance | Functional acceptance |
|---|---|---|
| 1440×900 desktop | Consistent max-width/gutters; balanced hero and shopping transition; type hierarchy and aligned cards | Nav, shopping CTA, search/filter, detail and save/queue paths retain behavior |
| 1280×800 desktop | No awkward wraps, collision or cropped controls; editorial rhythm remains coherent | Same key flows; overlays remain usable |
| 390×844 mobile | Purposeful hero crop and headline wraps; visible CTA, two-column products where suitable, no page overflow | Touch targets at least 44px; menu and details usable; no hover-only actions |
| 375×812 mobile | No clipped content or horizontal page scroll; readable captions and prices/unknowns | Sticky UI does not hide controls or content; sheets scroll correctly |
| Keyboard / 200% text zoom | Visible focus, readable reflow; WCAG AA text/control contrast | Tab order, menus, dialogs, Escape and focus return; no keyboard traps |
| Reduced motion / image failure | Reduced-motion preference honored; alt/fallback preserves layout | Broken images or storage failure do not prevent essential interaction |

Buy with Muse must clearly distinguish intent/approval, pending capability, and confirmed purchase. No new payment form or automatic transaction. Unknown source facts remain unknown. Supplied retail-photo rights remain unverified: private prototype only until cleared/replaced.

## Evidence required after implementation
Actual before/after screenshots at all four viewport sizes, same page state and comparable scroll position; include landing top and first shopping section. Report concrete observed issues, files changed, tests actually executed, any failed/untested cases, regression check of current flows and remaining decisions. A brief is not proof of a completed audit.
