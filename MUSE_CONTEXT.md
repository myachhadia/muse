# MUSE — product context

## Start here / current instruction priority
This is the readable root context. The former file with this name was actually a duplicate ZIP; it is preserved at `archive/original-downloads/MUSE_CONTEXT.misnamed-zip.zip`.

Read `README.md`, then this context, then `muse-ui-upgrade/GROK_BUILD_REFINEMENT_PROMPT.md`. The refinement prompt and `muse-ui-upgrade/MUSE_VISUAL_DIRECTION.md` supersede earlier fictional-only catalog/SVG garment requirements and mauve visual styling ONLY. Keep the original product/security boundaries below. Do not use archived downloads as active instructions.

## Purpose and deliverable
MUSE is Mya's own original personal clothing storefront, curated by Muse. Muse proposes candidates; Mya explores, filters, saves, queues or dismisses, visits retailers, explicitly confirms purchases, and may add them to a closet. Do not impersonate a retailer or copy its branding.

Current output includes the design pack at `docs/muse-design-pack.html` and the local rack. The rack signs in with Supabase Auth and stores saves, dismissals, purchase notes, and closet rows in the same per-user tables the MCP server uses. A purchase note does not place an order or take payment. Stripe is not connected. Do not deploy from this slice.

Use the six observed real reference pieces in `muse-ui-upgrade/REAL_PRODUCT_EXAMPLES.json` and the six associated photos in its `assets/` folder. Resolve catalog image paths relative to `muse-ui-upgrade/`, not the project root. These are style references, not verified buyable offers or live sync. Prices intentionally null; stock unknown. Any synthetic edge-case scenario must be clearly labeled and separate from real-product facts. Inline assets/data/CSS/JS into the final one-file HTML; no runtime network dependencies.

## Style context: facts versus provisional interpretation
- Height: 5ft3. Other measurements/inseam unknown. Tentative XS for one fitted cami is not universal sizing; XS confirmed only for the specific Cotton On pair in the reference catalog.
- Loves Cotton On Close Knit V-Neck Top and Luxe Tuck Hem Bomber. Saturated royal/cobalt-like blue is a strong favorite and personally flattering in her assessment; official blue color name unverified. Likes mock neck and restrained bomber feel, not necessarily all bomber jackets.
- Vuori Halo tee and Alpine vest appeal for comfort and perceived fabric/quality. Light blue is appealing; fuzzy vest is a one-off desire, not a blanket fleece aesthetic. User quality perception is not independent durability evidence.
- Wants a cohesive identity across work, athleisure, casual daytime and winter, not identical outfits. Work suitability depends on dress code. Fitted simple tops, relaxed trousers/denim, low/lowish-rise subtle bootcut/flare and shorter suitable lengths are provisional signals. Do not infer every shared feature or styling piece is desired.
- Familiar stores include Princess Polly, Edikted, Vuori, Reformation, Aritzia, Abercrombie, Free People and Cotton On; not all vetted for quality.
- Historical feedback: Aritzia Original Contour Sparks Tank was a cute basic but $48 too expensive for that item, and observed XL did not meet size needs. Not a current offer or global budget ceiling. Category budgets and further style training remain open.

## Product rules
Quality/style/fit before discount. Vet unfamiliar brands and verify with Mya. Correct-size stock gates buy recommendations; wrong-size/sold-out inspiration stays separate. Do not pad a buyable feed with unverified references.

Production `buyable` is server-computed from known suitable-size availability, sufficiently fresh evidence and safe permitted destination. Never trust ingestion-supplied eligibility. Unknown size/stock, stale evidence, unsafe URL or missing mapping fails with a reason. Freshness threshold is a deployment decision. Stock does not guarantee fit.

Distinguish body charts, garment measurements, ease/stretch and returns risk. Separate style/fit/quality evidence from interpretation; no fake probability scores. Compare-at is not observed savings; price history starts with actual observations. Shipping/tax unknowns remain unknown.

## Boundaries
V1: curated feed, filters/details, queue/dismiss/restore, retailer handoff, explicit purchase confirmation. Closet/scanning/newsletters/lessons/challenges later. No autonomous purchases, payment capture, checkout iframe, universal API, guaranteed live stock or authorized recurring jobs in this task. Clicking outbound never proves purchase; prototype actions are clearly demo-only.

Muse write access needs a supported integration after deployment, not inherited sessions/secrets. Separate user and machine authentication. Ingestion cannot change user feedback, queue/save/dismiss state, purchases, closet, approvals or settings; re-ingestion preserves all of these. Separate authorized user flows govern user state.

Keep local project private. No credentials, addresses, payment data or private screenshots. Namespaced localStorage is demo convenience, not authentication/security. Merchant API permissions and image rights require source-specific verification. Public availability and attribution do not confer republication rights; supplied photos are private design references only and must be licensed/cleared or replaced before publication.
