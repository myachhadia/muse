# Tokens (summary)

Source of truth: `rack/muse-facelift.css` on `main`. Values below were copied from Bau's face-lift spec on 25 Nov 2026. If they differ from the CSS, the CSS wins. Update this file in the same PR that changes a token.

| Group | Tokens |
|---|---|
| Color | canvas `#FAF9F6`, surface `#FFFFFF`, well `#F2F0EB`, subtle `#F7F5F0`, ink and inverse `#161616`, muted and readable tertiary text `#5C5A55`, tertiary on disabled controls `#8A877F`, accent `#2448C8` (hover `#1C39A3`, soft `#EDF1FD`), danger `#B42318` (hover `#912018`, soft `#FDF0EE`), success `#1F7A4D`, success-soft `#EEF6F1`, border `#E3E1DB`, border-strong `#C9C6BE`, border-subtle `#EEECE7`, focus `#2448C8`. No-photo placeholder is flat well `#F2F0EB`. Avatar orb, when there is no photo: sand `#D8C6AE`, sage `#B7C0AA`, clay `#C99A82`, mist `#AFB9D9`. |
| Type | Display is Georgia Bold, system stack `Georgia, "Times New Roman", serif`, weight 700, not bundled. Inter 400/500/600/700 for UI. Geist Mono for codes. Scale: display-xl 64/68, display-l 44/48, display-m 32/38, h2 24/30 (serif 700), h3 17/24, lead 18/28, body 15/22, small 13/18, label 14/20 (500), caps 11/16 (600, tracking .08em). Display tracking -0.025em. |
| Spacing (4 px base) | 4, 8, 12, 16, 20, 24, 32, 48, 64, 96 |
| Radius | 4, 8 (controls), 12 (cards, photos), 16 (dialogs, dark band), pill (nav, chips) |
| Shadow | xs, s, m (dropdowns), l (dialogs), all low-opacity ink. The shop header has no shadow and no blur. |
| Motion | 120ms, 160ms, 200ms. ease-standard `cubic-bezier(.2, 0, 0, 1)`, ease-out `cubic-bezier(.2, .8, .2, 1)`. Card photo zoom is 200ms. Duration is 0 under `prefers-reduced-motion: reduce`. |
| Targets | 44 px minimum |

Usage rules, approved by Mya on 25 Nov 2026: cobalt only for the primary action, the focus ring, and toggles in the on state. Selected chips and the current nav item use ink or a well-coloured pill. Sale price is ink, with the compare-at price struck through in muted grey. The percent-off pill is hidden. The Connected status pill uses success-soft. A quiet danger button is danger text and a danger border on white. The filled danger button stays on the confirm. Mono only for real codes such as the connector URL. Icons are not used as illustrations. Destructive actions use the danger colour and confirm first.

Older direction (superseded where it differs): `muse-ui-upgrade/MUSE_VISUAL_DIRECTION.md` (system sans, 0 to 2 px radius). Use it only for tone, not values.
