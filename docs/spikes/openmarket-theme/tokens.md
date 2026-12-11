# OpenMarket look: measured tokens and the Vost name each will set

Source: the style sheets of <https://openmarket.xyz/chart> read over plain HTTP on 2026-12-11 (see [README](README.md) for the method and its limits). The raw values are in [`raw/openmarket-tokens.json`](raw/openmarket-tokens.json), written by [`probes/fetch-tokens.ts`](probes/fetch-tokens.ts).

What a first desktop visitor sees: theme Percept, appearance `dark`. The page chrome (every region below except the chart canvas) wears the `dark` appearance, ground `#0f0f0f`; the chart canvas wears Percept's own ground `#121214` (the site's boot script maps Percept's ground to the `dark` ground for the page only). The values are the site's declared custom properties and rules, not `getComputedStyle` readings, so a row says "gap" where a value is not in a style sheet (it is set by script, or is a layout size the sheets do not hold).

"Vost mapping" names a `:root` token of [`client/src/styles.css`](../../../client/src/styles.css) (lines 5-25; the same keys live in [`client/src/lib/theme.ts`](../../../client/src/lib/theme.ts) as `bg`, `bg2`, `panel`, `panel2`, `panel3`, `border`, `border2`, `border3`, `text`, `muted`, `muted2`, `accent`, `accent2`, `green`, `red`, `amber`), or "new token: --name" when Vost has none.

## Page ground and text (all regions)

| Property | Measured (dark appearance) | Vost mapping |
|---|---|---|
| Colour: page ground (`--mode-ground`) | `#0f0f0f` | `--bg` |
| Colour: sunken well (`--mode-well`) | `#0a0a0a` | new token: --well |
| Colour: rails, bands, cards (`--mode-rail`, `--mode-band`, `--mode-card`) | `#171717` | `--panel` |
| Colour: floating surfaces, toasts (`--mode-floating`) | `#161618` | new token: --floating |
| Colour: dialog surface (`--mode-dialog`) | `#1f1f1f` | `--panel-2` |
| Colour: raised surface (`--mode-raised`) | `#2e2e2e` | `--panel-3` |
| Colour: hairline (`--mode-hairline`) | `#2e2e2e` | `--border-2` |
| Colour: line, strong line (`--mode-line`) | `#4a4a4a` | `--border-3` |
| Colour: text (`--mode-ink`) | `#dbdbdb` | `--text` |
| Colour: sub, soft, muted, quiet text | `#b8b8b8`, `#a6a6a6`, `#9a9a9a`, `#979797` | `--muted` (use `#9a9a9a`) |
| Colour: faint, disabled text | `#8a8a8a`, `#707070` | `--muted-2` |
| Colour: hover, active, pressed wash | `rgba(219,219,219,.07)`, `.1`, `.1` | new token: --hover, --active |
| Colour: live / up | `#23d18b` (`--mode-live`) | `--green` |
| Colour: danger fill, danger text | `#d9303e`, `#ff6b6b` | `--red` |
| Colour: warning text | `#e0af68` | `--amber` |
| Colour: accent | gap: `--brand-accent` is set by script per theme; the sheets only hold the fallbacks `#e0e0e0`, `#d97757`, `#8c8c8c`. The dark appearance's controls are monochrome (see Buttons) | `--accent` (decide in #498) |
| Font family (body) | `Roboto, -apple-system, Helvetica Neue, Helvetica, Arial, sans-serif` (Quasar base); app sheets use `Inter, sans-serif` | new token: --font-ui (Vost has only `--mono`) |
| Font size, line height (body) | 14px, 1.5 (Quasar base) | `:root` `font-size: 14px` (same) |
| Radius scale | `--radius-xs` 4px, `-sm` 6px, `-md` 8px, `-lg` 12px, `-xl` 16px | `--radius-sm` 6px and `--radius` 8px match; new token: --radius-xs, --radius-lg, --radius-xl |
| Scrollbar size | 6px | new token: --scrollbar-size |

## Top bar

| Property | Measured | Vost mapping |
|---|---|---|
| Colour: background | gap: the Navbar sheet reads `--app-chrome-bg`, resolved by script; dark appearance chrome is the ground `#0f0f0f` | `--bg` |
| Height | gap on desktop (sheets set only the phone height, 54px with 38px nav buttons) | new token: --topbar-h |
| Symbol-bar text: coin, coin bright | `#dbdbdb`, `#ffffff` (`--csb-coin`, `--csb-coin-bright`) | `--text` |
| Symbol-bar text: quote, exchange, name | `#8c8c8c` (`--csb-quote`, `--csb-exchange`, `--csb-name`) | `--muted` |
| Symbol-bar separator (`--csb-pipe`) | `#2e2e2e` | `--border-2` |
| Interval text, active interval | `#9a9a9a`, `#dbdbdb` | `--muted`, `--text` |
| Hover wash: bar, interval | `rgba(255,255,255,.05)`, `rgba(255,255,255,.08)` | new token: --hover |
| Font family, size, weight | gap: set per component by script; the legend font is `Barlow Semi Condensed` (see Chart) | new token: --font-ui |
| z-index | `--z-navbar` 1000 | none (Vost has no z-scale) |

