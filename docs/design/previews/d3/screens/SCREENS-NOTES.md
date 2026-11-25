> Canonical D3 notes for the PR are in [`../D3-NOTES.md`](../D3-NOTES.md) (CSS list and REQUESTS merged and numbered). This file is the screens working log.

# D3 screens: Saved, Closet, Style (25 Nov 2026, fixtures only)
File: `muse-d3-screens.html` (standalone, images inlined from the prototype's fixture photos). Source: `src/` (`base.css` = tokens, rack header, cards and drawer copied from the prototype; `screens.css` = new; `body.html`, `app.js`; build with `python3 src/build.py`; renders with `node src/shot.mjs [names] [widths]`; click-through test `node src/flow.mjs`, 34 checks pass, no JS errors).

## Merge notes for the prototype
- Routes: `#saved`, `#closet`, `#style`; empty states `#saved-empty`, `#closet-empty`, `#style-empty`; drawer `#saved/<id>`, `#closet/<id>`, `#style/<id>`; dialogs `#saved/<id>/pass`, `#saved/<id>/bought`, `#closet/<id>/remove`, `#closet/add`, `#style/del-<rowid>`, `#signout`. Ids are the short fixture keys (dress, knit, ...). Back, scrim, Esc and browser Back close one step. Screens fade 200ms, off under reduced motion.
- Header: same `.r-bar` as the prototype. Rack, Agents, Profile, Help and the Sign out target are plain links to `../muse-d3-prototype.html` and `../../d2/d2-preview.html`. When merged, swap them for `data-go` routes. Rack in the prototype needs a Saved link to `#saved` (the prototype nav items are inert today).
- Reused unchanged from the prototype: tokens, `.btn*`, `.orb`, `.icon-btn`, `.r-bar`, `.r-nav`, `.r-search` (now holds a real `<input>`), `.chips/.chip`, `.grid/.card/.photo/.ctl/.meta/.tag/.nophoto`, `.overlay/.sheet/.sh-*/.acts/.secs/.reason/.kv`.
- The photo list is the same 11 fixture photos. No photo repeats on one screen (the drawer shows the card's photo behind the scrim on desktop, as in the prototype; full-screen on phones).

## What each screen holds (and the doc lines behind it)
| Screen | Contents | Source |
|---|---|---|
| Saved | h1 "Saved" + piece count, category chips with counts, Sort (Newest / Price / Brand), 4-col grid (2 on phone) of rack cards: X top-left = Pass, filled ink heart top-right = remove from Saved, name under photo with price. Drawer = same drawer as the rack (Open at retailer, I bought this, Pass, "Why this piece", Fit and details). Pass and I bought this open an optional reason dialog with Skip. Empty state is type only. Undo toast after every change. | PAGES.md: "Saved - Grid, empty"; DECISIONS: cards, X top-left, destructive confirm; HANDOFF 2: drawer holds retailer and bought buttons; rack/app.js `closetView`/card logic for Sort |
| Closet | h1 "My Closet", Add a piece, stats (Pieces, Spent, Saved vs original prices), source chips (All / Bought / Added by you), filters Category, Subcategory (needs a category), Brand, Color, Sort, "Closet insights" (Top colors, Top brands, why you bought), grid of closet cards (brand, name, price, color and size or "not recorded", Bought date tag or "Added by you" tag), no-photo card = flat well + Georgia name. Drawer shows paid price, color, size, Remove from closet (danger outline) -> confirm dialog "Remove this piece from your closet?". "Add a piece" dialog. Coming-later panel (Outfits, Scheduling). Empty state is type only. | PAGES.md: "Closet - Grid, empty, remove confirm", "Add a piece"; HANDOFF 2: Remove from closet uses danger + "Are you sure?"; rack/app.js `closetView` and `index.html #add-piece` (fields: Link, Title, Price, Image URL, Category); Mya's Closet description (outfits, scheduling and more later) |
| Style | h1 "Your style", Style summary (agent-written, Georgia) with "Written by <agent>" + Lead agent pill + update date, and the note "Closet scout writes this summary because it was your first agent. Change your lead agent in Agents." (Agents links to the Agents screen). "Your reasons" with All / Saved / Passed / Bought filter, rows (56px thumb slot always present, kind + date, piece name opens the drawer, reason, Edit reason inline, delete -> confirm), "Your agents last picked up reasons on ..." disclosure. Empty: summary not written yet, No reasons yet. "In your words" is gone. | PAGES.md: "Style - Agent summary, editable reasoning rows / Populated, empty, lead-agent note" (Mya dropped "In your words" on 25 Nov 2026); DECISIONS (updated): taste is learned only from optional reasons on save, buy and pass, and editable Style rows; ux-polish-spec Style item 7 (thumb slot always rendered); rack/app.js `styleView`, `reasonEditSection`, `styleLearned`. Drop `ownWordsForm`. |

## CSS to ship (rack/muse-facelift.css, after the D3 rack CSS from D3-NOTES.md)
Everything below is new relative to the prototype base. Mini-structure: header menu popover; `.fld/.sel` select pills; Saved/Closet toolbar; `.stats`, `.insights`, `.soon-panel`, `.fgroup` (Filters disclosure on phones); Style `.page/.panel/.sum-*/.attrib/.sum-share/.reasons/.rlist/.rrow/.rthumb/.rkind/.racts/.del/.learned`; `.dlg/.dialog` dialogs; `.toast`. Key values: panels surface + 1px border + radius-md, padding space-8 (space-5 phone); rows min 56px thumb 56x72 (48x64 phone), border-subtle dividers; summary Georgia 400 26/36 (22/32 phone); toast = inverse bg, radius-sm, 48px tall, Undo underlined; dialogs 440px radius-lg padding space-8, phone bottom-aligned with stacked 48px buttons (primary first).
```css
/* ===== D3 screens: Saved, Closet, Style (additions on top of the prototype's base) ===== */
.btn-danger{background:var(--color-danger);color:#fff;border-color:var(--color-danger);box-shadow:var(--shadow-xs)}
.btn-danger:hover{background:#912018;border-color:#912018}
.btn-danger-quiet{background:var(--color-surface);color:var(--color-danger);border-color:var(--color-danger)}
.btn-danger-quiet:hover{background:var(--color-danger-soft)}
.btn-sm{min-height:44px;padding:0 var(--space-4)}
.link{font:var(--text-label);text-decoration:underline;text-underline-offset:3px;min-height:44px;display:inline-flex;align-items:center}
.link:hover{color:var(--color-accent)}
.muted{color:var(--color-muted)}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}

/* header additions */
.wordmark{display:inline-flex;align-items:center;min-height:44px}
.r-search input{flex:1;min-width:0;border:0;background:none;font:var(--text-body);color:var(--color-ink);outline:none;height:100%}
.r-search input::placeholder{color:var(--color-muted)}
.r-search:focus-within{border-color:var(--color-focus);box-shadow:0 0 0 3px var(--color-accent-soft);background:var(--color-surface)}
.r-search .icon{color:var(--color-muted)}
.orb-btn[aria-expanded=true] .orb{box-shadow:0 0 0 2px var(--color-surface),0 0 0 3px var(--color-ink)}
.menu-wrap{position:relative}
.menu{position:absolute;top:calc(100% + 8px);right:0;width:240px;background:var(--color-surface);border:1px solid var(--color-border);border-radius:var(--radius-md);box-shadow:var(--shadow-m);padding:var(--space-2);display:none;flex-direction:column;z-index:30;opacity:0;transition:opacity 120ms var(--ease-standard)}
.menu.shown{display:flex}.menu.in{opacity:1}
.menu a,.menu button{min-height:44px;display:flex;align-items:center;padding:0 var(--space-3);border-radius:var(--radius-sm);font:var(--text-label);text-align:left;width:100%}
.menu a:hover,.menu button:hover{background:var(--color-well)}
.menu a[aria-current=page]{background:var(--color-well)}
.menu hr{border:0;border-top:1px solid var(--color-border-subtle);margin:var(--space-1) 0}
.menu .danger{color:var(--color-danger)}
.menu .danger:hover{background:var(--color-danger-soft)}
.menu .ph-only{display:none}

/* page heads */
.r-head{align-items:flex-end}
.r-head .kicker{display:block}
.head-tools{display:flex;gap:var(--space-3);align-items:center}
.fld{display:flex;flex-direction:column;gap:var(--space-1);min-width:0}
.fld>span{font:var(--text-caps);letter-spacing:.08em;text-transform:uppercase;color:var(--color-muted)}
.sel{height:44px;border-radius:var(--radius-sm);border:1px solid var(--color-border-strong);background:var(--color-surface) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' viewBox='0 0 24 24' fill='none' stroke='%235C5A55' stroke-width='1.75' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E") no-repeat right 12px center;appearance:none;-webkit-appearance:none;padding:0 36px 0 14px;font:500 14px/20px var(--font-sans);color:var(--color-ink);width:100%;cursor:pointer;transition:border-color 120ms var(--ease-standard)}
.sel:hover{border-color:var(--color-ink)}
.sel:disabled{opacity:.5;cursor:not-allowed}
.sel:disabled:hover{border-color:var(--color-border-strong)}
.chip{cursor:pointer;transition:background-color 120ms var(--ease-standard),border-color 120ms var(--ease-standard)}
.chip:hover{border-color:var(--color-ink)}
.chip .n{color:var(--color-muted);margin-left:6px;font-weight:400}
.chip.on .n{color:#C9C6BE}
.toolbar{align-items:center}
.toolbar .chips{padding:2px 0}
.empty-count{font:var(--text-small);color:var(--color-muted)}

/* cards (rack card, reused) */
.card .name{text-align:left}
.card .name:hover,.card a.name:hover{text-decoration:underline;text-underline-offset:3px}
.ctl{cursor:pointer}
.ctl:hover span{background:#fff;box-shadow:var(--shadow-m)}
.ctl span{transition:box-shadow 120ms var(--ease-standard)}
.card{transition:opacity var(--motion-slow) var(--ease-standard)}
.card.leaving{opacity:0}
.cmeta{font:var(--text-small);color:var(--color-muted)}
.tag.line{background:var(--color-surface);border:1px solid var(--color-border-strong)}
.nophoto .t{font:700 22px/28px var(--font-display);letter-spacing:-0.01em}
.nophoto .nf{font:var(--text-small);color:var(--color-muted)}
.photo>a{display:block}
.photo>a.nophoto{display:flex}

/* empty + no-results (type only) */
.empty{padding:var(--space-24) var(--space-4);display:flex;flex-direction:column;align-items:center;text-align:center;gap:var(--space-2);max-width:520px;margin:0 auto}
.empty h2{font:var(--text-display-m);letter-spacing:-0.025em}
.empty p{color:var(--color-muted);margin-bottom:var(--space-4)}
.empty .row{display:flex;gap:var(--space-3);flex-wrap:wrap;justify-content:center}
.none{padding:var(--space-12) 0;text-align:center;color:var(--color-muted);display:flex;flex-direction:column;align-items:center;gap:var(--space-3)}

/* closet */
.stats{display:grid;grid-template-columns:repeat(3,1fr);gap:var(--space-6);margin-bottom:var(--space-8)}
.stat{background:var(--color-surface);border:1px solid var(--color-border);border-radius:var(--radius-md);padding:var(--space-5) var(--space-6);display:flex;flex-direction:column;gap:var(--space-1)}
.stat .k{font:var(--text-caps);letter-spacing:.08em;text-transform:uppercase;color:var(--color-muted)}
.stat .v{font:var(--text-display-m);letter-spacing:-0.025em}
.stat .s{font:var(--text-small);color:var(--color-muted)}
.filters{display:grid;grid-template-columns:repeat(5,1fr);gap:var(--space-4);margin-bottom:var(--space-6)}
.insights{display:grid;grid-template-columns:auto repeat(3,1fr);gap:var(--space-8);align-items:start;padding:var(--space-5) var(--space-6);background:var(--color-subtle);border:1px solid var(--color-border-subtle);border-radius:var(--radius-md);margin-bottom:var(--space-8)}
.insights h2{font:var(--text-h3)}
.insights .k{font:var(--text-caps);letter-spacing:.08em;text-transform:uppercase;color:var(--color-muted);display:block;margin-bottom:var(--space-1)}
.insights p{font:var(--text-label)}
.soon-panel{margin-top:var(--space-16);border:1px dashed var(--color-border-strong);border-radius:var(--radius-md);padding:var(--space-8);display:grid;grid-template-columns:5fr 7fr;gap:var(--space-8);align-items:start}
.soon-panel h2{font:var(--text-display-m);letter-spacing:-0.025em;margin-top:var(--space-2)}
.soon-panel p{color:var(--color-muted)}
.soon-list{list-style:none;display:flex;flex-direction:column;margin-top:var(--space-4)}
.soon-list li{min-height:44px;display:flex;align-items:center;justify-content:space-between;border-top:1px solid var(--color-border-subtle);font:var(--text-label);color:var(--color-ink)}
.soon-list li span{font:var(--text-small);color:var(--color-muted)}

/* style */
.page{max-width:880px;margin:0 auto}
.page .r-head{margin-bottom:var(--space-8)}
.panel{background:var(--color-surface);border:1px solid var(--color-border);border-radius:var(--radius-md);padding:var(--space-8)}
.panel+.panel{margin-top:var(--space-6)}
.sum-k{font:var(--text-caps);letter-spacing:.08em;text-transform:uppercase;color:var(--color-muted)}
.sum-text{font:400 26px/36px var(--font-display);letter-spacing:-0.01em;margin:var(--space-3) 0 var(--space-5);max-width:720px}
.sum-text.is-empty{font:400 20px/30px var(--font-display);color:var(--color-muted)}
.attrib{display:flex;align-items:center;gap:var(--space-3);flex-wrap:wrap;padding-top:var(--space-5);border-top:1px solid var(--color-border-subtle)}
.attrib .orb{width:24px;height:24px;--avatar:var(--color-avatar-mist);flex:none}
.attrib .who{font:var(--text-label)}
.attrib .pickedby{margin-top:0}
.sum-share{font:var(--text-small);color:var(--color-muted);margin-top:var(--space-3)}
.sum-share a{color:inherit;text-decoration:underline;text-underline-offset:3px}
.sum-share a:hover{color:var(--color-ink)}
.tin{flex:1;min-width:0;min-height:48px;border-radius:var(--radius-sm);border:1px solid var(--color-border-strong);background:var(--color-surface);padding:0 14px;font:var(--text-body);color:var(--color-ink);transition:border-color 120ms var(--ease-standard),box-shadow 120ms var(--ease-standard)}
.tin::placeholder{color:var(--color-muted)}
.tin:hover{border-color:var(--color-ink)}
.tin:focus{outline:none;border-color:var(--color-focus);box-shadow:0 0 0 3px var(--color-accent-soft)}
.reasons{margin-top:var(--space-12)}
.reasons h2{font:var(--text-display-m);font-size:28px;line-height:34px;letter-spacing:-0.02em}
.reasons .lead2{color:var(--color-muted);margin:var(--space-1) 0 var(--space-5)}
.rlist{background:var(--color-surface);border:1px solid var(--color-border);border-radius:var(--radius-md);padding:0 var(--space-6);margin-top:var(--space-5)}
.rrow{display:grid;grid-template-columns:56px minmax(0,1fr) auto;gap:var(--space-4);padding:var(--space-5) 0;border-top:1px solid var(--color-border-subtle);align-items:start;transition:opacity var(--motion-slow) var(--ease-standard)}
.rrow:first-child{border-top:0}
.rrow.leaving{opacity:0}
.rthumb{display:block;width:56px;height:72px;border-radius:var(--radius-sm);overflow:hidden;background:var(--color-well)}
.rthumb img{width:100%;height:100%;object-fit:cover}
.rcopy{display:flex;flex-direction:column;gap:2px;min-width:0}
.rkind{font:var(--text-caps);letter-spacing:.08em;text-transform:uppercase;color:var(--color-muted);display:flex;gap:var(--space-2);align-items:center}
.rkind i{width:6px;height:6px;border-radius:50%;background:var(--color-ink);display:inline-block}
.rkind.k-passed i{background:transparent;box-shadow:inset 0 0 0 1px var(--color-muted)}
.rkind.k-bought i{background:var(--color-success)}
.rtitle{font:var(--text-label);font-size:15px;line-height:22px;text-align:left;display:inline;align-self:flex-start}
.rtitle:hover{text-decoration:underline;text-underline-offset:3px}
.rreason{font:var(--text-body);color:var(--color-ink);margin-top:2px;overflow-wrap:anywhere}
.rreason.blank{color:var(--color-muted)}
.racts{display:flex;align-items:center;gap:var(--space-1)}
.racts .btn-ghost{min-height:44px;padding:0 var(--space-3);font:var(--text-label);color:var(--color-muted);border-radius:var(--radius-full)}
.racts .btn-ghost:hover{color:var(--color-ink)}
.del{width:44px;height:44px;border-radius:var(--radius-full);display:inline-flex;align-items:center;justify-content:center;color:var(--color-muted);transition:background-color 120ms var(--ease-standard),color 120ms var(--ease-standard)}
.del:hover{color:var(--color-danger);background:var(--color-danger-soft)}
.redit{display:flex;gap:var(--space-2);margin-top:var(--space-2);align-items:stretch;flex-wrap:wrap}
.redit .tin{min-width:200px}
.learned{margin-top:var(--space-6);border:1px solid var(--color-border-subtle);background:var(--color-subtle);border-radius:var(--radius-md)}
.learned summary{list-style:none;min-height:56px;padding:0 var(--space-5);display:flex;align-items:center;justify-content:space-between;gap:var(--space-4);font:var(--text-label);cursor:pointer}
.learned summary::-webkit-details-marker{display:none}
.learned[open] summary svg{transform:rotate(180deg)}
.learned ul{list-style:none;padding:0 var(--space-5) var(--space-4);display:flex;flex-direction:column}
.learned li{padding:var(--space-3) 0;border-top:1px solid var(--color-border-subtle);font:var(--text-small);color:var(--color-muted)}
.learned li b{color:var(--color-ink);font-weight:500}

/* overlays: dialogs + toast */
.dlg{position:fixed;inset:0;z-index:40;display:none;align-items:center;justify-content:center;padding:var(--space-4);opacity:0;transition:opacity var(--motion-slow) var(--ease-standard)}
.dlg.shown{display:flex}.dlg.in{opacity:1}
.dlg .scrim{position:absolute;inset:0}
.dialog{position:relative;width:440px;max-width:100%;max-height:calc(100vh - 32px);overflow:auto;background:var(--color-surface);border-radius:var(--radius-lg);box-shadow:var(--shadow-l);padding:var(--space-8);display:flex;flex-direction:column;gap:var(--space-2)}
.dialog h2{font:var(--text-display-m);letter-spacing:-0.015em}
.dialog>p{color:var(--color-muted);margin-bottom:var(--space-2)}
.dialog .acts{display:flex;gap:var(--space-3);margin-top:var(--space-4)}
.dialog .acts .btn{flex:1 1 0;min-height:48px}
.dialog .chips{flex-wrap:wrap;margin:var(--space-2) 0 var(--space-3)}
.dialog .fld{margin-top:var(--space-3)}
.dialog .fld>label{font:var(--text-label)}
.dialog .err{min-height:20px;font:var(--text-small);color:var(--color-danger);margin-top:var(--space-1)}
.dialog .close{position:absolute;top:var(--space-3);right:var(--space-3)}
.toast{position:fixed;left:50%;bottom:var(--space-6);transform:translate(-50%,8px);z-index:60;background:var(--color-inverse);color:#fff;border-radius:var(--radius-sm);padding:0 var(--space-2) 0 var(--space-4);min-height:48px;display:flex;align-items:center;gap:var(--space-2);font:var(--text-label);box-shadow:var(--shadow-m);opacity:0;pointer-events:none;transition:opacity var(--motion-slow) var(--ease-standard),transform var(--motion-slow) var(--ease-out);max-width:calc(100vw - 32px)}
.toast.on{opacity:1;transform:translate(-50%,0);pointer-events:auto}
.toast button,.toast a{min-height:44px;padding:0 var(--space-3);text-decoration:underline;text-underline-offset:3px;font:600 14px/20px var(--font-sans);display:inline-flex;align-items:center}
.sheet .btn-danger-quiet{width:100%}
.sh-title .tags{display:flex;gap:var(--space-2);flex-wrap:wrap;margin-top:var(--space-2)}
.sh-title .tags .pickedby,.sh-title .tags .tag{margin-top:0}
.quote-edit{align-self:flex-start}
.kv dd{overflow-wrap:anywhere}

@media (prefers-reduced-motion:reduce){.card,.rrow,.dlg,.toast,.menu,.sel,.chip,.del,.tin{transition:none!important}html{scroll-behavior:auto}}

@media (max-width:1100px){
 .filters{grid-template-columns:repeat(3,1fr)}
 .insights{grid-template-columns:repeat(3,1fr)}
 .insights h2{grid-column:1/-1}
}
@media (max-width:720px){
 .r-bar{height:64px;padding:0 var(--space-2) 0 var(--space-4);gap:0}
 .r-bar.has-search{height:auto;flex-wrap:wrap;padding-bottom:var(--space-3)}
 .r-bar.has-search .wordmark{height:64px}
 .r-bar.has-search .r-phone{height:64px}
 .r-search,.r-nav{display:none}
 .has-search .r-search{display:flex;order:3;flex:1 0 100%;max-width:none}
 .r-phone{display:flex;margin-left:auto;align-items:center}
 .menu{position:fixed;left:var(--space-4);right:var(--space-4);top:68px;width:auto}
 .menu .ph-only{display:flex}
 .r-wrap{padding:var(--space-5) var(--space-4) var(--space-16)}
 .r-head h1{font:var(--text-display-m);letter-spacing:-0.025em}
 .r-head{margin-bottom:var(--space-4)}
 .r-head .head-tools .fld{display:none}
 .toolbar{margin:0 calc(-1*var(--space-4)) var(--space-5);padding-left:var(--space-4)}
 .toolbar .fld{display:none}
 .grid{grid-template-columns:repeat(2,1fr);gap:var(--space-8) var(--space-3)}
 .ctl{top:var(--space-1)}.ctl.l{left:var(--space-1)}.ctl.r{right:var(--space-1)}
 .ctl span{width:32px;height:32px}
 .sheet{width:100%;border-radius:0}
 .sh-body{padding:var(--space-4) var(--space-4) var(--space-8)}
 .stats{grid-template-columns:1fr;gap:0;border:1px solid var(--color-border);border-radius:var(--radius-md);background:var(--color-surface);margin-bottom:var(--space-5)}
 .stat{border:0;border-radius:0;flex-direction:row;align-items:baseline;justify-content:space-between;gap:var(--space-3);padding:var(--space-4) var(--space-5);flex-wrap:wrap}
 .stat+.stat{border-top:1px solid var(--color-border-subtle)}
 .stat .v{font:700 22px/28px var(--font-display);order:2}
 .stat .s{order:3;flex-basis:100%;margin-top:-4px}
 .filters{grid-template-columns:1fr 1fr;gap:var(--space-3)}
 .insights{grid-template-columns:1fr;gap:var(--space-4);padding:var(--space-5)}
 .soon-panel{grid-template-columns:1fr;padding:var(--space-6) var(--space-5);gap:var(--space-4);margin-top:var(--space-12)}
 .soon-panel h2{font:700 24px/30px var(--font-display)}
 .panel{padding:var(--space-5)}
 .sum-text{font:400 22px/32px var(--font-display)}
 .reasons{margin-top:var(--space-8)}
 .rlist{padding:0 var(--space-4)}
 .rrow{grid-template-columns:48px minmax(0,1fr);gap:var(--space-3)}
 .rthumb{width:48px;height:64px}
 .racts{grid-column:2;margin-left:calc(-1*var(--space-3))}
 .dialog{padding:var(--space-6) var(--space-5)}
 .dlg{align-items:flex-end;padding:var(--space-2)}
 .dialog .acts{flex-direction:column-reverse}
 .toast{left:var(--space-4);right:var(--space-4);transform:translate(0,8px);bottom:calc(var(--space-4) + env(safe-area-inset-bottom));max-width:none;justify-content:space-between}
 .toast.on{transform:none}
}

/* closet filters: always open on desktop, a "Filters" disclosure on phones */
.fgroup summary{display:none}
@media (max-width:720px){
 .fgroup{margin-bottom:var(--space-5);border:1px solid var(--color-border);border-radius:var(--radius-md);background:var(--color-surface)}
 .fgroup summary{display:flex;list-style:none;min-height:48px;padding:0 var(--space-4);align-items:center;justify-content:space-between;font:var(--text-label);cursor:pointer}
 .fgroup summary::-webkit-details-marker{display:none}
 .fgroup[open] summary svg{transform:rotate(180deg)}
 .fgroup .filters{padding:0 var(--space-4) var(--space-4);margin-bottom:0}
 .stats{overflow:hidden}
}
```

## REQUESTS.md candidates for Chase
Mapped to the live app (selectors from `rack/app.js` on main).
1. **Saved: card X and heart** (same as the D3 card request). Saved reuses the rack card, so it needs the dismiss X before the heart in markup and a filled-heart state that unsaves. Sort Newest/Price/Brand and the category chips (counts) are new on Saved; Saved currently has no toolbar. Data: each saved piece's category and price (already on the item).
2. **Closet: one grid with a source filter.** Today Closet has two blocks (purchases, "Pieces you added"). The design merges them into one grid with chips All / Bought / Added by you and filters on both. Needs a `source` per closet row (bought | added), a `paid` price, `color`, `size`, `bought_at` and a `added_at`. Needs `closetRows()` to include added pieces. Subcategory stays disabled until a category is chosen (current behavior).
3. **Closet totals:** Pieces, Spent and Saved all count every closet piece, including pieces you added (Mya, 25 Nov 2026). Use the paid price when the piece was marked bought, otherwise the listed price; Saved is still versus original / compare-at prices. Today the app only totals purchases — extend the counters.
4. **Closet insights** "Why you bought" (today "Purchase reasons"): top reason labels from bought rows. Design assumes at most 2-3 short labels.
5. **Remove from closet** confirm: copy "Remove this piece from your closet?" kept. Added body line ("Your agents will stop treating it as something you own.") is design copy: Chase/Mya to confirm it is true.
6. **Add a piece** dialog: same fields as `#add-piece` today minus the Subcategory select (design drops it; Chase can keep it). Primary = "Add to closet", Cancel as a secondary button (today a text button). No-photo pieces render the flat well with the Georgia name.
7. **Style:** (a) Replace "training data" caption with "Your agents learn from every reason you leave." (b) Show who wrote the summary: agent name + app, a "Lead agent" pill and update date; needs `style_summary_author` (agent name, app, updated_at) and which agent is the lead. Note copy: "<agent> writes this summary because it was your first agent. Change your lead agent in Agents." with Agents linking to `#agents`. (c) Drop `ownWordsForm` / "In your words" from Style. Mya removed this feature on 25 Nov 2026; do not keep the field, Save, counter or "Edit preferences" link on this page. (d) Reasons: rename "Dismissed" -> "Passed" in labels and tabs to match the card verb; add a Bought tab (rows already have kind Bought); always render the 56px thumb slot; "Add a reason" when blank (today shows nothing/"No reason given"); delete uses a confirm dialog instead of the inline "Delete this? Yes / Cancel". (e) The name form ("What should Muse call you?") is not on this design's Style page because the D2 Profile card now owns "Name on your cards"; remove it here.
8. **Drawer from Saved, Closet and Style rows:** needs `data-action="open"` on the row title and thumb (Style rows today link out). Style-row drawer shows "Your reason" + Edit reason; passed pieces show "Undo pass".
9. **Reason dialogs** for Pass and I bought this: chips + one 140-char note, Skip allowed. Sample chips in the design are placeholders ("I don't like this color on me", "Uncomfy material", "It fits how I wanted", "Goes with what I own"). Real chips come from the app's reason list.
10. **Undo toast** after Save/Unsave/Pass/Remove/Delete: 6s, Undo underlined. Needs an undo for each mutation (server-side delete of the reason or restore).
11. **Phone nav:** Rack, Saved, Closet, Style, Agents all live in the avatar menu (one-row header: MUSE, search, filter, menu). The filter icon opens the page's Filters disclosure (Closet) or jumps to the chips (Saved). Style has no filter icon.
12. **Fixtures:** Closet pieces added by hand need a no-photo fixture (preview-belt exists); Closet needs sizes and colors on the fixtures (not present today). Several fixture photos do not match their titles (merino crew = poncho, cropped poplin top = handbag, linen midi dress = clothes rail, exercise dress = gym group): swap image URLs.
13. **Copy that is design-written** (needs Mya + Chase approval where not already decided): Coming later panel ("Your closet helps your agents pick pieces that go with what you already own. Outfits, scheduling and more are on the way."), empty-state lines, toast and dialog lines. Lead-agent note is decided (see 14).
14. **Lead agent:** The first agent you connect is the lead by default. You can change it in Agents. Needs a `lead_agent_id` (or equivalent) on the account, set on first connect, and a "Make lead agent" control on each non-lead Agents card (with a short confirm: this agent will start writing the Style summary). The current lead card shows the "Lead agent" pill and no button. Style reads the lead agent for the summary attribution and the note "<Name> writes this summary because it was your first agent. Change your lead agent in Agents." If the lead has been changed, the note should say they are the lead (not "first agent") — confirm exact wording with Chase when reassignment ships.

## Decisions (Mya, 25 Nov 2026)
- Lead agent is the first agent you connect. You can change it in Agents. Style note: "Closet scout writes this summary because it was your first agent. Change your lead agent in Agents." with "Agents" linking to the Agents screen.
- "In your words" is removed from Style. Muse no longer supports a personal free-text preference field. Chase is aware. Drop the section, Save, Edit preferences, 280-character counter, CSS, tests and the matching REQUESTS entry for the field.
- Closet page title is "My Closet", not "Your closet". Nav stays the short label "Closet". Coming-later copy ("More from your closet.", "Your closet helps your agents…") is unchanged.
- Keep the Bought filter on Style (tabs are All, Saved, Passed, Bought).
- Keep the optional free-text box in the Pass and I bought this dialogs ("Or say it in your own words", Skip allowed). This is separate from the dropped Style "In your words" field.
- On phones, Rack and Saved live in the avatar menu with Closet, Style and Agents, as built (one-row header: MUSE, search, filter, menu).
- Closet totals (Pieces, Spent and Saved) count every piece in My Closet, including pieces you added yourself.


## Open questions for Mya
(none)
