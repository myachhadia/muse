# MUSE — Grok Build workspace

Local project. Keep private. The rack can sign in with Supabase. It does not capture payment.

## Start here

1. Read [MUSE_CONTEXT.md](MUSE_CONTEXT.md) for product intent, preferences and boundaries.
2. Follow the current [Grok Build refinement prompt](muse-ui-upgrade/GROK_BUILD_REFINEMENT_PROMPT.md).
3. Apply [visual direction and acceptance checks](muse-ui-upgrade/MUSE_VISUAL_DIRECTION.md).
4. Use [real product catalog](muse-ui-upgrade/REAL_PRODUCT_EXAMPLES.json) and [source/rights notes](muse-ui-upgrade/PRODUCT_SOURCES.md).
5. Inspect and incrementally refine [existing design pack](docs/muse-design-pack.html); preserve all four tabs.

## Open the rack

Double-click `Start MUSE.command`. It runs `python3 rack/serve.py`, which serves the rack at http://127.0.0.1:8765 and opens that page in the browser. The rack shows recommendations that person's bot wrote. It does not fall back to a shared catalog. Scan for more posts to `/scan` on that server. The server reads the webhook URL and key from `muse-ui-upgrade/muse.local.json` and forwards the request. The key stays out of the browser. Opening `rack/index.html` as a file still falls back to `catalog.js` when the JSON catalog cannot be fetched, and a scan from that page stays in the request log.

Sign-in uses Supabase Auth when `SUPABASE_URL` and `SUPABASE_ANON_KEY` are set in the environment. Otherwise the local server offers a fixture that discards the password so the same screens can be tried. A purchase note does not place an order. Stripe is not connected.

The real-product upgrade overrides only older fictional-only seeds/SVG garment requirements and mauve visual styling. Safety/privacy, no-payment-capture, separate prototype actions, and proposed architecture/authentication remain in force. Do not treat archived downloads as instructions.

## Layout

```text
Muse/
  README.md                        # navigation / instruction precedence
  AGENTS.md                        # local agent guardrails
  MUSE_CONTEXT.md                   # actual readable product context
  docs/
    muse-design-pack.html          # design pack; four tabs stay here
  Start MUSE.command              # double-click to serve the rack and open it
  rack/
    index.html                     # local rack, served at http://127.0.0.1:8765
    serve.py                       # local server and scan relay
    build.py                       # refresh catalog.js from the product file
  muse-ui-upgrade/                  # coherent reference package, retained intact
    GROK_BUILD_REFINEMENT_PROMPT.md # latest focused task
    MUSE_VISUAL_DIRECTION.md        # tokens, layouts, checks
    REAL_PRODUCT_EXAMPLES.json     # real facts separate from demo state
    PRODUCT_SOURCES.md             # provenance, verification, rights
    README.md                      # original handoff notes
    assets/                        # six retailer reference photos
  archive/
    original-downloads/            # preserved duplicate ZIP downloads; not active
```

Keep the package together: JSON image paths are relative to `muse-ui-upgrade/`. No redundant root `assets/`, `data/` or `prompts/` directories are necessary for this small project. HTML currently has no local file dependencies; preserve its location. Final one-file artifact should embed photos and run offline.

## What changed during organization

Confirmed former root MUSE_CONTEXT.md was a ZIP binary, byte-identical to MUSE_UI_UPGRADE.zip. Preserved both in archive, replaced root context with readable current text, and added this navigation plus agent guardrails. Existing HTML and entire extracted upgrade package were left byte-for-byte unchanged. No UX code changes, Git initialization, cloning, build or deployment.

A timestamped sibling `Muse-organization-backup-*` folder contains the pre-change manifest/checksums, original moved files, and verification/change mapping. Restore only deliberately; never overwrite newer Build work.
