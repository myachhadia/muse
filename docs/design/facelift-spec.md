# Face-lift spec (Bau, merged 24-25 Nov 2026)

> Historical spec. The CSS itself is `rack/muse-facelift.css` on main (PR 60 self-hosted its fonts). This file still names Source Serif 4 as the display face. The agreed direction is now Georgia Bold (system stack, not bundled); the design bot will redo that change from scratch. PR 62, which tried it, will be closed without merging. Where this file and the CSS on main disagree, the CSS on main wins, except for the display face, which should become Georgia.

# Muse face-lift spec (visual only)

**What this is:** a CSS-only face-lift for `rack/app.css`. Nothing in `rack/app.js`, `index.html` markup, routes, data attributes, ARIA or copy changes. The Scan section stays behind its flag.
**The CSS to apply:** `rack/muse-facelift.css`. Append it to the end of `rack/app.css`, or load it right after `app.css`. Every rule below is in that file.
**Figma:** https://www.figma.com/design/zczVBcN8E8kMpJ2zuVZ7AT. It holds the tokens as variables (Primitives, Color, Dimension), the text and effect styles, the components, and the 1280 and 390 landing frames.

## Direction
- Warm off-white canvas, ink type, and cobalt only for the primary action and small accents.
- Headings are bold editorial serif display (Source Serif 4 700). UI text is Inter. Mono (Geist Mono) is used only for real codes, such as the connector URL.
- Softer geometry: 8px controls, 12px cards and photos, 16px dialogs and the dark band, and pill nav and chips.
- Light, layered shadows. 44px touch targets kept everywhere.

## Tokens
Old variable names are re-pointed at the new tokens, so every existing rule picks up the new values with no selector changes.
```css
:root {
  /* color: semantic tokens */
  --color-canvas: #FAF9F6;
  --color-surface: #FFFFFF;
  --color-well: #F2F0EB;
  --color-subtle: #F7F5F0;
  --color-inverse: #161616;
  --color-ink: #161616;
  --color-muted: #5C5A55;
  --color-tertiary: #8A877F;
  --color-on-inverse: #FFFFFF;
  --color-accent: #2448C8;
  --color-accent-hover: #1C39A3;
  --color-accent-soft: #EDF1FD;
  --color-danger: #B42318;
  --color-danger-hover: #912018;
  --color-danger-soft: #FDF0EE;
  --color-success: #1F7A4D;
  --color-border: #E3E1DB;
  --color-border-strong: #C9C6BE;
  --color-border-subtle: #EEECE7;
  --color-focus: #2448C8;
  --color-placeholder-from: #F3EEE5;
  --color-placeholder-to: #E6DFD2;

  /* type */
  --font-sans: "Inter", ui-sans-serif, system-ui, -apple-system, "Segoe UI", Arial, sans-serif;
  --font-display: "Source Serif 4", Georgia, "Times New Roman", serif;
  --font-mono: "Geist Mono", ui-monospace, Menlo, Consolas, monospace;
  --text-display-xl: 700 64px/68px var(--font-display);
  --text-display-l: 700 44px/48px var(--font-display);
  --text-display-m: 700 32px/38px var(--font-display);
  --text-h2: 600 24px/30px var(--font-display);
  --text-h3: 600 17px/24px var(--font-sans);
  --text-lead: 400 18px/28px var(--font-sans);
  --text-body: 400 15px/22px var(--font-sans);
  --text-small: 400 13px/18px var(--font-sans);
  --text-label: 500 14px/20px var(--font-sans);
  --text-caps: 600 11px/16px var(--font-sans);
  --tracking-display: -0.025em;
  --tracking-caps: .08em;

  /* spacing (4px base) */
  --space-1: 4px;  --space-2: 8px;  --space-3: 12px; --space-4: 16px;
  --space-5: 20px; --space-6: 24px; --space-8: 32px; --space-12: 48px;
  --space-16: 64px; --space-24: 96px;

  /* radius */
  --radius-xs: 4px; --radius-sm: 8px; --radius-md: 12px; --radius-lg: 16px; --radius-full: 999px;

  /* shadow */
  --shadow-xs: 0 1px 2px rgba(22, 22, 22, .05);
  --shadow-s: 0 1px 3px rgba(22, 22, 22, .06), 0 1px 2px rgba(22, 22, 22, .04);
  --shadow-m: 0 8px 24px -6px rgba(22, 22, 22, .12), 0 2px 6px rgba(22, 22, 22, .05);
  --shadow-l: 0 24px 56px -12px rgba(22, 22, 22, .22), 0 6px 16px rgba(22, 22, 22, .06);

  /* existing names, re-pointed so every current rule picks up the new values */
  --canvas: var(--color-canvas);
  --surface: var(--color-surface);
  --well: var(--color-well);
  --ink: var(--color-ink);
  --muted: var(--color-muted);
  --rule: var(--color-border);
  --accent: var(--color-accent);
  --sans: var(--font-sans);
  --serif: var(--font-display);
}
```
Fonts: the CSS loads them with `@import` (Google Fonts). The fallback stacks keep the layout usable if the import is blocked. To avoid the import, add the same families to the existing `<head>`. That is not a markup-semantics change.