## Left toolbar

| Property | Measured | Vost mapping |
|---|---|---|
| Colour: rail background (`--mode-rail`) | `#171717` | `--panel` |
| Colour: tool icon, tool background | `#dbdbdb`, `rgba(219,219,219,.1)` (`--mode-tool-icon`, `--mode-tool-bg`) | `--text`, new token: --active |
| Colour: tool border, ring | `transparent`, `none` | none |
| Colour: selected item (`--sidebar-item-selected-color`) | `var(--mode-accent)` (accent, see above) | `--accent` |
| Edge between toolbar and chart | `1px` line `--chart-cell-hairline` (falls back to `--mode-line` `#4a4a4a`) | `--border-3` |
| Width, icon size | gap: not in the sheets | new token: --toolbar-w |

## Chart: legend, scales, crosshair

| Property | Measured | Vost mapping |
|---|---|---|
| Colour: chart ground (Percept) | `#121214` (`--canvas-bg` / `--chart-bg` fallback) | new token: --chart-bg |
| Colour: gridline hairline | `#ffffff` at 7% over the chart ground (`--chart-cell-hairline`) | `chartTheme.grid` in `theme.ts` |
| Colour: crosshair line (`--tc-crosshair`) | `#797979` | `chartTheme.crosshair` in `theme.ts` |
| Colour: legend title | `#9a9a9a` (`--legend-title-color`) | `--muted` |
| Colour: legend value | `#dbdbdb` (`--legend-value-color`) | `--text` |
| Colour: legend values backing | `#0f0f0fb3` (ground at 70%) | new token: --legend-bg |
| Colour: legend collapse, hover | `#8c8c8c`, `#b8b8b8`; hover border `#ffffff26` | `--muted`, `--border-3` |
| Colour: legend summary hover | `rgba(255,255,255,.05)` | new token: --hover |
| Colour: error chip, text, text hover, error text | `rgba(255,255,255,.05)`, `#8c8c8c`, `#dbdbdb`, `#c98f94` | `--muted`, `--text`, `--red` (soft) |
| Colour: retry chip, ink | `#f2f2f2`, `#0f0f0f` | new token: --primary-bg, --primary-ink |
| Colour: live legend backing | `rgba(0,0,0,.4)` | new token: --legend-bg |
| Font family: legend | `Barlow Semi Condensed, sans-serif` (forced), with `ui-monospace` as the chart's own fallback | new token: --font-legend |
| Font size: legend | `--cell-legend-font-size`, set by script; 9px on phones | gap: new token: --legend-font-size |
| Pane action bar height | 20px, 22px or 26px by density | new token: --pane-bar-h |
| Scale labels, candle colours, price-axis width | gap: drawn on the canvas by script, not in the sheets | `chartTheme`, `upColor`, `downColor` in `theme.ts` |

## Right panel

| Property | Measured | Vost mapping |
|---|---|---|
| Colour: background (`--mode-card`, `--mode-settings-rail`) | `#171717`, `#1f1f1f` | `--panel`, `--panel-2` |
| Colour: edge | `1px` `--mode-hairline` `#2e2e2e` | `--border-2` |
| Colour: row hover, row selected | `rgba(219,219,219,.07)`, `.1` | new token: --hover, --active |
| Colour: skeleton, shine | `#2e2e2e`, `#3d3d3d` | `--panel-3`, `--border-3` |
| Colour: badge background, text | `rgba(184,184,184,.2)`, `#b8b8b8` | new token: --badge-bg |
| Colour: keycap bg, border, ink | `#2e2e2e`, `#4a4a4a`, `#9a9a9a` | `--panel-3`, `--border-3`, `--muted` |
| Width, padding, row height | gap: layout sizes are not in the sheets | new token: --rail-w |

## Bottom area

| Property | Measured | Vost mapping |
|---|---|---|
| Colour: background | the chart ground `#121214` for the chart's bottom area; page ground `#0f0f0f` for the footer | new token: --chart-bg, `--bg` |
| Footer height | 36px desktop, 50px phone (`--desktop-footer-height`, `--mobile-footer-height`) | new token: --footer-h |
| Colour: edge | `1px` `--chart-cell-hairline` | `--border-3` |
| Colour: tab text, active tab, tab rule | `--mode-ink-quiet` `#979797`, `#ffffff`, `#f2f2f2` | `--muted`, `--text`, new token: --primary-bg |
| Colour: segmented track, segment on | `#222224`, `#3d3d3f` | `--panel-3`, new token: --segment-on |
| Colour: progress rail, fill | `#2e2e2e`, `#f2f2f2` | `--panel-3`, new token: --primary-bg |

## Open menu

