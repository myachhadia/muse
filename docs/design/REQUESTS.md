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
Need: Confirm `rack/build_hosted.py` publishes every file in `rack/fonts/` that `rack/muse-facelift.css` references, and tell the design bot the exact publish list so new design assets can be added through Chase. The stylesheet references self-hosted Inter, Source Serif 4, and Geist Mono. `copy_fonts` copies the whole `rack/fonts/` directory (woff2 and license text), not a named file list.
Selectors involved: none
Why: A new file in `rack/` is not published until Chase adds it. D1 needs the real list before any new font or asset.
Blocks: D1 typography, later design assets
Chase's answer:

### R-002 Drop unused Source Serif 4 files once Georgia ships
Asked (PT): 10:26 AM Nov 25, 2026
Frame or file link: `rack/fonts/`, `rack/build_hosted.py` (`copy_fonts`)
Need: After the Georgia headline change is on `main`, remove the unused Source Serif 4 files from the publish set. `copy_fonts` publishes every woff2 and txt under `rack/fonts/`, so deleting these files is what drops them: `source-serif-4-latin-500-italic.woff2`, `source-serif-4-latin-500-normal.woff2`, `source-serif-4-latin-600-normal.woff2`, `source-serif-4-latin-700-normal.woff2`, `source-serif-4-latin-ext-500-italic.woff2`, `source-serif-4-latin-ext-500-normal.woff2`, `source-serif-4-latin-ext-600-normal.woff2`, `source-serif-4-latin-ext-700-normal.woff2`, and `OFL-SourceSerif4.txt`.
Selectors involved: `--font-display` in `rack/muse-facelift.css` (the design bot changes that in the typography PR after D1)
Why: Display headlines become Georgia Bold, system stack `Georgia, "Times New Roman", serif`, not bundled. The hosted CSP is `font-src 'self'`. Leave the files in place until that PR has shipped, because `main` still requests them.
Blocks: typography PR, after it merges
Chase's answer:

### R-003 Delete the old taste JSON files
Asked (PT): 10:26 AM Nov 25, 2026
Frame or file link: `muse-ui-upgrade/MUSE_FEEDBACK.json`, `muse-ui-upgrade/NIGHTLY_PICKS.json`
Need: Delete those two files from the repo. Mya decided this on 25 Nov 2026 (O6).
Selectors involved: none
Why: They may hold personal taste data. They are not part of the design handoff. The design bot has not opened or deleted either file.
Blocks: repo hygiene
Chase's answer:

## Closed

(none)