## Component notes (existing selectors → change)
| Component | Selectors | Change |
|---|---|---|
| Buttons | `.btn-primary`, `.btn-secondary`, `.texty` | Radius 8, Label/M (Inter 500 14/20). Primary: cobalt with hover `--color-accent-hover`. Secondary: white with `--color-border-strong` and an ink border on hover. Texty: well background on hover. Min height stays 44. |
| Header | `.retail-sticky`, `.retail-bar`, `.wordmark`, `.search input`, `.store-nav button`, `.cat-nav` | Translucent white bar with blur. Wordmark Inter 700 with .18em tracking. Search is a pill on `--color-subtle` with a focus ring. The current nav item is a well pill instead of an underline. The last two `.cat-menu` dropdowns are right-anchored, which stops a 10px overflow caused by the wider sans. Dropdowns get radius 12 and Shadow/M. |
| Account button | `.account-nav`, `.account-initial` | Seeded gradient orb. The letter is hidden visually with `color: transparent`, and the element keeps its text node and `aria-label`. |
| Rack toolbar / chips | `.toolbar .count`, `.sort-face`, `.sort-box`, `.subcat`, `.chip` | Count is muted Label/M. Sort box radius 8. Chips are pills. A selected subcategory is solid ink. |
| Product card | `.card`, `.photo-btn`, `.frame`, `.save`, `.dismiss-photo`, `.retailer`, `.name`, `.price*`, `.added-tag` | Photo radius 12 with a subtle 2.5% zoom on hover (fine pointers only). Dismiss and Save sit together top-right as 44px hit areas with a 34px white disc (`::before`) and Shadow/S. Retailer is Label/Caps. Name Inter 500 15/22. Price Inter 600 15. `.price-off` is a cobalt-soft pill. Grid row gap 48. |
| No-photo placeholder | `.type-card`, `.type-mark`, `.type-name`, `.type-icon` | Warm gradient (`--color-placeholder-from` → `-to`), brand in caps, name in display serif. `.type-icon` is `display:none`, because icons are not used as illustrations. It is decorative, `aria-hidden`, and carries no behavior. |
| Piece detail | `#drawer`, `.drawer-info`, `.drawer-info h2`, `.drawer-actions > *`, `.drawer-close`, `.drawer-info summary h3` | Drawer gets a 16px left radius. Title is Display/M serif. "Open at retailer" spans both columns at 48px. Secondary actions are white with radius 8. Close is a round button with a shadow. Mobile is full-bleed with no radius. |
| Dialogs | `dialog`, `dialog::backdrop`, `#account`, `.account-lede`, `#account .form-row label`, `#account input`, `.code-box` | Radius 16 and Shadow/L. The backdrop is 42% ink with a 2px blur. Sign-in title is serif Display/M. Labels are sentence-case Label/M instead of caps. Inputs are radius 8 with a 3px cobalt-soft focus ring. |
| Destructive | `#account-signout`, `[data-action="remove-closet"]`, `.account-menu [data-action="sign-out"]` | Text and border use `--color-danger`, with a danger-soft background on hover. Color only, behavior unchanged. |
| Landing (PR #56) | `.home*` | `.home .home-section-title` restores centering and size, which `.home h2` was overriding in the merged CSS. Section titles and the band h2 are serif 700. Feature cards are radius 12 with Shadow/XS and a 24px pad. Kickers and labels are Label/Caps. The supported-apps summary is a cobalt link (no underline). Steps get a top rule. The band is radius 16. |
| About / connect your agent | `.about h1`, `.about-nav button`, `.about-section > summary h2`, `.about-connector`, `.about-prompt` | Title is Display/L serif. Nav pills use Label/M. The connector URL stays mono (it is a real code). The suggested prompt switches to sans 14/22 in a subtle well, because it is prose and not a code. |

## Don'ts (hard rule from Mya)
- Don't rename or remove selectors, ids, `data-action`s or ARIA. Don't change copy. Don't add or remove flows.
- Keep the Scan UI hidden. Nothing here touches its flag.
- **(Resolved: PR 58 added the "Are you sure?" confirm for Sign out and Remove from closet.) Open conflict for Mya:** her design rule says destructive actions open a confirmation. Today "Sign out" and "Remove from closet" act immediately, and adding a confirmation would be a behavior change, which this visual-only pass forbids. Only the danger color is applied here. Adding the confirmation needs a separate decision from her.

## Verify after applying
- Run the repo's own self-test (`?selftest=1`) and visual checks before merging. Some checks read computed styles (for example, sign-in error alignment).
- Check 1280 and 390: there should be no horizontal scroll (`scrollWidth === innerWidth`) on Rack, About and the landing page.

