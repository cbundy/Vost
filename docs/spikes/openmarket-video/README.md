# OpenMarket feature video stills

Full-size still frames from the owner's OpenMarket feature video (issue [#560](https://github.com/cbundy/Vost/issues/560), split from [#543](https://github.com/cbundy/Vost/issues/543)). They are the pixel reference for the features the video shows: match a part against its still, not against a description of it. The token reference in [`../openmarket-theme/`](../openmarket-theme/README.md) holds the values from the site's style sheets.

## The video

| | |
|---|---|
| URL | <http://185.189.58.147:9284/1.mp4> (not committed) |
| sha256 | `9b45002114ee289719e0466c527a8b1057a5b57cde4f1302e40ef58a2c4f521c` |
| Length | 1,293.7 s (21:33), 30 frames per second |
| Codec and frame | HEVC, 1600x900 |
| Size | 105 MB |
| Audio | none |

## Reading the stills

- Each still is one frame at 1600x900, saved as PNG with no scaling and no lossy step. A file name starts with its time in the video as `mmss`, so `0420` is 4:20.
- The video is itself lossy (HEVC, color stored at half resolution), so thin colored text and lines are softer than on the site. Read a color from a flat area, and expect it to be a few levels off.
- The video carries no color tags. The stills read it as BT.601: the Cream mode accent then measures within 1 level of the site's `#073642`, against up to 6 for BT.709.
- There is at least one still for each dialog, menu, tab and state found in the video, so there are more than 100 files. Plain hover tooltips, loading skeletons and most scroll positions of one list are left out.
- The video shows a trial account ("Placeholder Name" and a generated user name).

## Cutting them again

```sh
timeout 900 bash docs/spikes/openmarket-video/probes/cut-stills.sh [video path or URL] [output folder]
```

The list of times and names is in [`probes/cut-stills.sh`](probes/cut-stills.sh). With no arguments it reads the URL above and writes into `stills/`; a local file is checked against the sha256 first. Byte-for-byte equal files need the same ffmpeg build.

## Indicator settings and legend

