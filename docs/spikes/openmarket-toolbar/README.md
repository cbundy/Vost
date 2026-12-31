# OpenMarket toolbar recording: stills and measurements

The pixel reference for the left drawing toolbar (issue [#830](https://github.com/cbundy/Vost/issues/830), split from [#805](https://github.com/cbundy/Vost/issues/805)): full-size frames from the owner's toolbar recording, the sizes, colours and timings read from them, and every button and flyout row. Check the toolbar against these frames, not against a description of them. The values from the site's style sheets are in [`../openmarket-theme/tokens.md`](../openmarket-theme/tokens.md) ("Left tool sidebar"); the stills of the wider feature video are in [`../openmarket-video/README.md`](../openmarket-video/README.md).

## The recording

| | |
|---|---|
| URL | <https://github.com/user-attachments/assets/14d3efd3-f9dc-445d-a94a-37420fed442b> (not committed) |
| sha256 | `1ba2d655b72b0bdf2fe6db1152eb29a60e9b34596205205f153fd792c53589b0` |
| Length | 101.77 s, 30 frames per second (3,053 frames) |
| Codec and frame | HEVC, 508x1144 |
| Audio | none |
| Scale and look | 1 CSS px per video px, OpenMarket Light appearance |

## Reading the stills

- Each still is one frame at 508x1144, saved as PNG with no scaling and no lossy step.
- A name is `<mmss>-<ff>-<slug>`. `<mmss>` is the frame's time as minutes and seconds (`0131` is 1:31) and `<ff>` its frame number (00-29) within that second, left out for frame 00.
- All positions below are in frame pixels, from the top left corner.
- The video is lossy (HEVC, colour at half resolution) and carries no colour tags; the stills read it as BT.601. Every colour here is **video-derived**: read from a flat area, and expected to be a few levels off. Edges are soft, so sizes are good to about 1px, and font sizes (from letter heights) to about 1px.

## Cutting them again

```sh
timeout 600 bash docs/spikes/openmarket-toolbar/probes/cut-stills.sh [video path or URL] [output folder]
```

The list of frames is in [`probes/cut-stills.sh`](probes/cut-stills.sh). With no arguments it reads the URL above and writes into `stills/`; a local file is checked against the sha256 first. Byte-for-byte equal files need the same ffmpeg build.

## Measurements

"Tokens" is [`tokens.md`](../openmarket-theme/tokens.md) "Left tool sidebar". A row that says nothing about it has no value there.

### Rail and buttons

| Part | Measured | Read from | Against tokens |
|---|---|---|---|
| Rail | 53px wide: x 0-52, white, 1px right border `#e4e4e4` at x 52; starts under the top bar (y 84) | [0000](stills/0000-rail-at-rest.png) | 53px and 1px border match |
| Rail padding | 8px left of a button and 8px right of it (buttons x 8-43); first button starts 8px below the top bar | [0000](stills/0000-rail-at-rest.png) | **Differs**: tokens has padding `4px 0 4px 3px`; 4px top plus the row's own 4px gives the measured 8px, but a 3px left padding would put a centred button about 1px further right |
| Button | 36 x 36px, radius 8px | [0000](stills/0000-rail-at-rest.png) | matches |
| Row pitch | 44px between button centres (110, 154, 198 ...) | [0000](stills/0000-rail-at-rest.png) | **Differs**: tokens has a 38px row plus `--rail-spread`; this height shows 6px of spread |
| Icon box | 24 x 24px (the square glyph inks 20 x 20 inside it) | [0000](stills/0000-rail-at-rest.png) | matches |
| Icon stroke | 2px on the square; thin curves read as 1.5-2px | [0000](stills/0000-rail-at-rest.png) | |
| Icon colour at rest | about `#6e6e72` | [0000](stills/0000-rail-at-rest.png) | |
| Flyout mark | a grey triangle, about 4 x 4px, 3px from the button's bottom and right edges, on buttons with a flyout or menu | [0000](stills/0000-rail-at-rest.png) | **Differs**: tokens has a 4px dot at the same place |
| Dividers | 1px horizontal line at y 534 and y 811, x 9-43, solid `#e4e4e4` in the middle and fading out at both ends; button centres across one are 56-58px apart | [0000](stills/0000-rail-at-rest.png) | tokens has no size |
| Selected button | fill `#131722` (dark navy), icon white | [0000](stills/0000-rail-at-rest.png), [0028-15](stills/0028-15-brush-selected.png) | |
| Hover fill | `#f4f4f4`, radius 8px; the icon turns near black (`#222222`) | [0034](stills/0034-text-hover-chevron-tooltip.png) | |

### Hover chevron

| Part | Measured | Read from | Against tokens |
|---|---|---|---|
| Size | 16 x 24px, radius 6px | [0034](stills/0034-text-hover-chevron-tooltip.png), [0040](stills/0040-magnet-chevron-hover.png) | matches the 16 x 24px arrow |
| Offset | x 48-63: 4px right of the button, over the rail border; vertically centred on the button | [0034](stills/0034-text-hover-chevron-tooltip.png) | |
| Glyph | about 4 x 8px of ink | [0034](stills/0034-text-hover-chevron-tooltip.png) | **Differs**: tokens has a 6 x 10px glyph box |
| Look | at rest `#f7f7f7` with a soft shadow and a dark glyph; hovered, dark fill (about `#1f2229`) and a white glyph | [0034](stills/0034-text-hover-chevron-tooltip.png), [0040](stills/0040-magnet-chevron-hover.png) | |

### Tooltip

| Part | Measured | Read from |
|---|---|---|
| Position | left edge at x 70: 27px right of the button, 6px right of the chevron, 18px right of the rail border; centred on the button | [0002-10](stills/0002-10-delete-tooltip.png), [0034](stills/0034-text-hover-chevron-tooltip.png) |
| Box | white, 1px border (about `#e2e2e2`), radius 6px, soft shadow below; 30px high with one line, 48px with two | [0034](stills/0034-text-hover-chevron-tooltip.png), [0026](stills/0026-brush-tooltip.png) |
| Padding | about 11px left and right inside the border | [0026](stills/0026-brush-tooltip.png) |
| Text | about 11px, medium, near black (`#1c1c1e`); two-line tooltips have 16px lines | [0026](stills/0026-brush-tooltip.png) |
| Key chip | 18px high, radius 4px, fill `#0a0a0a`, white bold 11px; `Alt` 25px wide, `B` 19px; 3px between chips | [0026](stills/0026-brush-tooltip.png) |

### Flyouts and menus

| Part | Measured | Read from | Against tokens |
|---|---|---|---|
| Position | left edge at x 55 (2px right of the rail border, 11px right of the button); top edge level with the button's top edge | [0058-05](stills/0058-05-arrows-flyout.png), [0008](stills/0008-drawing-options-menu.png) | |
| Width | sized to content, at least 160px: Cursor 160, Magnet 160, Brush 167, Visibility 169, Text 179, Drawing options 192, Remove 212, Lines 225, Patterns 227, Shapes 229, Arrows 234, Forecasting 254, Fibonacci and Gann 272 | each flyout's still under "Flyouts" below | the 160px minimum matches |
| Box | white, 1px border (about `#e4e4e4`), radius 8px, 4px padding | [0003-25](stills/0003-25-remove-menu.png) | matches |
| Shadow | soft, reaching about 16px below the box and barely above it (about `0 4px 16px rgba(0,0,0,.08)`, estimated) | [0003-25](stills/0003-25-remove-menu.png) | |
| Row | 36px high, rows touch; icon box 20px starting 15px inside the box; label at 47px inside the box, about 13px, `#6c6c6f`; shortcut lighter (about `#8c8c90`), about 12px | [0132-20](stills/0132-20-lines-flyout.png), [0055](stills/0055-text-flyout.png) | |
| Section header | 27px block; uppercase, about 10px semibold, letter spaced, `#8b8b8b`, 13px inside the box | [0058-05](stills/0058-05-arrows-flyout.png), [0055](stills/0055-text-flyout.png) | |
| Between sections | 4px, then a 1px line (about `#e6e6e6`) inset 9px from each side, then the next header | [0055](stills/0055-text-flyout.png) | |
| Selected row | fill `#131722`, white icon and label, radius 8px, inset 5px from the box edge | [0040-15](stills/0040-15-magnet-menu.png), [0058-05](stills/0058-05-arrows-flyout.png) | |
| Hover row | fill `#f4f4f4`, label near black; a tool row also fades in a faint star at its right end | [0046-15](stills/0046-15-magnet-menu-row-hover.png), [0116-15](stills/0116-15-forecasting-row-hover.png) | |
| Search panel | 296px wide (x 55-350), top at y 84, radius about 12px; search field 282 x 36px, 7px inside the panel, grey fill `#efefef`, radius about 8px; rows 36px; section headers without divider lines; the list fades out at the bottom edge | [0138-25](stills/0138-25-search-tools-panel.png) | |

### Animations

Every animation is a plain **fade**: on each frame the box is already at its final place and size (no slide, no scale), only its opacity changes. A duration counts the frames from the last one before the change to the first where the box has settled (98% of its final opacity or more, or gone), at 33.3 ms a frame. The recording samples at 30 fps, so read each as give or take one frame.

| Animation | Duration | Opacity per frame | Frames |
|---|---|---|---|
| Tooltip in | 3 frames = 100 ms | 49%, 91%, 98% | [before](stills/0001-19-delete-tooltip-in-before.png), [1](stills/0001-20-delete-tooltip-in-1.png), [2](stills/0001-21-delete-tooltip-in-2.png), [settled](stills/0001-22-delete-tooltip-in-settled.png) |
| Tooltip out | 2 frames = 67 ms | 8%, gone | [before](stills/0006-14-tooltip-out-before.png), [1](stills/0006-15-tooltip-out-1.png), [gone](stills/0006-16-tooltip-out-gone.png) |
| Flyout in | 5 frames = 167 ms (ease-out) | 47%, 86%, 94%, 96%, 98% | [before](stills/0131-22-flyout-in-before.png), [1](stills/0131-23-flyout-in-1.png), [2](stills/0131-24-flyout-in-2.png), [settled](stills/0131-27-flyout-in-settled.png) |
| Flyout out | 3 frames = 100 ms | 89%, 9%, gone | [before](stills/0133-28-flyout-out-before.png), [1](stills/0133-29-flyout-out-1.png), [2](stills/0134-flyout-out-2.png), [gone](stills/0134-01-flyout-out-gone.png) |
| Menu in | 4 frames = 133 ms | 66%, 67% (a repeated frame), 96%, 99% | [before](stills/0007-04-menu-in-before.png), [1](stills/0007-05-menu-in-1.png), [2](stills/0007-07-menu-in-2.png), [settled](stills/0007-08-menu-in-settled.png) |

Other openings in the recording take 3 to 6 frames for a flyout, so the flyout numbers above are one clear example, not an exact constant.

## The rail, top to bottom

Read from [0000](stills/0000-rail-at-rest.png); names from the tooltips and flyouts.

1. Search tools (shortcut `;`)
2. Cursor (Crosshair), flyout
3. Lines (Trend Line), flyout
4. Fibonacci and Gann, flyout
5. Patterns (XABCD Pattern), flyout
6. Forecasting (Long Position), flyout
7. Brush, flyout
8. Shapes (Rectangle), flyout
9. Arrows (Arrow Marker), flyout
10. Text, flyout
11. (divider)
12. Measure
13. Magnet, flyout
14. Stay in drawing mode
15. Lock (Unlock when on)
16. Hide onchart indicators (Show onchart indicators when on), flyout
17. Drawing options, menu
18. (divider)
19. Delete (opens the Remove menu)

Tooltips with key chips: Brush `Alt` `B`, Rectangle `Alt` `Shift` `R`, "Measure (Shift+drag on chart)" `Shift` `Left Click`. Brush, Arrow Marker, Rectangle, Long Position and XABCD Pattern add the line "Double-click to keep active". The magnet's tooltip names its state: "Magnet: Off", "Magnet: Weak magnet" or "Magnet: Strong magnet". Measure on the chart has its own reference: [`../openmarket-measure/README.md`](../openmarket-measure/README.md).

## Flyouts, row by row

Shortcuts are exactly as shown; a row with none shows none.

| Flyout | Section: rows | Still |
|---|---|---|
| Cursor | Crosshair; Arrow | [0136-10](stills/0136-10-cursor-flyout.png) |
| Lines | **LINES**: Trend Line `Alt+T`; Ray; Extended Line; Horizontal Line `Alt+H`; Horizontal Ray `Alt+J`; Vertical Line `Alt+V`; Cross Line `Alt+C`<br>**CHANNELS**: Parallel Line; Regression Trend; Flat Top/Bottom; Disjoint Channel<br>**PITCHFORKS**: Pitchfork | [0132-20](stills/0132-20-lines-flyout.png) |
| Fibonacci and Gann | **FIBONACCI**: Fibonacci Retracement `Alt+F`; Fibonacci Trend; Fib Channel; Fib Time Zone; Fib Speed Resistance Fan; Trend-Based Fib Time; Fib Circles; Fib Spiral; Fib Speed Resistance Arcs; Fib Wedge; Pitchfan<br>**GANN**: Gann Box; Gann Square Fixed; Gann Square; Gann Fan | [0129-20](stills/0129-20-fib-and-gann-flyout.png) |
| Patterns | **CHART PATTERNS**: XABCD Pattern; Cypher Pattern; Head and Shoulders; ABCD Pattern; Triangle Pattern; Three Drives Pattern<br>**ELLIOTT WAVES**: Elliott Impulse Wave; Elliott Correction Wave; Elliott Triangle Wave; Elliott Double Combo; Elliott Triple Combo<br>**CYCLES**: Cyclic Lines; Time Cycles; Sine Line | [0124-15](stills/0124-15-patterns-flyout.png) |
| Forecasting | **FORECASTING**: Long Position; Short Position; Forecast; Ghost Feed; Bar Pattern; Sector<br>**VOLUME-BASED**: Anchored VWAP; Fixed Range Volume Profile<br>**RANGES**: Price Range; Date Range; Date and Price Range | [0116-05](stills/0116-05-forecasting-flyout.png) |
| Brush | (no header) Brush `Alt+B`; Highlighter; Path | [0113](stills/0113-brush-flyout.png) |
| Shapes | **SHAPES**: Rectangle `Alt+Shift+R`; Rotated Rectangle; Ellipse; Circle; Triangle<br>**CURVES**: Polyline; Arc; Curve; Double Curve | [0102](stills/0102-shapes-flyout.png) |
| Arrows | **ARROWS**: Arrow Marker; Arrow; Arrow Mark Left; Arrow Mark Right; Arrow Mark Top; Arrow Mark Bottom; Flag Mark<br>**STYLIZED**: ten icons without labels, in two rows of five | [0058-05](stills/0058-05-arrows-flyout.png) |
| Text | **TEXT AND NOTES**: Text; Anchored Text; Note `Alt+N`; Anchored Note; Callout<br>**LABELS**: Price Label; Price Note; Signpost; Comment<br>**CONTENT**: Image; Emoji | [0055](stills/0055-text-flyout.png) |
| Magnet | (no header) Off; Weak magnet; Strong magnet | [0040-15](stills/0040-15-magnet-menu.png) |
| Visibility | (no header) Hide onchart indicators | [0010](stills/0010-hide-indicators-flyout.png) |
| Drawing options | **DRAWING OPTIONS**: Draw by holding; Toolbar after drawing (each with a check mark) | [0008](stills/0008-drawing-options-menu.png) |
| Remove | (no header) Remove 0 Tools; Remove 1 Indicator; Remove 1 On-chart Indicator; Remove 0 Off-chart Indicators; Remove All (the counts follow the chart) | [0003-25](stills/0003-25-remove-menu.png) |
| Search tools | field "Search tools"; **RECENT**: Short Position; Rectangle `Alt+Shift+R`; Arrow Marker; Text; Measure<br>**ALL TOOLS**: Trend Line `Alt+T`; Ray (faded at the bottom edge; the recording does not scroll further) | [0138-25](stills/0138-25-search-tools-panel.png) |

## States

### Rail, Delete and Remove

- [0000-rail-at-rest](stills/0000-rail-at-rest.png): the rail at rest, Crosshair selected
- [0001-19-delete-tooltip-in-before](stills/0001-19-delete-tooltip-in-before.png): Delete hovered, the frame before its tooltip starts
- [0001-20-delete-tooltip-in-1](stills/0001-20-delete-tooltip-in-1.png): tooltip fading in, first frame
- [0001-21-delete-tooltip-in-2](stills/0001-21-delete-tooltip-in-2.png): tooltip fading in, second frame
- [0001-22-delete-tooltip-in-settled](stills/0001-22-delete-tooltip-in-settled.png): tooltip settled
- [0002-10-delete-tooltip](stills/0002-10-delete-tooltip.png): Delete hovered with its tooltip
- [0003-25-remove-menu](stills/0003-25-remove-menu.png): Remove menu
- [0004-15-remove-menu-row-hover](stills/0004-15-remove-menu-row-hover.png): Remove menu with the pointer on its rows

### Drawing options and on-chart indicators

- [0006-10-drawing-options-tooltip](stills/0006-10-drawing-options-tooltip.png): Drawing options tooltip
- [0006-14-tooltip-out-before](stills/0006-14-tooltip-out-before.png): the last full frame of that tooltip
- [0006-15-tooltip-out-1](stills/0006-15-tooltip-out-1.png): tooltip fading out
- [0006-16-tooltip-out-gone](stills/0006-16-tooltip-out-gone.png): tooltip gone
- [0007-04-menu-in-before](stills/0007-04-menu-in-before.png): the frame before the Drawing options menu starts
- [0007-05-menu-in-1](stills/0007-05-menu-in-1.png): menu fading in, early
- [0007-07-menu-in-2](stills/0007-07-menu-in-2.png): menu fading in, late
- [0007-08-menu-in-settled](stills/0007-08-menu-in-settled.png): menu settled
- [0008-drawing-options-menu](stills/0008-drawing-options-menu.png): Drawing options menu
- [0008-15-hide-indicators-tooltip](stills/0008-15-hide-indicators-tooltip.png): "Hide onchart indicators" tooltip and chevron
- [0010-hide-indicators-flyout](stills/0010-hide-indicators-flyout.png): the visibility flyout
- [0012-15-indicators-hidden-toggle](stills/0012-15-indicators-hidden-toggle.png): toggle on (selected), "Show onchart indicators", the indicator gone from the chart

### Lock, Brush, hover and Stay in drawing mode

- [0023-15-lock-tooltip](stills/0023-15-lock-tooltip.png): Lock tooltip
- [0026-brush-tooltip](stills/0026-brush-tooltip.png): Brush hovered, chevron, tooltip with key chips and "Double-click to keep active"
- [0028-15-brush-selected](stills/0028-15-brush-selected.png): Brush selected (pressed) while drawing
- [0034-text-hover-chevron-tooltip](stills/0034-text-hover-chevron-tooltip.png): a hovered button with its chevron and tooltip
- [0036-unlock-tooltip](stills/0036-unlock-tooltip.png): Lock on, "Unlock" tooltip
- [0037-stay-in-drawing-mode-tooltip](stills/0037-stay-in-drawing-mode-tooltip.png): Stay in drawing mode

### Magnet and Measure

- [0038-10-magnet-off-tooltip](stills/0038-10-magnet-off-tooltip.png): "Magnet: Off"
- [0039-weak-magnet-tooltip](stills/0039-weak-magnet-tooltip.png): "Magnet: Weak magnet"
- [0040-magnet-chevron-hover](stills/0040-magnet-chevron-hover.png): the chevron itself hovered
- [0040-15-magnet-menu](stills/0040-15-magnet-menu.png): Magnet menu, Off selected
- [0046-15-magnet-menu-row-hover](stills/0046-15-magnet-menu-row-hover.png): Magnet menu, a row hovered
- [0049-strong-magnet-tooltip](stills/0049-strong-magnet-tooltip.png): "Magnet: Strong magnet"
- [0050-measure-tooltip](stills/0050-measure-tooltip.png): Measure tooltip with `Shift` and `Left Click` chips

### Flyouts

- [0055-text-flyout](stills/0055-text-flyout.png): Text flyout
- [0057-arrow-marker-tooltip](stills/0057-arrow-marker-tooltip.png): Arrow Marker selected, with its tooltip
- [0058-05-arrows-flyout](stills/0058-05-arrows-flyout.png): Arrows flyout with the Stylized icon grid and a selected row
- [0059-15-rectangle-selected-tooltip](stills/0059-15-rectangle-selected-tooltip.png): Rectangle selected, with its tooltip
- [0102-shapes-flyout](stills/0102-shapes-flyout.png): Shapes flyout
- [0105-25-rectangle-tooltip](stills/0105-25-rectangle-tooltip.png): Rectangle tooltip with `Alt` `Shift` `R`
- [0113-brush-flyout](stills/0113-brush-flyout.png): Brush flyout
- [0115-long-position-tooltip](stills/0115-long-position-tooltip.png): Long Position tooltip
- [0116-05-forecasting-flyout](stills/0116-05-forecasting-flyout.png): Forecasting flyout
- [0116-15-forecasting-row-hover](stills/0116-15-forecasting-row-hover.png): Forecasting flyout with a hovered row and its star
- [0123-10-xabcd-pattern-tooltip](stills/0123-10-xabcd-pattern-tooltip.png): XABCD Pattern tooltip
- [0124-15-patterns-flyout](stills/0124-15-patterns-flyout.png): Patterns flyout
- [0129-20-fib-and-gann-flyout](stills/0129-20-fib-and-gann-flyout.png): Fibonacci and Gann flyout
- [0131-22-flyout-in-before](stills/0131-22-flyout-in-before.png): the frame before the Lines flyout starts
- [0131-23-flyout-in-1](stills/0131-23-flyout-in-1.png): Lines flyout fading in, first frame
- [0131-24-flyout-in-2](stills/0131-24-flyout-in-2.png): Lines flyout fading in, second frame
- [0131-27-flyout-in-settled](stills/0131-27-flyout-in-settled.png): Lines flyout settled
- [0132-20-lines-flyout](stills/0132-20-lines-flyout.png): Lines flyout
- [0133-28-flyout-out-before](stills/0133-28-flyout-out-before.png): the last full frame of the Lines flyout
- [0133-29-flyout-out-1](stills/0133-29-flyout-out-1.png): Lines flyout fading out, first frame
- [0134-flyout-out-2](stills/0134-flyout-out-2.png): Lines flyout fading out, second frame
- [0134-01-flyout-out-gone](stills/0134-01-flyout-out-gone.png): Lines flyout gone
- [0136-10-cursor-flyout](stills/0136-10-cursor-flyout.png): Cursor flyout

### Search tools

- [0137-20-search-tools-tooltip](stills/0137-20-search-tools-tooltip.png): Search tools tooltip with its `;` chip
- [0138-25-search-tools-panel](stills/0138-25-search-tools-panel.png): Search tools panel: field, Recent, All tools
