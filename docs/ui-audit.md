# UI audit

Checked in the built-in browser against the running app (Vite dev on 3001, API on 5001), at 375px and 1440px, with the demo accounts. Screens actually looked at: old landing page, farmer (dashboard, procurement, marketplace, orders), procurement manager (desk), admin (overview), public listing page (`/?listing=<id>`), login screen. Not looked at: logistics, FPO, buyer, household, biogas screens and the public receipt page (`/?receipt=<token>`, no token available). Findings on those come from reading code only and are marked "code".

## What works

- Procurement manager desk: clear stat tiles, plain labels, a good example of the visual language the rest should follow.
- Today card on the farmer dashboard: plain sentence, "Listen" button, no jargon.
- Public listing page: one clear action, price large, honest note about payment and privacy.
- Role-based top navigation: each role sees only its own tabs. Language switch works on every screen.
- No horizontal scrolling at 375px on any logged-in screen checked.

## Problems, most important first

| # | Screen | Problem | Fix |
|---|--------|---------|-----|
| 1 | Old landing page, 375px | No mobile CSS at all: header buttons cut off, headline overflowed, text printed over the photo, 5-column footer, page 9,700px tall. English only. | Fixed: landing rebuilt (see below). |
| 2 | Landing images | `public/front_ui_image.png` is 8.7 MB; each role image is 0.6 to 1 MB PNG (11 of them). A farmer on 3G would wait minutes. | Convert to WebP at the size shown (about 800px wide), target under 100 KB each. Needs `public/` (not touched). The new landing already uses the 540 KB `premium_landscape.webp` and lazy-loads role images. |
| 3 | Logged-in header, mobile | Header is 197px of an 812px screen and sticky, so about a quarter of the screen is chrome. The logout button sits at x=346 to 390 on a 375px screen, so it is cut off. The language box shows "Englis". Tab pills scroll sideways with no hint that "Orders" and "More" exist. | `MainApp.css`: one row (logo, language, avatar), tabs as a bottom bar or a wrapping row, header not sticky below 640px, language select `min-width: 96px`, logout inside the profile menu. |
| 4 | Whole app | `GlobalStyles.css` forces every `<button>` to `border-radius: 9999px !important`. Card-shaped buttons become pills. | Scope it to `.btn` classes, drop the `!important`. (The landing works around it with a more specific rule.) |
| 5 | Whole app | The old landing CSS defined `:root { --radius-card: 20px; --font-serif }`, which overrode the 28px in `GlobalStyles.css` for logged-in screens depending on load order. Kept as is so logged-in screens do not change. | Decide on one radius, put it in `GlobalStyles.css` only, then delete the copy in `Landing3D.css`. |
| 6 | Dashboard, procurement, marketplace | Text under 12px (11px to 11.8px) in stat labels ("Paid to you", "Active listings", "In queue now"). 10 to 11 touch targets per screen under 40px high: nav pills are 38px, "Listen" is 30px, filter chips 34px. | Minimum 12px (14px for farmers) and 44px touch height. |
| 7 | Farmer screens, mobile | The floating "Scan Waste" button covers the last lines of content on every scroll position. | Add bottom padding equal to the button height, or move it into the bottom bar. |
| 8 | All screens | Two greens and two serif setups: landing and app use `#0f614b` / `#064e3b`, public listing page uses its own green, buttons come in 4 styles (`.btn-*`, `.ui-btn`, `.l3-btn`, fluent). | One token set in `GlobalStyles.css`; map `ui.css` buttons to it. |
| 9 | App-wide, code | No `prefers-reduced-motion` rule anywhere in the app CSS. Falling leaves and FarmlandTheme animate continuously on logged-in screens. A custom cursor (`TargetCursor`, `hideDefaultCursor`) hides the system cursor on desktop. | Add one reduced-motion block; stop the background animation then; keep the normal cursor over forms. |
| 10 | Landing copy (old) | Said "premier marketplace" and "earn carbon credits" although carbon points cannot be redeemed yet. | Fixed in the new copy. |
| 11 | MainApp, code | Hard-coded English: "Opening AgriLoop…", the admin and logistics "on the way" text. | Add `t()` keys. |

## What was changed

Only the landing page was redesigned. Logged-in screens are untouched. See the final report for files. The landing now has: responsive layout at 375px and 1440px, a language switch, real focus rings, 44px or larger touch targets, alt text, a "skip to roles" link, and a static layout when WebGL is missing or reduced motion is on.

## Not verified

Real-phone frame rate, Lighthouse scores, screen reader behaviour, the screens listed in the first paragraph.
