# The Flat look on one scale (issue #797)

The Flat look was measured screen by screen in Dark and Light, at 1440x900 and on a 390x844 phone, with
`npm run -s e2e:capture -- flat-screens`. Every fix is a rule of `client/src/themes/flat.css`; the OpenMarket look
is unchanged. The raw measurements are [before/](before/) (191 mismatches on desktop, 155 on the phone) and
[after/](after/) (none outside the allow-list), one `flat-screens-checks-*.txt` per size. The
Settings Backup page arrived later and is in the after checks only; its row below holds what it measured before.

## The scale

| Part | Size | Corner |
|---|---|---|
| Icon button on the nav row or in a panel, dock or dialog head | 28px (`--flat-head-h`) | `--radius-sm` 6px |
| Toolbar button, menu row, list row | 32px (`--flat-row-h`) | `--radius-sm` 6px |
| Form field and text button | 34px (`--control-h`) | `--radius-sm` 6px |
| Card, menu, popover | | `--radius` 8px |
| Dialog | | `--radius-lg` 12px |

Icons are 16px (drawing tools 24px). A menu has 6px around its rows and a row 8px at its sides; a popover with a form
or readings has 12px. Hover paints `--hover` and the chosen item `--active`. Heads of groups and columns are 11px/600,
titles of dialogs and popovers 15px/600.

The 28px and 32px sizes are OpenMarket's measured nav row and toolbar
([tokens.md](../openmarket-theme/tokens.md)), which have no token there, so Flat names them once.

## Fixed

| Screen | What disagreed (measured) | Fix |
|---|---|---|
| Top bar, drawing rail | 8px corners on buttons and tools, 6px on fields, rows and menus | 6px |
| Nav row | New tab 26px with a 14px icon, avatar 26px, Inbox icon 15px, beside 28px buttons with 16px icons | 28px, 16px |
| Toolbar | Chart type and layout picker 28px beside 32px buttons; icons 18px and 14px (Range) beside 16px | 32px, 16px |
| Toolbar | Chosen interval a solid grey, open panel the chosen wash; Panels hover a different white | `--active`, `--hover` |
| Toolbar | Range with a range on had an accent outline, unlike every other chosen button | `--active` |
| Menus | Padding 8px (profile, Panels), 4px (Look, chart type), 6px (layouts) | 6px |
| Menus | Rows 30px (chart type), 31px and 34px (layouts), padded `0 6px`, `3px 8px` or `8px 10px` | 32px, `0 8px` |
| Menus | Icons 14px and 18px beside 16px | 16px |
| Menus, pickers | Chosen layout and chart type in the hover wash; chosen grid tile inverted white | `--active` |
| Popovers | Padding 10px (connections), 0/12px (layout picker), 12px (Range) | 12px |
| Range panel | Date fields square and grey, unlike the same fields in Backtest; buttons 28px beside 34px fields | As other fields; 34px |
| More (phone) | Padding 12px, its own hover grey, 14px icon | As the other menus |
| Heads | 10px, 10.5px, 11px and 12px, at 400, 600 and 700 | 11px/600 |
| Titles | 14px (connections), 15px/700 (dialogs), 18px (Settings) | 15px/600 |
| Side panel | Buttons and selects 26px to 31px beside 34px fields | 34px |
| Side panel | Head buttons 23px, 24px and 26px; section and object icons 14px | 28px, 16px |
| Side panel | Indicator cards 6px, the symbol card 8px; drawer close 4px | 8px cards, 6px close |
| Alerts | Search 29px beside 28px tools; tabs 29px in a 33px strip | 28px; 30px in 34px |
| Dock | Account button hovered to a solid grey; Run button 29px beside 34px fields | `--hover`; 34px |
| Settings | Chosen page inverted white; page icons 14px; cards 10px | `--active`; 16px; 8px |
| Settings, Backup | Download 29px at 14px type beside 28px buttons at 12.5px; fields are 34px; restore notice 10px | 34px, 12.5px; 8px |
| CSV import, Inbox | Close 26px, footer buttons 29px, drop area 10px | 28px; 34px; 8px |

## Stays, and why

These are the allow-list of `e2e/capture/scenarios/flat-screens.ts`, plus what is not on the scale at all.

- The layout tab keeps its 8px top corners: it is a folder tab that joins the toolbar with the same curve.
- The Trade button's left half is round on its left only (a split button), and the account avatar is a circle.
- The drawing rail's arrow (16x24, glyph 6x10) sits beside its 36px tool.
- The layout diagrams are 24x18 glyphs, and the picker's tiles 30x24, five to a row.
- The dock's account button has a 12px drop-down chevron.
- Table rows span the table, so they are square.
- The drawer's close button stays 44px high (a touch target).
- On a phone the nav buttons are 38px and the sheet's section buttons 34x36 (touch targets).
- The dock's chosen tab is marked by a rule under it, as a tab strip.
- Pills, switches and badges stay fully round; key caps and the cells of the custom layout grid stay 4px to 6px.

Not measured: the drawing flyouts, the favourites bar, the chart's right-click and legend menus, the watchlist's
menus and the other side panel sections (Options, Orderbook, Assistant). They take the shared button, field, menu
and dialog rules where they use the same parts.

## Before and after (Dark)

| Screen | Before | After |
|---|---|---|
| Watchlist | ![before](before/flat-screens-dark-watchlist-desktop.png) | ![after](after/flat-screens-dark-watchlist-desktop.png) |
| Range panel | ![before](before/flat-screens-dark-range-desktop.png) | ![after](after/flat-screens-dark-range-desktop.png) |
| Settings | ![before](before/flat-screens-dark-settings-desktop.png) | ![after](after/flat-screens-dark-settings-desktop.png) |
| Indicators | ![before](before/flat-screens-dark-indicators-desktop.png) | ![after](after/flat-screens-dark-indicators-desktop.png) |
| Layout menu | ![before](before/flat-screens-dark-layout-menu-desktop.png) | ![after](after/flat-screens-dark-layout-menu-desktop.png) |
| Backtest form | ![before](before/flat-screens-dark-backtest-desktop.png) | ![after](after/flat-screens-dark-backtest-desktop.png) |
| More on a phone | ![before](before/flat-screens-dark-more-narrow.png) | ![after](after/flat-screens-dark-more-narrow.png) |
