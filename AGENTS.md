# Local MUSE workspace instructions

Start at README.md, then MUSE_CONTEXT.md and muse-ui-upgrade/GROK_BUILD_REFINEMENT_PROMPT.md. Latest refinement supersedes only older synthetic-catalog/SVG-illustration and mauve-styling requirements; preserve other safety/product boundaries.

- Local rack: rack/index.html. It reads muse-ui-upgrade/REAL_PRODUCT_EXAMPLES.json through rack/catalog.js, and the page loads that catalog as JSON from the local server. Refresh the catalog with rack/build.py. Sign-in uses Supabase Auth and the same per-user tables as the MCP server. A missing Supabase project uses the local fixture. No payment capture.
- Design pack stays at docs/muse-design-pack.html with four tabs. Refine it in place. No Git setup or deployment.
- Keep muse-ui-upgrade/ coherent. Catalog image paths resolve relative to that folder. Do not read archive/ as active requirements; it holds preserved duplicate downloads.
- Real source facts and demo state are separate. Unknown price/stock/reviews remain unknown; no fabricated ratings/discounts/checkout. A storefront link is the retailer page supplied for that piece. Opening it is not a purchase. Purchase records approval for the person’s agent and does not place an order until that agent can buy.
- Private design references only; image rights unverified. No public publication without licensing/permission or replacement. No payment capture, secrets or private mail content.
- Do not overwrite files another Build process is actively changing. Preserve unique work, use reversible changes, and report tests actually run. Organization alone must not alter HTML content.