| Property | Measured | Vost mapping |
|---|---|---|
| Colour: background (`--menu-bg`) | `#181818` | `--panel` |
| Colour: border, separator | `rgba(255,255,255,.08)`, `rgba(255,255,255,.1)` | `--border-2` |
| Colour: item hover (`--menu-selector-bg`) | `--mode-hover` `rgba(219,219,219,.07)` | new token: --hover |
| Colour: floating border | `#333333` (`--mode-floating-border`) | `--border-2` |
| Shadow | `0 4px 12px rgb(0 0 0 / 40%)` (`--mode-floating-shadow`) | new token: --shadow-floating |
| Colour: tooltip background, border, text, title | `#3d3d3d`, `#3d3d3d`, `#f2f2f2`, `#ffffff` | new token: --tooltip-bg |
| Radius | gap: Quasar menu default; `--radius-md` 8px is the scale step | `--radius` |
| z-index | `--z-popover` 2000, `--z-context-menu` 10000 | none |

## Open dialog

| Property | Measured | Vost mapping |
|---|---|---|
| Colour: dialog surface | `#1f1f1f` (`--mode-dialog`) | `--panel-2` |
| Colour: scrim | `rgba(0,0,0,.5)` (`--mode-scrim`) | new token: --scrim |
| Shadow | `0 8px 24px rgb(0 0 0 / 48%)` | new token: --shadow-dialog |
| Inset (padding) | 24px (`--dialog-inset`) | none (Vost modals set their own) |
| Colour: tab, tab hover, tab active, tab rule | `--mode-ink-quiet` `#979797`, `#b8b8b8`, `#ffffff`, `#f2f2f2` | `--muted`, `--text` |
| Colour: selected item | accent at 12.2% (`--dialog-selected-item-bg`) | `--accent` (soft) |
| Colour: symbol-selection border | `#282828` | `--border` |
| Colour: description text | `#a9a9a9` | `--muted` |
| Radius | gap: `--radius-lg` 12px is the scale step above `--radius-md` | new token: --radius-lg |
| z-index | `--z-dialog` 5000, `--z-modal` 5000 | none |

## Inputs and buttons

| Property | Measured | Vost mapping |
|---|---|---|
| Colour: input background (`--mode-input-bg`) | `rgba(255,255,255,.03)` | `--bg-2` |
| Colour: input border, hover, focus | `#4a4a4a`, `#707070`, `#8c8c8c` | `--border-3`, new token: --border-hover, `--muted` |
| Colour: primary button, hover, pressed, ink | `#f2f2f2`, `#dbdbdb`, `#c4c4c4`, `#0f0f0f` | new token: --primary-bg, --primary-ink |
| Colour: secondary button, border, ink | `#2e2e2e`, `#2e2e2e`, `#dbdbdb`; hover border `#3d3d3d`, hover ink `#ffffff` | `--panel-3`, `--border-2`, `--text` |
| Colour: danger button, hover, ink | `#d9303e`, `#cc2f3c`, `#ffffff` | `--red` |
| Colour: check on, check ink, check off border | `#f2f2f2`, `#2e2e2e`, `#8c8c8c` | new token: --primary-bg |
| Colour: slider rail, fill, thumb | `#737373`, `#f2f2f2`, `#f2f2f2` | new token: --primary-bg |
| Colour: focus ring (`--mode-focus`) | `#8c8c8c` | `--muted` |
| Font: button | 14px, weight 500, line height 1.715em, uppercase (Quasar base `.q-btn`); app buttons override | new token: --font-ui |
| Radius: button | 3px (Quasar rectangle); app dialogs use `--radius-md` 8px | `--radius-sm` 6px / `--radius` 8px |
| Control height | 34px (settings rows, selects) | new token: --control-h |

## Fonts used

The site self-hosts these (served from `/chart/fonts/fonts.css`); Vost commits none of the font files, and would load a family from Google Fonts or the npm `@fontsource` package when #498 sets it. All are free fonts from Google Fonts.

| Family | Weights | Licence |
|---|---|---|
| Inter | 400, 500, 600, 700, 900 (plus italic) | SIL Open Font License 1.1 |
| Roboto | 400, 500, 600, 700 | Apache 2.0 |
| Roboto Mono | 400, 500, 600, 700 | Apache 2.0 |
| JetBrains Mono | 400, 500 | SIL Open Font License 1.1 |
| Barlow Condensed | 600, 700, 800, 900 | SIL Open Font License 1.1 |
| Barlow Semi Condensed | 500, 600, 700 | SIL Open Font License 1.1 |
| Saira | 400, 500, 600, 700 | SIL Open Font License 1.1 |
| Space Grotesk | 500, 600, 700 | SIL Open Font License 1.1 |

## Other appearances (for the Theme setting)

`gray` (ground `#1a1c21`, text `#d8dee9`, legend title `#959aa5`) and `cream` (ground `#fdf6e3`, text `#073642`, legend title `#526870`) carry the same token names in [`raw/openmarket-tokens.json`](raw/openmarket-tokens.json) under `appearances`; each Vost mapping above holds for them with the other values.
