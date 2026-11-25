# Tokens (summary)

Source of truth: `rack/muse-facelift.css` on `main`. Values below were copied from Bau's face-lift spec on 25 Nov 2026. If they differ from the CSS, the CSS wins. Update this file in the same PR that changes a token.

| Group | Tokens |
|---|---|
| Color | canvas `#FAF9F6`, surface `#FFFFFF`, well `#F2F0EB`, subtle `#F7F5F0`, ink and inverse `#161616`, muted `#5C5A55`, tertiary `#8A877F`, accent `#2448C8` (hover `#1C39A3`, soft `#EDF1FD`), danger `#B42318` (hover `#912018`, soft `#FDF0EE`), success `#1F7A4D`, border `#E3E1DB`, border-strong `#C9C6BE`, border-subtle `#EEECE7`, focus `#2448C8`, placeholder gradient `#F3EEE5` to `#E6DFD2` |
| Type | Display serif target is Georgia Bold, system stack `Georgia, "Times New Roman", serif`, not bundled. `main` today still uses Source Serif 4 700 until the design bot ships the typography PR. UI Inter 400/500/600/700, codes Geist Mono. Scale: display-xl 64/68, display-l 44/48, display-m 32/38, h2 24/30 (serif 600), h3 17/24, lead 18/28, body 15/22, small 13/18, label 14/20 (500), caps 11/16 (600, tracking .08em). Display tracking -0.025em. |
| Spacing (4 px base) | 4, 8, 12, 16, 20, 24, 32, 48, 64, 96 |
| Radius | 4, 8 (controls), 12 (cards, photos), 16 (dialogs, dark band), pill (nav, chips) |
| Shadow | xs, s, m (dropdowns), l (dialogs), all low-opacity ink |
| Motion | 120 to 200 ms, opacity and transform only, none under `prefers-reduced-motion` |
| Targets | 44 px minimum |

Usage rules: cobalt only for the primary action, focus, selected controls and small accents. Mono only for real codes such as the connector URL. Icons are not used as illustrations. Destructive actions use the danger colour and confirm first.

Older direction (superseded where it differs): `muse-ui-upgrade/MUSE_VISUAL_DIRECTION.md` (system sans, 0 to 2 px radius). Use it only for tone, not values.
