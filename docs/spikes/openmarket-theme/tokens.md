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
| Height | 40px on desktop (`.global-nav`, `Navbar-*.css`), 54px with 38px nav buttons on phones (`.is-mobile .navbar`, `index-*.css`); the chart toolbar under it is 44px (`.ticker-bar`, `chart-*.css`). All parts: [Frame layout](#frame-layout) | new token: --topbar-h |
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
| Width, icon size | 53px wide, tool icon 24px in a 36px button on a 38px row (`.tool-sidebar`, `.tool-item`, `chart-*.css`); see [Frame layout](#frame-layout) | new token: --toolbar-w |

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
| Width, padding, row height | Width: gap, the drawer's width is set by script (`--drawer-w`, resizable by its 2px edge handle). Header: 44px high, `0 8px 0 14px` padding (`.trade-rail-shell__head`, `TradeRailShell-*.css`). List row height: gap, the rows belong to each panel's own sheet. See [Frame layout](#frame-layout) | new token: --rail-w |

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

## Frame layout

The sizes of the page frame, from the sheets (`Navbar-*.css`, `chart-*.css`, `TradeRailShell-*.css`, `TBPanelWrapper-*.css`, `index-*.css`; all in [`raw/openmarket-tokens.json`](raw/openmarket-tokens.json) under `frame.sizes`, per region, sheet and selector). A row names its sheet by prefix and its selector. "gap" marks a value the sheets do not hold (set by script, or inherited from a component's own icon size). The page stacks, top to bottom: global nav (40px), chart toolbar (44px), a row of [left tool sidebar | chart area | right drawer], and the footer (36px) over the bottom of the chart column (the chart column and the drawers get 36px of bottom padding or margin, selector `.app-container:not(.app-container--mobile) ...`, `chart-*.css`).

### Frame

| Part | Value | Source (sheet, selector) |
|---|---|---|
| App container | column flex | `chart-*.css` `.app-container` |
| Footer reserve, desktop | `--desktop-footer-h` 36px, as bottom padding of `.chart-with-toolbar`, bottom margin of `.dock-drawer` and `.chat-column`, and bottom padding of `.chart-area-shell.desktop-bottom-dock-open` | `chart-*.css` `.app-container:not(.app-container--mobile) ...` |
| Footer height tokens | desktop 36px, phone 50px | `index-*.css` `:root` `--desktop-footer-height`, `--mobile-footer-height` |
| Chart column | column flex, `min-width: 0`, `min-height: 0` | `chart-*.css` `.chart-area-shell`, `.chart-with-toolbar`, `.chart-with-toolbar-content`, `.chart-main-row` |
| Right side panel container | 1px left border (none on phones), full height | `chart-*.css` `.side-panel-container`, `body.is-mobile .side-panel-container` |
| Full-chart mode | toolbar 53px wide, hot zones 6px (top and left) | `chart-*.css` `.app-container--full-chart ...` |
| Bottom dock (strategy tester, stats) | full width, column; resize handle 8px high holding a 48 x 3px pill, radius 2px | `chart-*.css` `.stats-bottom-dock`, `.stats-bottom-dock__handle`, `.stats-bottom-dock__pill` |

### Global nav (top bar)

| Part | Value | Source (sheet, selector) |
|---|---|---|
| Bar | 40px high, padding `0 16px`, gap 10px; phone 54px (nav buttons 38px high) | `Navbar-*.css` `.global-nav`; `index-*.css` `.is-mobile .navbar`, `.is-mobile .navbar .base-nav-button` |
| Separator | none on the bar itself; tabs and strip carry 1px dividers (below) | `Navbar-*.css` `.workspace-tab__sep`, `.workspace-tab-strip__pin-divider` |
| Logo | mark 20px high, width auto; gap 10px in the fixed logo box; `+` mark 10px bold | `Navbar-*.css` `.global-nav__logo-mark`, `.global-nav__logo-fixed`, `.global-nav__logo-plus` |
| Layouts button | 28px high, padding `0 6px 0 8px`, gap 4px, radius 8px, 6px left margin | `Navbar-*.css` `.top-bar-layouts`, `.top-bar-layouts__btn` |
| Layouts menu | 272px wide, max 360px high, radius 10px, 1px border | `Navbar-*.css` `.layouts-menu-frame` |
| Workspace tab | 32px high, padding `0 5px 0 9px`, gap 8px, radius `8px 8px 0 0` (8px when lifted), font 11.5px / 400, 1px border; icon 16px; close 18 x 18px radius 4px; rename input 22px high radius 5px | `Navbar-*.css` `.workspace-tab`, `.workspace-tab__icon`, `.workspace-tab__close`, `.workspace-tab__input` |
| Tab strip | pinned padding-left 8px; scroller padding `0 8px`; arrows 40px wide hit area, 22px round button; "new tab" button 26 x 26px radius 6px; dividers 1 x 16px; the tabs sit 10px left of the logo box | `Navbar-*.css` `.workspace-tab-strip__*`, `.global-nav__tabs` |
| Search | icon form 30 x 30px radius 6px, 4px right margin; the labelled form's key hint 11px / 500 | `Navbar-*.css` `.global-nav__search`, `.global-nav__search--icon` |
| Right group | gap 6px, pushed right (`margin-left: auto`) | `Navbar-*.css` `.global-nav__right` |
| Read-only chip | 24px high, padding `0 9px 0 7px`, gap 4px, radius 5px, 1px border, text 9.5px / 700 | `Navbar-*.css` `.read-only-btn`, `.read-only-btn__text` |
| Reach-out, screenshot buttons | 30 x 30px, radius 6px; unread dot 6px at top -3px, right -4px | `Navbar-*.css` `.reach-out-btn`, `.screenshot-btn`, `.reach-out-btn__badge` |
| Notification bell | 28 x 28px, radius 8px; popover 360px wide, padding 8px, radius 12px; head 40px high | `Navbar-*.css` `.notification-bell`, `.notification-popover`, `.notification-popover__head` |
| Trade button group | 24px high, radius `--radius-sm`; main part padding `0 10px 0 12px`, 12px / 500; arrow part padding `0 8px 0 7px` with a 1px left divider; menu 284 x 236px radius 10px; 8px right margin inside the wallet box | `Navbar-*.css` `.th-trade`, `.th-trade-btn`, `.th-trade-arrow`, `.th-trade__menu-frame`, `.global-nav__wallet .th-trade` |
| Wallet button | 28 x 28px radius 6px, avatar 20px, status dot 6px; separator 1 x 18px, margin `0 4px 0 2px` | `Navbar-*.css` `.tb-wallet`, `.tb-wallet__avatar`, `.tb-wallet-sep` |
| Profile | avatar 26 x 26px; menu 280px wide, max 540px high, top 48px, right 12px, radius 16px | `Navbar-*.css` `.profile-avatar`, `.profile-menu-frame` |
| Phone | bar 54px, nav buttons 38 x 38px, help and settings buttons 32 x 32px | `index-*.css` `.is-mobile .navbar`, `.is-mobile .square-btn-mobile`, `.is-mobile .help-button`, `.is-mobile .settings-button` |

### Chart toolbar

| Part | Value | Source (sheet, selector) |
|---|---|---|
| Bar | 44px high, full width; phone 48px | `chart-*.css` `.ticker-bar`, `.ticker-bar--mobile` |
| Content row | gap 12px, padding `0 16px 0 8px`; phone gap 3px, padding `0 12px 0 8px`; scrolls sideways, `min-width: 200px` | `chart-*.css` `.ticker-bar__content`, `.ticker-bar__content--mobile`, `.ticker-bar__scroll`; `ScrollableContainer-*.css` |
| Chart-controls cluster (chart type, layout picker) | gap 2px | `chart-*.css` `.ticker-bar__chart-controls` |
| Pinned right group | gap 4px, padding `0 8px` | `chart-*.css` `.ticker-bar__pinned-right` |
| Control height | 32px for the bar's buttons, radius 8px | `chart-*.css` `.tb-symbol`, `.tb-layers`, `.tb-options`, `.tb-panels__trigger`, `.go-live-btn`, `.ticker-bar__replay-toggle` |
| Symbol button | 180 x 32px, radius 8px; info padding `0 12px` (left 6px with a logo); mark 20px; exchange 9px / 700; name 12px / 600 | `chart-*.css` `.tb-symbol`, `.tb-symbol__info`, `.tb-symbol__mark`, `.tb-symbol__name` |
| Interval buttons | pinned buttons padding `4px 10px`, 12px / 500, sliding pill 28px high radius 6px at top and left 2px; chevron button padding `4px 5px`. Button height: gap (set by the pill) | `chart-*.css` `.interval-btn`, `.sliding-pill`, `.chevron-btn` |
| Interval dropdown | 268px wide (min 168px), radius 12px, 1px border; scroll padding `8px 8px 0`; big cells 46px high radius 10px, rows 40px; foot margin `8px 14px 0` | `chart-*.css` `.tb-interval-dropdown`, `.tb-interval-dropdown__scroll`, `.tb-dial__big`, `.tb-dial__row` |
| Chart type trigger | 28px high, padding `4px 6px`, radius 8px, 12px / 500; icon 22 x 14px (phone 32px high, padding `0 8px`, icon 18 x 13px). Dropdown 232px wide, radius 12px, rows padding `6px 10px` | `chart-*.css` `.tb-chart-type__trigger`, `.tb-chart-type__trigger-icon`, `.tb-chart-type__dropdown`, `.tb-chart-type__row` |
| Layout picker | trigger 28px high, padding `4px 6px`, radius 6px; dropdown 262px wide, radius 12px, scroll padding `10px 12px`; tiles 30 x 22px (radius 6px), matrix cells 22 x 22px (radius 4px) | `chart-*.css` `.tb-layout__trigger`, `.tb-layout__dropdown`, `.tb-layout__entry`, `.tb-layout__matrix-cell` |
| Market stats | gap 16px, padding `0 8px 0 4px`; price 16px / 700; label 9px / 600, value 11.5px / 500; popover 256px wide | `chart-*.css` `.tb-ms`, `.tb-ms__price`, `.tb-ms__label`, `.tb-ms__value`, `.tb-ms-popover` |
| Panels menu | trigger 32px high, padding `0 10px`, gap 6px, radius 8px, 11px / 500; menu 508px wide; rows 32px high, padding `0 6px`, radius 6px, 12.5px / 500; row glyph 24 x 24px radius 6px; key caps min 20 x 20px radius 4px | `chart-*.css` `.tb-panels__trigger`, `.tb-panels__menu`, `.tb-panels__row`, `.tb-panels__glyph`, `.tb-panels__key` |
| Indicators button | 32px high, radius 8px; compact 32 x 32px (phone 36 x 32px); badge min 14px high, radius 7px, 9px / 800; separator 1 x 13px | `chart-*.css` `.tb-indicators`, `.tb-indicators__badge`, `.tb-indicators__sep` |
| Options button | 32px high; main part padding `0 6px 0 10px`, gap 7px, radius `8px 0 0 8px`, 11px / 600; page arrow 32px wide, radius `0 8px 8px 0`; alone: padding `0 10px`, radius 8px; compact 32 x 32px | `chart-*.css` `.tb-options`, `.tb-options__panel`, `.tb-options__page` |
| Layers button | 32px high, padding `0 10px`, gap 6px, radius 8px, 11px / 600; compact 32 x 32px; dropdown 440 x 220px, radius 12px | `chart-*.css` `.tb-layers`, `.tb-layers-dropdown`, `.tb-layers-frame` |
| Go-live | 32px high, padding `4px 8px`, gap 5px, radius 8px, 12px / 500; icon-only 32px wide (phone 36 x 32px); dot 6px | `chart-*.css` `.go-live-btn`, `.go-live-btn__dot` |
| Replay toggle | 32 x 32px, radius 8px; lock mark at top 3px, right 3px | `chart-*.css` `.ticker-bar__replay-toggle`, `.ticker-bar__replay-lock` |
| Trade slot | button 32px high, padding `0 16px`, radius 8px, 12px / 600; slot padding-left 6px, margin-left 2px, 1px left border | `chart-*.css` `.ticker-bar__trade-btn`, `.ticker-bar__trade-slot` |
| Icon size | gap: toolbar icons take a size from script (a size scale plus a stroke weight), not a sheet value | none |
| Phone | bar 48px; the interval buttons become 47 x 36px (radius 8px, 13px / 500, gap 4px) in the simple bar; bar slot 48px (simple 54px, collapsed 0); chart-type and layers and go-live buttons 36 x 32px; drawing tools and controls move into a mobile trigger (32px high, padding `0 10px`, radius 8px) | `chart-*.css` `.ticker-bar-simple__btn`, `.ticker-bar-simple__intervals`, `.mobile-chart-page__bar-slot*`, `.mobile-trigger` |

### Left tool sidebar

Frame reference, with sizes, colours, rows and animation timings measured from the owner's toolbar recording: [`../openmarket-toolbar/README.md`](../openmarket-toolbar/README.md).

| Part | Value | Source (sheet, selector) |
|---|---|---|
| Sidebar | 53px wide, padding `4px 0 4px 3px`, 1px right border (`--floating-toolbar-divider`, fallback `rgba(255,255,255,.08)`); collapsed 16px wide with no padding | `chart-*.css` `.tool-sidebar`, `.tool-sidebar--hidden` |
| Tool row | 38px high plus `--rail-spread` and `--rail-row-extra` (script, 0 by default), full width | `chart-*.css` `.tool-item` |
| Tool button | 36 x 36px, radius 8px, icon 24 x 24px | `chart-*.css` `.tool-item__image`, `.tool-sidebar .tool-item__image svg` |
| Submenu arrow | 16 x 24px, radius 6px, glyph 6 x 10px | `chart-*.css` `.tool-item__submenu-arrow`, `.tool-item__submenu-arrow-icon` |
| Marks | sub-tool dot 4px (bottom 3px, right 3px), lock dot 6px (top 3px, right 3px) | `chart-*.css` `.tool-item__subtool-indicator`, `.tool-item__lock-indicator` |
| Flyout list | min 160px wide, radius 8px, 1px border, scroll padding 4px | `chart-*.css` `.tool-item__multiplelist`, `.tool-item__multiplelist-scroll` |
| Separator | between the tool groups and the switches (`separator-chart-horizontal`); size: gap (class only, no sheet rule) | none |
| Hide button | 36 x 28px, radius 8px, bottom of the sidebar (`margin: auto 3px 0 0`); show tab 16px wide with a 3 x 28px bar (hover 4 x 40px) | `chart-*.css` `.tool-sidebar__hide-btn`, `.tool-sidebar__show-tab`, `.tool-sidebar__show-tab-bar` |
| Favourites bar (floating) | window 35px high, radius 5px; item 34 x 34px with a 80% box, padding `5px 0`, radius 3px; icon 18 x 18px; 1px dividers | `chart-*.css` `.tool-widget-window`, `.tool-widget-item`, `.tool-widget-item__container`, `.tool-widget-icon`, `.tool-widget` |
| Phone | gap: the sheets hold no phone rule for the sidebar; the mobile chart toolbar renders a drawing-tools trigger instead (`mobile-drawing-trigger`, see Chart toolbar) | none |

### Right drawer and rail

The right side has no icon rail in the sheets or the templates read: panels open from the chart toolbar's Panels menu and panel toggles into one resizable drawer. A phone shows the same content as a bottom sheet.

| Part | Value | Source (sheet, selector) |
|---|---|---|
| Drawer | width 0 closed, `--drawer-w` open (script, user-resizable; no number in the sheets: gap), 1px left border, hides overflow | `TradeRailShell-*.css` `.dock-drawer`, `.dock-drawer.--open`, `.dock-drawer-inner` |
| Resize handle | 2px wide on the left edge (`inset: 0 auto 0 -1px`), 8px hit area; line 1px; dots 3px, gap 3px | `TradeRailShell-*.css` `.dock-drawer__resizer`, `.dock-drawer__resizer-line`, `.dock-drawer__resizer-dot` |
| Header | min 44px high, padding `0 8px 0 14px`, gap 8px, 1px bottom border; title 0.875rem / 600 | `TradeRailShell-*.css` `.trade-rail-shell__head`, `.trade-rail-shell__title` |
| Close button | min 44 x 44px, radius 4px, at the right end | `TradeRailShell-*.css` `.trade-rail-shell__close` |
| Body | fills the rest, column flex, no own padding (each panel sets its own) | `TradeRailShell-*.css` `.trade-rail-shell__body` |
| Side panel container | full height, 1px left border | `chart-*.css` `.side-panel-container`, `.side-panel` |
| Phone | bottom sheet: `TBPanelWrapper` renders a sheet on mobile (column, full width); padding and radius: gap | `TBPanelWrapper-*.css` `.tb-panel-sheet` |

### Footer

| Part | Value | Source (sheet, selector) |
|---|---|---|
| Bar | 36px high (phone 50px token), full width, padding `0 12px`, gap 2px, 1px top border | `chart-*.css` `.footer-container`, `.footer-scrollable-container`; `index-*.css` `:root` |
| Left group | gap 2px | `chart-*.css` `.footer-left-controls` |
| Right group | gap 6px | `chart-*.css` `.footer-right-controls` |
| Separator | 1 x 14px, margin `0 2px` (community and undo/redo groups: margin `0 6px 0 8px`) | `chart-*.css` `.toolbar-sep`, `.footer-community__sep`, `.footer-undo-redo__sep` |
| Icon buttons | undo, redo, go to date 28 x 28px radius 6px; community buttons 26 x 26px radius 6px | `chart-*.css` `.footer-undo-redo__btn`, `.footer-go-to-date__btn`, `.footer-community__btn` |
| Plan chip | 26px high, radius `--radius-sm` | `chart-*.css` `.footer-plan-chip`, `.footer-plan-chip__btn` |
| Agents chip | 20px high, padding `0 9px 0 8px`, gap 5px, 6px left margin, 11px / 600 | `chart-*.css` `.footer-agents` |
| Time zone, connection, session strip | select 26px high; connection button 26px high, padding `0 8px`, radius 6px, 11px; session strip button 22px high, padding `0 6px`, radius 6px, 11px / 500 | `chart-*.css` `.timezone-select`, `.connection-btn`, `.session-strip-btn`, `.session-strip-label` |
| Chat unread badge | min 14px, 14px high, padding `0 4px`, 9px / 700 | `chart-*.css` `.footer-chat-unread` |
| Connection chip (floating) | 30px high, gap 7px, padding `0 14px 0 11px`, radius `--radius-md`, 12.5px / 600, 44px above the bottom (phone `calc(64px + env(safe-area-inset-bottom))`) | `chart-*.css` `.conn-chip`, `.conn-chip--mobile` |
| Phone | footer token 50px; every other phone footer size: gap (no phone rule for the footer's parts in the sheets read) | `index-*.css` `:root` |

## Placement map

Where each Vost frame control goes in the OpenMarket layout. One row per control of the nine frame components, by accessible name (aria-label, else title, else visible text; `<x>` stands for a name built at run time). "Region and order" counts left to right (or top to bottom) inside the region named in [Frame layout](#frame-layout). Evidence is the template id, class or selector read from the component chunks (`Navbar-*.js`, `chart-*.js`, `TradeRailShell-*.js`, `WidgetToolbar-*.js`; the order lists are in `frame.order` of the raw file) and the style sheets. "Nearest group" marks a control OpenMarket lacks: the group it joins. Order is read from the compiled render functions: it is inferred, and no screenshot confirms it (see the [README](README.md)).

Vost component files: `TopBar.tsx`, `TopBarData.tsx`, `TopBarMore.tsx`, `DrawingRail.tsx`, `DrawingFlyout.tsx`, `FavoritesBar.tsx`, `SideRail.tsx`, `Sidebar.tsx`, `BottomDock.tsx` (all under `client/src/components/`). Components these files render from their own files (symbol search, layout picker and menu, connection status, chart range control, watchlist, symbol card, object tree, the dialogs, the three dock tabs, the splitter, the magnet menu) are listed as one "hosted" row each; their own controls belong to the part that builds them.

### TopBar.tsx

| Vost control (accessible name) | OpenMarket region and order | Evidence |
|---|---|---|
| Brand (title "Vost vX - self-hosted charts & backtesting") | Global nav, 1st, left end | `global-nav-logo-link`, `global-nav__logo-mark` |
| Layout picker (hosted `LayoutPicker`) | Chart toolbar, chart-controls cluster after the chart type, 4th | `tb-layout-trigger-btn` (`TBLayoutPicker`) |
| Layout menu (hosted `LayoutMenu`) | Global nav, 2nd, beside the logo | `global-nav-layouts-btn`, `top-bar-layouts__btn` |
| Provider (select, aria-label "Provider") | Nearest group: chart toolbar, symbol button (the exchange is picked in the symbol dialog, shown as `tb-symbol__exchange`) | `tb-symbol-info-btn`, `tb-symbol__exchange-row` |
| Symbol search (hosted `SymbolSearch`) | Chart toolbar, 1st (symbol button); the nav also has a search button after the tab strip | `tb-symbol-info-btn`; `global-nav-search-btn` |
| Timeframe (select, title "Timeframe"; option "Add interval...") | Chart toolbar, 2nd (interval buttons and a dropdown; "Add interval..." is the custom entry) | `tb-interval-selector`, `tb-interval-pinned-*-btn`, `tb-interval-chevron-btn`, `tb-interval-custom-btn` |
| Chart data (button, see TopBarData.tsx) | Nearest group: chart toolbar, pinned right group, after the layers button | `ticker-bar__pinned-right`, `tb-layers-btn` |
| Live (button, aria-label from the live status) | Chart toolbar, bar items in the pinned right group | `go-live-btn` (`GoLiveButton`) |
| Replay (button, text "Replay") | Chart toolbar, bar items in the pinned right group, after go-live | `tb-replay-toggle-btn` |
| Undo (button, aria-label "Undo") | Footer, left group, before redo | `footer-undo-btn` (`FooterUndoRedo`) |
| Redo (button, aria-label "Redo") | Footer, left group, after undo | `footer-redo-btn` |
| Connection status (hosted `ConnectionStatus`) | Footer, right group (connection button) and the floating connection chip | `footer-connection-btn`, `conn-chip` |
| Inbox (button, aria-label "Inbox") | Global nav, right group, notification bell | `notification-bell`, `notification-popover` |
| Pine Editor (toggle, aria-label "Pine Editor") | Nearest group: chart toolbar, panel toggles in the pinned right group (the editor toggle) | `tb-editor-toggle-btn` (`TBEditorToggle`) |
| Alerts (button, aria-label "Alerts") | Nearest group: chart toolbar, panel toggles / Panels menu; the alerts panel opens in the right drawer | `tb-panels-trigger-btn`, `alertSidebar` chunk (`openAlertSidebar`) |
| Import CSV (button, text "Import CSV") | Nearest group: global nav, right group, profile menu (OpenMarket has no file import) | `global-nav-profile-dropdown-` |
| GitHub (link, text "GitHub", title "Star Vost on GitHub") | Footer, left group, community buttons | `footer-community__btn`, `footer-discord-btn` |
| More (button, aria-label "More") | Nearest group: chart toolbar, the Panels menu that folds toggles that do not fit; on phones the chart-controls popover | `tb-panels-menu`, `ticker-bar__scroll`, `MobileChartControlsPopover` chunk |
| Help (link, aria-label "Help") | Footer, right group, last (support button) | `footer-support-btn`, `help-button` |
| Settings (button, aria-label "Settings", title "Vost settings") | Global nav, right group, profile menu; chart settings sit in the footer's advanced settings | `global-nav-profile-dropdown-`; `FooterAdvancedSettings` |
| More menu: Layout row | Same as Layout menu above | `global-nav-layouts-btn` |
| More menu: Provider row (select "Provider") | Same as Provider above | `tb-symbol__exchange-row` |
| More menu: Range row (hosted `ChartRangeControl`) | Nearest group: footer, right group, go-to-date and session controls | `footer-go-to-date-btn`, `FooterChartSessionControls` |
| More menu: Live, Replay, Undo, Redo, Import CSV, GitHub rows | Same as the primary controls above | as above |
| More menu: Help link (aria-label "Help", text "Help") | Same as Help above | `footer-support-btn` |
| More menu: version row (text "Vost", "v...", not a control) | Global nav, logo | `global-nav__logo-mark` |

### TopBarData.tsx

| Vost control | OpenMarket region and order | Evidence |
|---|---|---|
| Chart data (button, aria-label "Chart data", pop-up dialog "Chart data") | Nearest group: chart toolbar, pinned right group, after layers | `ticker-bar__pinned-right`, `tb-layers-frame` (a dropdown frame, 440 x 220px) |
| Number of bars (select, aria-label "Number of bars") | Inside the Chart data pop-up | as above |
| Build higher timeframes from lower ones (toggle, aria-label; text "Build") | Inside the Chart data pop-up | as above |
| Load (button, aria-label "Load", title "Reload data") | Inside the Chart data pop-up | as above |

### TopBarMore.tsx

| Vost control | OpenMarket region and order | Evidence |
|---|---|---|
| More (button, aria-label "More"; pop-up dialog "More") | Chart toolbar, the Panels menu and horizontal scroll hold what does not fit; phones: chart-controls popover | `tb-panels-menu`, `ticker-bar__scroll`, `ticker-bar--mobile` |
| Each popover this component hosts (Chart data, More) | Pop-up under its button, left or right aligned | `tb-panels-dropdown__scroll`, `tb-panel-dropdown` |

### DrawingRail.tsx

| Vost control | OpenMarket region and order | Evidence |
|---|---|---|
| Drawing tools (toolbar, vertical) | Left tool sidebar | `left-toolbar` (`tool-sidebar`, 53px) |
| Family button, named by its current tool (Cross, Dot, Arrow, Eraser, and each family's last tool) | Left tool sidebar, after Tool Search, one per family, top to bottom | `toolbar-item-*` (`ToolsSidebarItem`), `tool-item` |
| Open Cursors tools, Open Lines tools, Open Fibonacci and Gann tools, Open Patterns tools, Open Forecasting and measurers tools, Open Shapes tools, Open Annotations tools, Open Icons tools (chevron buttons) | Left tool sidebar, the submenu arrow beside each tool button | `tool-item__submenu-arrow`, `toolbar-dropdown-menu` |
| Magnet (button, aria-label "Magnet", toggle) | Left tool sidebar, after the Ruler item, under the tool groups | `floating-toolbar-magnet-btn`, name `Magnet` in `frame.order.leftToolbar.tools` |
| Open Magnet modes (chevron button) | Left tool sidebar, the Magnet item's dropdown | `toolbar-dropdown-menu` |
| Stay in drawing mode (toggle) | Left tool sidebar, after Magnet | `floating-toolbar-drawing-mode-btn`, name `Drawing Mode` |
| Lock all drawings (toggle) | Left tool sidebar, after the ink and toolbar-after-drawing items | `floating-toolbar-lock-btn`, name `Lock` |
| Hide all drawings (toggle) | Left tool sidebar, after Lock | `floating-toolbar-visibility-btn`, name `Show/Hide` |
| Delete all drawings (button) | Left tool sidebar, after the drawings-sync item | `floating-toolbar-delete-btn`, name `Delete` |
| Drawing tools (button on narrow screens, aria-label "Drawing tools", opens "Drawing tools menu") | Phone: chart toolbar, the drawing-tools trigger | `mobile-drawing-trigger` (`MobileDrawingToolsTrigger`) |
| Family heads in the phone menu (Cursors, Lines, Fibonacci and Gann, Patterns, Forecasting and measurers, Shapes, Annotations, Icons; aria-expanded) | Phone: inside the drawing-tools trigger's sheet | `mobile-drawing-trigger`, `tb-chart-type__sheet-section` |
| Tool entries in the phone menu (button named by the tool label) and "Favorite <tool>" stars | Phone: inside the same sheet | as above |
| Magnet radios in the phone menu (group "Magnet": Off, Weak magnet, Strong magnet) | Phone: inside the same sheet | as above |
| Magnet modes pop-out (menu "Magnet modes": Off, Weak magnet, Strong magnet; hosted `MagnetMenu`) | Left tool sidebar, the Magnet item's dropdown | `toolbar-dropdown-menu` |
| Separator between families and switches | Left tool sidebar, between the tool groups and the Ruler item | `separator-chart-horizontal` |

### DrawingFlyout.tsx

| Vost control | OpenMarket region and order | Evidence |
|---|---|---|
| "<Family> tools" (menu) | Left tool sidebar, the dropdown beside the tool button (opens to its right, 2px away) | `toolbar-dropdown-menu`, `tool-item__multiplelist` |
| Section groups (one per section title) with a heading | Left tool sidebar, sections inside the dropdown | `section-header`, `dropdown-grid` |
| Tool entry (radio menu item named by the tool label, key F toggles the favourite) | Left tool sidebar, one row or grid tile per tool | `dropdown-item`, `dropdown-item-*`, `dropdown-grid__tile` |
| Favorite <tool> (star button, title "Add to favorites" or "Remove from favorites") | Left tool sidebar, at the right of each dropdown row | `dropdown-item__favorite-container`, `itemDropdown.addToFavorites` |

### FavoritesBar.tsx

| Vost control | OpenMarket region and order | Evidence |
|---|---|---|
| Favorite drawing tools (toolbar) | Floating bar over the chart (left tool sidebar family); also reachable from the sidebar's Favorites item | `tool-widget-window`, `floating-toolbar-favorites-btn` |
| Move favorites bar (grip, separator) | Floating bar, left end (the drag surface) | `draggable-surface` |
| Favourite tool buttons (each named by its tool label) | Floating bar, after the grip, left to right | `tools-widget-item-*-btn` |

### SideRail.tsx

| Vost control | OpenMarket region and order | Evidence |
|---|---|---|
| Side panel (toolbar, vertical, right edge) | Nearest group: chart toolbar, Panels menu and panel toggles (OpenMarket has no icon rail on the right) | `tb-panels-trigger-btn`, `tb-panels-row-*`, `panel-right` icon |
| Watchlist | Nearest group: chart toolbar, panel toggle; the panel opens in the right drawer | `tb-panels-row-*`, `dock-drawer` |
| Data and library | Nearest group: right drawer, body (no OpenMarket equivalent) | `trade-rail-shell__body` |
| Indicators | Nearest group: chart toolbar, indicators button | `tb-indicators-btn` |
| Object tree | Nearest group: chart toolbar, layers button | `tb-layers-btn` |

### Sidebar.tsx

| Vost control | OpenMarket region and order | Evidence |
|---|---|---|
| Sidebar (aside; dialog on narrow screens, aria-label "Sidebar") | Right drawer (phone: bottom sheet) | `dock-drawer`, `trade-rail-shell`, `tb-panel-sheet` |
| Section (group) with the four section buttons Watchlist, Data and library, Indicators, Object tree (narrow screens) | Right drawer, header, after the title | `trade-rail-shell__head`, `trade-rail-shell__labels` |
| Close sidebar (button, aria-label "Close sidebar", title "Close (Esc)") | Right drawer, header, right end | `trade-rail-shell__close` (close test id set per drawer) |
| Save to library (button) | Right drawer, body, Data section | `trade-rail-shell__body` |
| Export CSV (button, title "Export these candles as CSV") | Right drawer, body, Data section | `trade-rail-shell__body` |
| Dataset row (clickable, title = the dataset description) | Right drawer, body, library list | `trade-rail-shell__body` |
| Export CSV (per dataset, title "Export CSV") | Right drawer, body, at the right of a library row | `trade-rail-shell__body` |
| Delete dataset (button, title) | Right drawer, body, at the right of a library row | `trade-rail-shell__body` |
| + Import CSV file (button) | Right drawer, body, end of the library | `trade-rail-shell__body` |
| Watchlist, symbol card (hosted `Watchlist`, `SymbolCard`) | Right drawer, body | `dock-drawer` |
| Object tree (hosted `ObjectTree`) | Right drawer, body | `dock-drawer` |
| Change colour (swatch button, title) | Right drawer, body, Indicators list, row start | `trade-rail-shell__body` |
| Edit <name> source (button, title "Open in the Pine editor") | Right drawer, body, Indicators list row | `tb-editor-toggle-btn` for the editor |
| Settings <name> (button, title "Settings") | Right drawer, body, Indicators list row | `trade-rail-shell__body` |
| Hide / Show (button, title) | Right drawer, body, Indicators list row | `trade-rail-shell__body` |
| Remove (button, title) | Right drawer, body, Indicators list row, right end | `trade-rail-shell__body` |
| Indicator parameter inputs (number inputs, label per parameter) | Right drawer, body, under a row | `NumberInput-*.css` (the input component) |
| Indicator settings (hosted `IndicatorSettingsDialog`) | Dialog over the chart | `Dialog-*.css` |
| Add indicator... (select, id `add-indicator-select`) | Nearest group: chart toolbar, indicators button; its list sits at the end of the Indicators section | `tb-indicators-btn` |

### BottomDock.tsx

| Vost control | OpenMarket region and order | Evidence |
|---|---|---|
| Dock (section) | Chart column, bottom, above the footer | `stats-bottom-dock`, `strategy-tester-dock`, `desktop-bottom-dock-open` |
| Resize bottom panel (splitter, hosted `Splitter`) | Dock top edge | `stats-bottom-dock__handle`, `stats-bottom-dock__pill`, `strategy-tester-drawer-resize-pill` |
| Dock (tablist) with Backtest, Optimizer, Results (tabs) | Dock, top row, left | `stats-bottom-dock__section`, `strategy-tester-drawer-section` |
| Backtest, Optimizer, Results panels (hosted `BacktestTab`, `OptimizerTab`, `ResultsTab`) | Dock, body | `stats-bottom-dock__section` |
| Collapse / Expand (button, title) | Dock, top row, right end | `stats-bottom-dock__pill` (drag to close); nearest group |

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
