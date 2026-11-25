# Face-lift spec (Bau, merged 24-25 Nov 2026)

> Current on main after PRs 83, 86, and 87 (25 Nov 2026). Display type is Georgia Bold: the system stack `Georgia, "Times New Roman", serif`, weight 700. Georgia is not bundled. Inter and Geist Mono are self-hosted in `rack/fonts/`. There is no Google Fonts `@import`. The dismiss X is top-left and the heart is top-right. Sign out and Remove from closet already ask "Are you sure?" and the confirm button uses the danger colour. Where an older sentence below still names Source Serif 4, a glass header, or both card controls on the right, this note wins.

# Muse face-lift spec (visual only)

**What this is:** a CSS-only face-lift for `rack/app.css`. Nothing in `rack/app.js`, `index.html` markup, routes, data attributes, ARIA or copy changes. The Scan section stays behind its flag.
**The CSS to apply:** `rack/muse-facelift.css`. Append it to the end of `rack/app.css`, or load it right after `app.css`. Every rule below is in that file.
**Figma:** https://www.figma.com/design/zczVBcN8E8kMpJ2zuVZ7AT. It holds the tokens as variables (Primitives, Color, Dimension), the text and effect styles, the components, and the 1280 and 390 landing frames.

## Direction
- Warm off-white canvas, ink type, and cobalt only for the primary action and small accents.
- Headings are Georgia Bold (`Georgia, "Times New Roman", serif`, weight 700). UI text is Inter. Mono (Geist Mono) is used only for real codes, such as the connector URL and the sign-in code.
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
  --font-display: Georgia, "Times New Roman", serif;
  --font-mono: "Geist Mono", ui-monospace, Menlo, Consolas, monospace;
  --text-display-xl: 700 64px/68px var(--font-display);
  --text-display-l: 700 44px/48px var(--font-display);
  --text-display-m: 700 32px/38px var(--font-display);
  --text-h2: 700 24px/30px var(--font-display);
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
Fonts: Inter and Geist Mono are self-hosted `@font-face` files in `rack/fonts/`. There is no `@import` and no Google Fonts request. Georgia is a system font and is not bundled. The hosted CSP is `font-src 'self'`.

## Component notes (existing selectors → change)
| Component | Selectors | Change |
|---|---|---|
| Buttons | `.btn-primary`, `.btn-secondary`, `.texty` | Radius 8, Label/M (Inter 500 14/20). Primary: cobalt with hover `--color-accent-hover`. Secondary: white with `--color-border-strong` and an ink border on hover. Texty: well background on hover. Min height stays 44. |
| Header | `.retail-sticky`, `.retail-bar`, `.wordmark`, `.search input`, `.store-nav button`, `.cat-nav` | Solid surface. `backdrop-filter` is off. Wordmark Inter 700 with .18em tracking. Search is a pill on `--color-subtle` with a focus ring. The current nav item is a well pill instead of an underline. The last two `.cat-menu` dropdowns are right-anchored, which stops a 10px overflow caused by the wider sans. Dropdowns get radius 12 and Shadow/M. |
| Account button | `.account-nav`, `.account-initial` | Flat seeded orb (sand, sage, clay, or mist) or a photo. No gradient and no initials. The letter is hidden visually with `color: transparent`, and the element keeps its text node and `aria-label`. The seed is R-005. |
| Rack toolbar / chips | `.toolbar .count`, `.sort-face`, `.sort-box`, `.subcat`, `.chip` | Count is muted Label/M. Sort box radius 8. Chips are pills. A selected subcategory is solid ink. |
| Product card | `.card`, `.photo-btn`, `.frame`, `.save`, `.dismiss-photo`, `.retailer`, `.name`, `.price*`, `.added-tag` | Photo radius 12 with a subtle 2.5% zoom on hover (fine pointers only). The zoom is off under reduced motion. The dismiss X is top-left and Save is top-right, each a 44px hit area with a 36px white disc. Retailer is Label/Caps. Name Inter 500 15/22. Price Inter 600 15. Compare-at is a muted strikethrough. `.price-off` is `display: none`. Grid row gap 48. |
| No-photo placeholder | `.type-card`, `.type-mark`, `.type-name`, `.type-icon` | Warm gradient (`--color-placeholder-from` → `-to`), brand in caps, name in display serif. `.type-icon` is `display:none`, because icons are not used as illustrations. It is decorative, `aria-hidden`, and carries no behavior. |
| Piece detail | `#drawer`, `.drawer-info`, `.drawer-info h2`, `.drawer-actions > *`, `.drawer-close`, `.drawer-info summary h3` | Drawer gets a 16px left radius. Title is Display/M serif. "Open at retailer" spans both columns at 48px. Secondary actions are white with radius 8. Close is a round button with a shadow. Mobile is full-bleed with no radius. |
| Dialogs | `dialog`, `dialog::backdrop`, `#account`, `.account-lede`, `#account .form-row label`, `#account input`, `.code-box` | Radius 16 and Shadow/L. The backdrop is 42% ink with no blur. Sign-in title is Georgia Bold. Labels are sentence-case Label/M instead of caps. Inputs are radius 8 with a 3px cobalt-soft focus ring. The 6-digit code is Geist Mono. |
| Destructive | `#account-signout`, `[data-action="remove-closet"]`, `.account-menu [data-action="sign-out"]` | Text and border use `--color-danger`, with a danger-soft background on hover. Color only, behavior unchanged. |
| Landing (PR #56) | `.home*` | `.home .home-section-title` restores centering and size, which `.home h2` was overriding in the merged CSS. Section titles and the band h2 are serif 700. Feature cards are radius 12 with Shadow/XS and a 24px pad. Kickers and labels are Label/Caps. The supported-apps summary is a cobalt link (no underline). Steps get a top rule. The band is radius 16. |
| About / connect your agent | `.about h1`, `.about-nav button`, `.about-section > summary h2`, `.about-connector`, `.about-prompt` | Title is Display/L serif. Nav pills use Label/M. The connector URL stays mono (it is a real code). The suggested prompt switches to sans 14/22 in a subtle well, because it is prose and not a code. |

## Don'ts (hard rule from Mya)
- Don't rename or remove selectors, ids, `data-action`s or ARIA. Don't change copy. Don't add or remove flows.
- Keep the Scan UI hidden. Nothing here touches its flag.
- Destructive actions use the danger colour and open a confirmation first. Sign out and Remove from closet already ask "Are you sure?" The earlier note that they acted immediately is stale.

## Verify after applying
- Run the repo's own self-test (`?selftest=1`) and visual checks before merging. Some checks read computed styles (for example, sign-in error alignment).
- Check 1280 and 390: there should be no horizontal scroll (`scrollWidth === innerWidth`) on Rack, About and the landing page.