Time 0:20-1:26. Child issue: [#563](https://github.com/cbundy/Vost/issues/563).

- [0034-indicator-settings-source-tab](stills/0034-indicator-settings-source-tab.png): Indicator settings dialog (VWAP), Source tab
- [0042-indicator-source-list](stills/0042-indicator-source-list.png): Source dropdown open, with its option descriptions
- [0044-anchor-period-list](stills/0044-anchor-period-list.png): Anchor period dropdown, scrolled to the longer options
- [0048-indicator-template-menu](stills/0048-indicator-template-menu.png): Template menu: save, keep for new ones, reset
- [0104-indicator-settings-style-tab](stills/0104-indicator-settings-style-tab.png): Style tab: line, colors, plot settings, price marker
- [0110-indicator-settings-visibility-tab](stills/0110-indicator-settings-visibility-tab.png): Visibility tab with all intervals on
- [0114-visibility-intervals-list](stills/0114-visibility-intervals-list.png): Visibility tab with all intervals off and the interval checklist open
- [0126-cursor-flyout](stills/0126-cursor-flyout.png): Cursor flyout on the drawing rail: Crosshair and Arrow

## Indicator browser

Time 1:40-2:19. Child issue: [#563](https://github.com/cbundy/Vost/issues/563).

- [0150-indicator-browser-popular](stills/0150-indicator-browser-popular.png): Popular tab with the official cards and the detail pane
- [0202-indicator-browser-active-in-workspace](stills/0202-indicator-browser-active-in-workspace.png): Active in workspace list with the added indicator's detail pane
- [0216-indicator-browser-new-tab](stills/0216-indicator-browser-new-tab.png): New tab selected, list not yet filled, detail pane filled
- [0217-indicator-browser-paid-tab](stills/0217-indicator-browser-paid-tab.png): Paid tab, empty state
- [0218-indicator-browser-favorites-tab](stills/0218-indicator-browser-favorites-tab.png): Favorites tab, empty state

## Command palette

Time 2:20-3:27. Child issue: [#564](https://github.com/cbundy/Vost/issues/564).

- [0224-command-palette-home](stills/0224-command-palette-home.png): Palette opened: ask suggestions, market, order flow, trade, alerts and learn rows
- [0230-command-palette-search-tools](stills/0230-command-palette-search-tools.png): Search "Tools": toggle rows and shortcuts
- [0236-command-palette-tool-list](stills/0236-command-palette-tool-list.png): Scrolled results: the drawing tools
- [0254-command-palette-shortcuts-and-community-scripts](stills/0254-command-palette-shortcuts-and-community-scripts.png): Shortcuts and community scripts sections
- [0256-command-palette-search-settings](stills/0256-command-palette-search-settings.png): Search "Settings": price line rows
- [0310-command-palette-language-rows](stills/0310-command-palette-language-rows.png): Scrolled results: tooltips toggle and display languages
- [0312-command-palette-chart-toggles](stills/0312-command-palette-chart-toggles.png): Scrolled results: chart toggle rows

## Settings and appearance

Time 3:28-5:18. Child issue: [#561](https://github.com/cbundy/Vost/issues/561).

- [0328-settings-performance](stills/0328-settings-performance.png): Settings window, Performance page
- [0330-settings-account-profile](stills/0330-settings-account-profile.png): Account settings, Profile tab
- [0334-settings-account-security](stills/0334-settings-account-security.png): Account settings, Security tab
- [0342-settings-billing](stills/0342-settings-billing.png): Billing page
- [0344-settings-connections](stills/0344-settings-connections.png): Connections page
- [0348-settings-referrals](stills/0348-settings-referrals.png): Referrals page
- [0350-appearance-dialog-dark](stills/0350-appearance-dialog-dark.png): Appearance page in Dark mode: mode cards and chart color cards
- [0356-appearance-dialog-gray](stills/0356-appearance-dialog-gray.png): Appearance page in Gray mode
- [0400-appearance-dialog-light](stills/0400-appearance-dialog-light.png): Appearance page in Light mode
- [0404-appearance-dialog-cream](stills/0404-appearance-dialog-cream.png): Appearance page in Cream mode
- [0408-chart-cream-terracotta](stills/0408-chart-cream-terracotta.png): Chart, Cream mode, Terracotta colors
- [0412-dock-tabs-menu](stills/0412-dock-tabs-menu.png): "Show tabs" menu of the bottom dock
- [0416-profile-menu](stills/0416-profile-menu.png): Profile menu with the Mode and Color Theme rows
- [0420-color-theme-menu](stills/0420-color-theme-menu.png): Color Theme menu with all eight themes
- [0426-chart-cream-volt](stills/0426-chart-cream-volt.png): Chart, Cream mode, Volt colors
- [0432-chart-cream-seoul](stills/0432-chart-cream-seoul.png): Chart, Cream mode, Seoul colors
- [0440-chart-cream-shanghai](stills/0440-chart-cream-shanghai.png): Chart, Cream mode, Shanghai colors
- [0446-chart-cream-classic](stills/0446-chart-cream-classic.png): Chart, Cream mode, Classic colors
- [0454-chart-cream-sourgum](stills/0454-chart-cream-sourgum.png): Chart, Cream mode, Sourgum colors
- [0504-chart-cream-carbon](stills/0504-chart-cream-carbon.png): Chart, Cream mode, Carbon colors
- [0510-chart-cream-quartz](stills/0510-chart-cream-quartz.png): Chart, Cream mode, Quartz colors
- [0514-mode-menu](stills/0514-mode-menu.png): Mode menu: Dark, Gray, Light, Cream
- [0518-chart-light-quartz](stills/0518-chart-light-quartz.png): Chart, Light mode, Quartz colors, with crosshair
- [0812-chart-gray-quartz](stills/0812-chart-gray-quartz.png): Chart, Gray mode, Quartz colors
- [1218-chart-dark](stills/1218-chart-dark.png): Chart, Dark mode, Sourgum colors, profile menu open

## Interval picker

Time 5:20, 7:40, 13:54. Child issue: [#562](https://github.com/cbundy/Vost/issues/562).

- [0522-interval-picker](stills/0522-interval-picker.png): Interval picker grid with favorites, custom and tape
- [0746-custom-interval-minute](stills/0746-custom-interval-minute.png): Custom interval entry, 1 minute
- [0752-custom-interval-range](stills/0752-custom-interval-range.png): Custom interval entry, 125 range
- [1354-legend-interval-list](stills/1354-legend-interval-list.png): Interval list opened from the chart legend

## Symbol search

Time 5:50, 12:30, 21:04, 21:26-21:33. Child issue: [#564](https://github.com/cbundy/Vost/issues/564).

- [0556-symbol-search-all](stills/0556-symbol-search-all.png): Symbol search, All tab: assets and their venues
- [1238-symbol-search-query](stills/1238-symbol-search-query.png): Search for BTCUSDT
- [2104-symbol-search-compact](stills/2104-symbol-search-compact.png): Compact symbol popover from the top bar
- [2130-symbol-search-crypto](stills/2130-symbol-search-crypto.png): Crypto category tab
- [2132-symbol-search-commodities](stills/2132-symbol-search-commodities.png): Commodities category tab

## Tape, order book, DOM and heatmap

Time 5:28-7:34. Child issue: [#565](https://github.com/cbundy/Vost/issues/565).

- [0528-chart-tape-seconds](stills/0528-chart-tape-seconds.png): Seconds chart just before tape mode, with the order book heatmap added
- [0534-tape-settings](stills/0534-tape-settings.png): Tape settings popover beside the loading order book
- [0558-heatmap-dom-and-order-book](stills/0558-heatmap-dom-and-order-book.png): Tape chart with the DOM ladder and volume profile
- [0600-dom-row-tooltip](stills/0600-dom-row-tooltip.png): DOM ladder row tooltip
- [0612-dom-order-size-menu](stills/0612-dom-order-size-menu.png): Order size menu of the DOM
- [0710-dom-prints-column](stills/0710-dom-prints-column.png): DOM with the prints column and a row tooltip
- [0718-dom-settings](stills/0718-dom-settings.png): Tape DOM settings: columns, markers and ladder theme
- [0730-dom-ladder-theme](stills/0730-dom-ladder-theme.png): DOM ladder in another ladder theme

## Trade settings

Time 6:24-6:53. Child issue: [#569](https://github.com/cbundy/Vost/issues/569).

- [0624-trade-settings-top](stills/0624-trade-settings-top.png): Trade settings: ask before sending, orders
- [0634-trade-settings-fill-sound-list](stills/0634-trade-settings-fill-sound-list.png): Sound on fill dropdown open
- [0652-trade-settings-bottom](stills/0652-trade-settings-bottom.png): Trade settings scrolled to session and chart options

## Chart types

Time 7:56-8:36. Child issue: [#562](https://github.com/cbundy/Vost/issues/562).

- [0756-chart-type-menu](stills/0756-chart-type-menu.png): Chart type menu
- [0758-chart-hollow-candles](stills/0758-chart-hollow-candles.png): Hollow candles
- [0803-chart-heikin-ashi](stills/0803-chart-heikin-ashi.png): Heikin Ashi
- [0806-chart-volume-bars](stills/0806-chart-volume-bars.png): Volume Bars

## Volume footprint

Time 8:40-11:17. Child issue: [#565](https://github.com/cbundy/Vost/issues/565).

- [0840-footprint-slow-network-popover](stills/0840-footprint-slow-network-popover.png): Legend status popover while the footprint waits for data
- [0854-footprint-settings-general](stills/0854-footprint-settings-general.png): Footprint settings, General tab
- [0856-footprint-unit-list](stills/0856-footprint-unit-list.png): Unit dropdown open
- [0900-footprint-settings-big-trades](stills/0900-footprint-settings-big-trades.png): Big trades only on, with its extra fields
- [0908-footprint-stats-rows](stills/0908-footprint-stats-rows.png): General tab scrolled to the stats rows
- [0912-footprint-display-mode-list](stills/0912-footprint-display-mode-list.png): Display mode dropdown with descriptions
- [1002-footprint-settings-profile-tab](stills/1002-footprint-settings-profile-tab.png): Profile tab: display, levels, point of control
- [1040-footprint-profile-auctions-and-rows](stills/1040-footprint-profile-auctions-and-rows.png): Profile tab scrolled: value area, unfinished auctions, largest and smallest row
- [1100-footprint-settings-imbalance-tab](stills/1100-footprint-settings-imbalance-tab.png): Imbalance tab, with the cluster search entry

## Help popovers

Time 0:50-1:00 and 9:20-10:50. No child issue yet.

- [0100-help-popover-bands](stills/0100-help-popover-bands.png): Help popover without a link (Bands, VWAP settings)
- [0924-help-popover-stats-rows](stills/0924-help-popover-stats-rows.png): Help popover with a Learn more link (Stats rows)
- [0952-help-popover-display-mode](stills/0952-help-popover-display-mode.png): Longer help popover beside a dropdown (Display mode)

## Cluster search

Time 11:20-12:11. Child issue: [#565](https://github.com/cbundy/Vost/issues/565).

- [1120-cluster-search](stills/1120-cluster-search.png): Cluster search dialog with one condition
- [1126-cluster-search-condition-type-list](stills/1126-cluster-search-condition-type-list.png): Condition type dropdown
- [1132-cluster-search-condition-groups](stills/1132-cluster-search-condition-groups.png): Condition groups joined by AND and OR
- [1144-cluster-search-no-conditions](stills/1144-cluster-search-no-conditions.png): No conditions, Scan disabled
- [1146-cluster-search-scanning](stills/1146-cluster-search-scanning.png): Scanning, with Cancel
- [1148-cluster-search-results](stills/1148-cluster-search-results.png): Results list with Extend scan and Clear
- [1210-cluster-search-presets](stills/1210-cluster-search-presets.png): Presets row open

## TPO

Time 12:40-13:38. Child issue: [#565](https://github.com/cbundy/Vost/issues/565).

- [1250-tpo-chart](stills/1250-tpo-chart.png): TPO profiles on the chart
- [1300-tpo-letters](stills/1300-tpo-letters.png): Zoomed profiles showing the letters
- [1310-tpo-settings-general-tab](stills/1310-tpo-settings-general-tab.png): TPO settings, General tab
- [1322-tpo-settings-color-tab](stills/1322-tpo-settings-color-tab.png): Color tab
- [1324-tpo-color-scheme-list](stills/1324-tpo-color-scheme-list.png): Color scheme dropdown
- [1328-tpo-color-level-lines](stills/1328-tpo-color-level-lines.png): Color tab scrolled to highlights and level lines
- [1331-tpo-settings-profile-tab](stills/1331-tpo-settings-profile-tab.png): Profile tab
- [1332-tpo-settings-style-tab](stills/1332-tpo-settings-style-tab.png): Style tab
- [1333-tpo-settings-visibility-tab](stills/1333-tpo-settings-visibility-tab.png): Visibility tab
- [1334-tpo-settings-volume-tab](stills/1334-tpo-settings-volume-tab.png): Volume tab

## Options

Time 14:18-15:00 and 17:50, and 15:35-15:49 for the script editor's starter list where it names volatility studies. Child issues: [#566](https://github.com/cbundy/Vost/issues/566), [#632](https://github.com/cbundy/Vost/issues/632) (Volatility).

- [1420-options-levels](stills/1420-options-levels.png): Options panel, Levels tab
- [1424-options-levels-list](stills/1424-options-levels-list.png): the Levels list scrolled to its studies, from GEX Profile to Options Dashboard
- [1427-options-levels-list](stills/1427-options-levels-list.png): the end of the list, from Options Heatmap to Strike Matrix
- [1436-chart-slots-full-dialog](stills/1436-chart-slots-full-dialog.png): "Your charts are full" dialog after adding a study
- [1448-options-flow](stills/1448-options-flow.png): Flow tab with top contracts
- [1454-options-chart-hint](stills/1454-options-chart-hint.png): One-time hint popover on the chart
- [1457-options-volatility](stills/1457-options-volatility.png): Volatility tab
- [1750-options-chain](stills/1750-options-chain.png): Chain tab, loaded
- [1535-script-editor-templates-options-huds](stills/1535-script-editor-templates-options-huds.png): script editor starters, HUDs group, with Risk Reversal Skew and Volatility Context
- [1542-25-script-editor-templates-volatility](stills/1542-25-script-editor-templates-volatility.png): starters "Beyond the time axis", with Volatility Surface, Volatility Character and IV Rank
- [1543-25-script-editor-skew-history-popover](stills/1543-25-script-editor-skew-history-popover.png): the whole description of the Skew History starter, in its hover popover
- [1548-75-script-editor-templates-volatility-regime](stills/1548-75-script-editor-templates-volatility-regime.png): the same group further down, with Skew History and Volatility Regime

The list shows the start of each study's description. The video never shows GEX Curve or a study listed after it drawn on the chart, so their form in Vost comes from their descriptions.

### The Volatility studies

The Volatility tab is on screen once, from 14:56.5 to 14:57.75 ([the 14:57 still](stills/1457-options-volatility.png)). Its list is never scrolled, no row is hovered and no `+` is pressed. So the video shows seven rows, the last cut off under its name, and **does not show** the end of the list, whether any study follows IV Rank, the caption of "Show volatility on chart", the whole description of any row, or any of these studies drawn on a chart. There are therefore no stills of those. Checked over the whole video, 4 frames a second for the tab.

| Study, in the tab's order | What the tab shows of its description | Elsewhere in the video |
| --- | --- | --- |
| IV Term Structure | "ATM implied volatility and the 25Δ risk reversal (call mi..." | nothing |
| Risk Reversal Skew | "Puts (bets on a fall) against calls (bets on a rise), right n..." | a starter of the same name, "Do traders pay more for puts or..." |
| Implied Volatility | "Estimates future volatility of a specific asset based on ..." | nothing |
| DVOL | "A measure of implied or historical price volatility for a s..." | nothing |
| IV Smile | "Implied-volatility smile across strikes for the nearest ex..." | nothing |
| Volatility Surface | "What this symbol's options cost at each strike (the opti..." | a starter, "What this symbol's options cost,..." |
| IV Rank | nothing (below the fold) | a starter, "Are this symbol's options cheap ..." |

The thumbnails are visible for all but IV Rank's, which shows only the top of a ring. The descriptions in Vost start with the text shown and are completed in our words.

The starter list also names Volatility Context ("A start-of-day card: are options..."), Volatility Character ("Historical volatility by window a..."), Skew History ("How much more puts cost than calls, over time") and Volatility Regime ("How far option prices sit from n..."). The video does not show that the Volatility tab lists any of them, so Vost's tab does not.

The video never opens **Full chain** or **Flow Tape** (checked frame by frame at 14:59-15:04 and 17:46-17:52; 15:00 shows the Chain tab loading), so their form in Vost comes from [#627](https://github.com/cbundy/Vost/issues/627), not from the video.

## Panels menu and panels

Time 15:06-15:12. Child issue: [#568](https://github.com/cbundy/Vost/issues/568).

- [1506-panels-menu](stills/1506-panels-menu.png): Panels menu: lists, order flow, news, yours and stats
- [1512-news-panel-empty](stills/1512-news-panel-empty.png): News panel, empty state

## Script editor

Time 15:16-16:42. No child issue yet.

- [1518-script-editor-new-indicator](stills/1518-script-editor-new-indicator.png): Script editor opened on New indicator with starter templates
- [1524-script-editor-template-list](stills/1524-script-editor-template-list.png): Scrolled template list
- [1600-script-editor-code](stills/1600-script-editor-code.png): Code editor with the console
- [1626-script-error-popover](stills/1626-script-error-popover.png): Legend popover for a script that could not draw
- [1636-script-editor-console-errors](stills/1636-script-editor-console-errors.png): Console with a run error

## Alerts

Time 16:44-17:44. Child issue: [#567](https://github.com/cbundy/Vost/issues/567).

- [1648-alerts-list](stills/1648-alerts-list.png): Alerts panel with a suggested alert
- [1652-add-alert-on-menu](stills/1652-add-alert-on-menu.png): "Alert on" menu
- [1654-create-alert](stills/1654-create-alert.png): Create alert form
- [1658-alert-condition-list](stills/1658-alert-condition-list.png): Condition dropdown of a second condition
- [1708-alert-trigger-menu](stills/1708-alert-trigger-menu.png): Trigger dropdown
- [1710-alert-expiration-menu](stills/1710-alert-expiration-menu.png): Expiration dropdown
- [1716-alert-webhook](stills/1716-alert-webhook.png): On-candle-close check with a webhook destination
- [1720-alert-sounds-classic](stills/1720-alert-sounds-classic.png): Sound picker, Classic tab
- [1728-alert-sounds-anime](stills/1728-alert-sounds-anime.png): Sound picker, Anime tab (voice clips, paged)
- [1738-alert-message-insert-menu](stills/1738-alert-message-insert-menu.png): Custom message Insert menu: formats and variables

## Layout picker

Time 17:54-18:30. Child issue: [#568](https://github.com/cbundy/Vost/issues/568).

- [1754-layout-picker](stills/1754-layout-picker.png): Layout picker grid
- [1758-layout-picker-sync-and-look](stills/1758-layout-picker-sync-and-look.png): Picker scrolled to the sync toggles and look cards
- [1822-two-chart-split](stills/1822-two-chart-split.png): Two-chart split

## Drawing flyouts, options and remove menu

Time 18:32-19:42. Child issue: [#568](https://github.com/cbundy/Vost/issues/568).

- [1834-lines-flyout](stills/1834-lines-flyout.png): Lines, channels and pitchforks flyout
- [1840-fib-and-gann-flyout](stills/1840-fib-and-gann-flyout.png): Fibonacci and Gann flyout
- [1844-patterns-flyout](stills/1844-patterns-flyout.png): Patterns, Elliott waves and cycles flyout
- [1854-shapes-flyout](stills/1854-shapes-flyout.png): Shapes and curves flyout
- [1900-text-and-notes-flyout](stills/1900-text-and-notes-flyout.png): Text, notes, labels and content flyout
- [1904-measure-down](stills/1904-measure-down.png): Measure over a fall
- [1908-measure-up](stills/1908-measure-up.png): Measure over a rise
- The Measure tool's own stills and measurements (Light appearance): [`../openmarket-measure/README.md`](../openmarket-measure/README.md)
- [1924-drawing-options-menu](stills/1924-drawing-options-menu.png): Drawing options menu
- [1936-remove-menu](stills/1936-remove-menu.png): Remove menu
- [1942-drawing-tool-search](stills/1942-drawing-tool-search.png): Tool search popup from the rail

## Brush, highlighter, path, floating toolbar and Objects panel

Time 19:54-20:58. Child issue: [#568](https://github.com/cbundy/Vost/issues/568).

- [1954-brush-strokes](stills/1954-brush-strokes.png): Brush strokes
- [2008-highlighter-strokes](stills/2008-highlighter-strokes.png): Highlighter strokes
- [2022-path-being-drawn](stills/2022-path-being-drawn.png): Path tool placing points
- [2028-floating-toolbar](stills/2028-floating-toolbar.png): Floating toolbar of a selected path
- [2048-floating-toolbar-more-menu](stills/2048-floating-toolbar-more-menu.png): Its More menu: order, visibility, scope
- [2050-path-dialog-style-tab](stills/2050-path-dialog-style-tab.png): Path dialog, Style tab
- [2052-path-dialog-position-tab](stills/2052-path-dialog-position-tab.png): Path dialog, Coordinates tab
- [2054-path-dialog-show-on-tab](stills/2054-path-dialog-show-on-tab.png): Path dialog, Show on tab
- [2056-objects-panel](stills/2056-objects-panel.png): Objects panel with the drawing list
- [2058-object-properties-panel](stills/2058-object-properties-panel.png): Properties of the selected object in the side panel

## Layouts menu and templates

Time 21:10-21:23. Child issue: [#568](https://github.com/cbundy/Vost/issues/568).

- [2110-layouts-menu](stills/2110-layouts-menu.png): Layouts menu
- [2122-templates-dialog](stills/2122-templates-dialog.png): Templates dialog, Trending
