# OpenMarket Measure tool: stills, measurements and behaviour

The reference for the Measure tool (issue [#843](https://github.com/cbundy/Vost/issues/843), split from [#814](https://github.com/cbundy/Vost/issues/814)): frames from the owner's three Measure recordings, the sizes, colours and label text read from them, and how the tool behaves. Check the tool against these frames, not against a description of them. The rail button's tooltip and icon are also measured in [`../openmarket-toolbar/README.md`](../openmarket-toolbar/README.md); the wider feature video shows Measure in the Dark look ([1904](../openmarket-video/stills/1904-measure-down.png), [1908](../openmarket-video/stills/1908-measure-up.png)).

## The recordings

All three show OpenMarket in the Light appearance, BTC-USD 1h, UTC, with one measure that is placed and then moved and reshaped many times.

### 4.mp4

| | |
|---|---|
| URL | <http://185.189.58.147:9284/4.mp4> (not committed) |
| sha256 | `3e568eb2eee3fee3d1c6dd2311af3e8bce1e56f371cc61b0e5dfc2c722a48818` |
| Length | 55.77 s, 30 frames per second (1,673 frames) |
| Codec and frame | HEVC, 1596x898 |
| Audio | none |
| Scale and look | 1 CSS px per video px, Light appearance |

### 33.mp4

| | |
|---|---|
| URL | <http://185.189.58.147:9284/33.mp4> (not committed) |
| sha256 | `ac310032a6fa31de357f8ffdcf76ed181ecbd42e13f4a6ad52dee270e166cda2` |
| Length | 71.30 s, 30 frames per second (2,139 frames) |
| Codec and frame | HEVC, 3400x1300 |
| Audio | none |
| Scale and look | 1 CSS px per video px, Light appearance |

### 65.mp4

| | |
|---|---|
| URL | <http://185.189.58.147:9284/65.mp4> (not committed) |
| sha256 | `b7427fc2d60228a78da1dd94764d72d4fd79ca90918c26cab6381aa15227748c` |
| Length | 55.43 s, 30 frames per second (1,663 frames) |
| Codec and frame | HEVC, 3400x1300 |
| Audio | none |
| Scale and look | 1 CSS px per video px, Light appearance |

## Reading the stills

- Each still is one frame saved as PNG with no scaling and no lossy step. A `-crop` still is a rectangle of a frame, pixel for pixel.
- A name is `<video>-<mmss>[-<ff>]-<slug>`. `<video>` is 4, 33 or 65, `<mmss>` the frame's time as minutes and seconds (`0109` is 1:09) and `<ff>` its frame number (00-29) within that second, left out for frame 00.
- Positions and sizes are in frame pixels.
- **Scale:** the left rail's right border is at x 52 in all three recordings, so the rail is 53px wide, the known CSS width ([toolbar README, "Rail"](../openmarket-toolbar/README.md#rail-and-buttons)). All three are therefore at CSS scale 1: **every px below is both a frame px and a CSS px**, including in the 3400px wide recordings (a wide window, not a high density screen).
- The videos are lossy (HEVC, colour at half resolution) and carry no colour tags; the stills read them as BT.601. Every colour here is **video-derived** and expected to be a few levels off; thin lines and small text read paler or duller than they are. Sizes are good to about 1px.

## Cutting them again

```sh
timeout 900 bash docs/spikes/openmarket-measure/probes/cut-stills.sh [4.mp4] [33.mp4] [65.mp4] [output folder]
```

The list of frames is in [`probes/cut-stills.sh`](probes/cut-stills.sh). Each recording is a path or a URL; with no arguments the three URLs above are downloaded and the stills written into `stills/`. Every recording is checked against its sha256 before anything is cut. Byte-for-byte equal files need the same ffmpeg build.

## Measurements

"Tokens" is [`tokens.md`](../openmarket-theme/tokens.md). It has no Measure section and records the dark appearance, so most rows have no value there.

### Box, lines and points

| Part | Measured | Read from | Tokens |
|---|---|---|---|
| Up fill | `#ebf7f5` over white: the up colour `#089981` at 8% | [65-0054](stills/65-0054-finished-up.png) | none there |
| Down fill | `#fdefef` over white: the down colour `#f23645` at 8% | [33-0020](stills/33-0020-axis-band.png) | none there |
| Fill extent | From start price to end price; in time from half a bar before the first point to half a bar after the second, so both end bars are wholly inside. No outline | [65-0054](stills/65-0054-finished-up.png) | none there |
| Dashed start line | Horizontal at the start price across the whole fill width; 1px; dash 3px, gap 3px; neutral grey, about `#909090` (reads `#848484` to `#b8b8b8`). It stays grey for up and down | [65-0054 start](stills/65-0054-start-point-crop.png), [4-0055-15](stills/4-0055-15-down-leftwards.png) | none there (dark crosshair is `#797979`) |
| End line | Vertical at the end point's bar centre, from the start price to the end price; about 1.5px; the direction colour | [65-0054 end](stills/65-0054-end-point-crop.png), [33-0020 label](stills/33-0020-label-down-crop.png) | none there |
| Start ring | At the start point (bar centre): 8px across, 2px grey stroke (about `#888888`), 4px white centre | [65-0054 start](stills/65-0054-start-point-crop.png) | none there |
| End dot | At the end point: filled, about 7px across, the direction colour (up reads `#029c83`, down `#ff3041`), with a white outline of about 1px that cuts the end line just short of it | [65-0054 end](stills/65-0054-end-point-crop.png), [33-0020 label](stills/33-0020-label-down-crop.png) | none there |
| Outside the measure | Candles, volume bars and indicator lines outside the measured time range are drawn at about 40% strength (`#089981` reads `#a1d9cf`, down candles `#fbb2b7`); inside it they are full strength | [65-0054](stills/65-0054-finished-up.png) | none there |

### Label card

| Part | Measured | Read from | Tokens |
|---|---|---|---|
| Size | 48px high; width is the wider line plus about 22px (172px for "67 bars · 2d 19h · Vol 31.16K") | [65-0054 label](stills/65-0054-label-up-crop.png) | none there |
| Box | White, 1px very light border (about `#e5e5e5`), radius 6px | [65-0054 label](stills/65-0054-label-up-crop.png) | radius matches `--radius-sm` 6px |
| Shadow | Soft and mostly below: fades out about 14px below, 12px to the sides, 8px above (about `0 4px 12px rgba(0,0,0,.15)`, estimated) | [33-0020 label](stills/33-0020-label-down-crop.png) | offset and blur of `--mode-floating-shadow` `0 4px 12px`, lighter here |
| Padding | 10px left and right inside the border; line 1's capitals start 11px below the top edge, line 2's baseline is 10px above the bottom edge; line centres 19px apart | [65-0054 label](stills/65-0054-label-up-crop.png) | none there |
| Gap | 11px from the box's edge on the end point's side (14px from the point's centre with narrow bars, 16-17px with wide ones); vertically centred on the end point | [4-0005-09](stills/4-0005-09-move-cursor.png), [65-0054 label](stills/65-0054-label-up-crop.png) | none there |
| Font | Inter (the text widths match it) | [65-0054 label](stills/65-0054-label-up-crop.png) | app sheets use `Inter` |
| Line 1, change | 14px bold, direction colour (up reads about `#087856`, down `#a73b4b`) | [65-0054 label](stills/65-0054-label-up-crop.png), [33-0020 label](stills/33-0020-label-down-crop.png) | none there |
| Line 1, percent | 12px medium, the direction colour drawn lighter (up about `#487a70`, down `#b95a68`); about 8px after the change | [65-0054 label](stills/65-0054-label-up-crop.png), [33-0020 label](stills/33-0020-label-down-crop.png) | none there |
| Line 2 | 12px regular, grey `#707070` | [65-0054 label](stills/65-0054-label-up-crop.png), [33-0020 label](stills/33-0020-label-down-crop.png) | none there |
| Separator | A middle dot with a space each side: `74 bars · 3d 2h · Vol 27.93K` | [65-0054 label](stills/65-0054-label-up-crop.png), [33-0020 label](stills/33-0020-label-down-crop.png) | none there |
| Zero measure | Change `0.00` dark grey (`#737373`), percent `0.00%` lighter grey (`#888888`), line 2 as usual, and a grey dot (`#767676`) for the point | [4-0004-06](stills/4-0004-06-label-zero-crop.png) | none there |

### Axis chips and bands

| Part | Measured | Read from | Tokens |
|---|---|---|---|
| Price axis band | The whole axis column between the start and end prices, the direction colour at 8% (as the box fill) | [33-0020](stills/33-0020-price-axis-crop.png), [65-0054](stills/65-0054-price-axis-crop.png) | none there |
| Price chips | One at the start price and one at the end price: 78 x 18px (the axis column's width), radius 4px, fill the direction colour at about 20%, 1px border at about 40%, text 11px semibold in a dark shade of it (up about `#166a5a`, down `#8c1e32`), 9px from the chip's left edge | [33-0020](stills/33-0020-price-axis-crop.png), [65-0054](stills/65-0054-price-axis-crop.png) | none there (scale labels are drawn by script) |
| Time axis band | The axis row's full height (30px) from the start bar's centre to the end bar's centre (not the fill's half bars), the direction colour at 8% | [33-0020](stills/33-0020-time-axis-band-crop.png), [65-0054](stills/65-0054-time-axis-band-crop.png) | none there |
| Time chips | Centred under each point: 22px high, 9px padding, radius 4px, width to the text; same fill, border and text as the price chips | [65-0054](stills/65-0054-time-axis-band-crop.png) | none there |
| Overlaps | The crosshair's black chips draw over the measure's chips | [33-0020](stills/33-0020-time-axis-band-crop.png), [4-0017-15](stills/4-0017-15-press-on-start-point.png) | none there |

### Cursors

| Where | Shape | Read from | Tokens |
|---|---|---|---|
| Rail button | Pointing hand | [4-0003](stills/4-0003-measure-tooltip-crop.png) | none there |
| Chart outside the measure, and while placing | Cross, about 30px, white with a grey outline; the chart's dashed crosshair and black chips follow it as usual | [4-0017](stills/4-0017-cross-by-start-point-crop.png), [4-0004-19](stills/4-0004-19-placing-box-following.png) | none there |
| Over the box, and on either point | Four arrowheads (move), about 24px, white with a dark outline | [4-0005-09](stills/4-0005-09-move-cursor-crop.png), [4-0017-15](stills/4-0017-15-press-on-start-point.png) | none there |

## Behaviour

### Placing

- The rail button's tooltip reads "Measure (Shift+drag on chart)" with `Shift` and `Left Click` chips ([4-0003](stills/4-0003-measure-tooltip.png)). The recordings place the measure from the rail; Shift+drag itself is not shown.
- The armed button is filled dark. The first point is set on the chart: a grey dot, the dashed time line and a "0 bars" label, with no box and no measure chips, and the rest of the chart fades ([4-0004-06](stills/4-0004-06-placing-first-point.png)).
- The box and label follow the pointer, a few frames behind it ([4-0004-19](stills/4-0004-19-placing-box-following.png)), until the second point is set.
- **Click-move-click or drag:** a video does not show the mouse button, so these frames cannot tell whether it was held between the two points.
- After the second point the rail returns to the cursor ([4-0005-09](stills/4-0005-09-move-cursor.png)).

### After placing

- The box, lines, points, label, axis chips, bands and fading all stay, also while the pointer is elsewhere ([65-0054](stills/65-0054-finished-up.png), [65-0009-15](stills/65-0009-15-finished-down.png)).
- **Move:** a press inside the box drags the whole measure. The bar count and price change stay the same; the percent and volume are worked out again for the new place ([4-0005-09](stills/4-0005-09-move-cursor.png) `+5.88%`, [4-0006-15](stills/4-0006-15-label-flipped-at-right-edge.png) `+5.77%`).
- **Reshape:** a press on either point drags that point alone, the start ([4-0017-15](stills/4-0017-15-press-on-start-point.png)) or the end ([4-0010-15](stills/4-0010-15-end-point-drag.png)). Time snaps to bars; price follows the pointer (magnet off).
- **Colour flip:** as soon as the end price crosses the start price, the fill, end line, end dot, label text, chips and bands change colour, from one frame to the next ([65-0008-12](stills/65-0008-12-flip-before.png), [65-0008-13](stills/65-0008-13-flip-after.png)). The ring and dashed line stay grey.
- **Direction:** a measure may be drawn leftwards. The change is always end price minus start price, the percent is of the start price, and the bar count and time are never negative ([4-0055-15](stills/4-0055-15-down-leftwards.png), [4-0045](stills/4-0045-up-leftwards.png)).
- **Removal:** in 33.mp4 (1:09) and 65.mp4 (about 0:54) the measure and the fading vanish from one frame to the next while the pointer is on empty chart ([33-0109-01](stills/33-0109-01-before-cleared.png), [33-0109-02](stills/33-0109-02-cleared.png)). No button or menu is used, so it was a press on the chart or a key; the video cannot say which.

### Label position

- Right of the end point when the measure runs rightwards ([4-0005-09](stills/4-0005-09-move-cursor.png)); left of it when drawn leftwards ([4-0055-15](stills/4-0055-15-down-leftwards.png)).
- A rightward measure whose card would not fit before the price axis puts it on the left of the whole box, the same 11px from the box's edge, still level with the end point ([4-0006-15](stills/4-0006-15-label-flipped-at-right-edge.png)).

### Number formats

| Value | Format | Examples |
|---|---|---|
| Change | Sign, thousands separators, 2 decimals; zero has no sign | `+2,778.98`, `-3,052.71`, `0.00` |
| Percent | Sign, 2 decimals, no brackets (unlike the legend); zero has no sign | `+5.85%`, `-6.16%`, `0.00%` |
| Bars | Whole number | `0 bars`, `100 bars` |
| Elapsed time | Always two units: hours and minutes under a day, days and hours from a day; left out at 0 bars | `5h 0m`, `16h 0m`, `1d 7h`, `2d 0h` |
| Volume | Whole number under a thousand; `K` with 2 decimals | `Vol 253`, `Vol 897`, `Vol 4.88K` |
| Price chips | 2 decimals, no thousands separators | `46470.93` |
| Time chips | Day, date, year and time, without the crosshair chip's "ago" line | `Thu, 31 Dec 2026 02:00` |

### Not shown in the recordings

- A measure with bars but no price change (the only zero is the first point, at 0 bars).
- Shift+drag placement, and whether a second point can be set by releasing a drag.
- Which input removes a measure; Escape, the Delete key, the rail's Delete and its Remove menu.
- A second measure while one is on the chart.
- Selecting, hover highlight or a settings toolbar (none appears on hover or drag).
- A press on the label or on the dashed line outside the box.
- The label near the top or bottom edge, or a leftward measure near the left edge.
- "1 bar", volume in millions, times of ten days or more.
- Pan, zoom, timeframe or symbol change and reload with a measure on the chart.
- The Dark appearance and phone or touch input.

## Stills

| Still | Shows |
|---|---|
| [4-0003-measure-tooltip](stills/4-0003-measure-tooltip.png) | Rail button hovered, tooltip with key chips |
| [4-0003-measure-tooltip-crop](stills/4-0003-measure-tooltip-crop.png) | Detail: tooltip and hand cursor |
| [4-0004-06-placing-first-point](stills/4-0004-06-placing-first-point.png) | First point down: zero measure |
| [4-0004-06-label-zero-crop](stills/4-0004-06-label-zero-crop.png) | Detail: zero label |
| [4-0004-19-placing-box-following](stills/4-0004-19-placing-box-following.png) | Being placed, box following the pointer |
| [4-0005-09-move-cursor](stills/4-0005-09-move-cursor.png) | Finished up measure, move cursor over the box, label right |
| [4-0005-09-move-cursor-crop](stills/4-0005-09-move-cursor-crop.png) | Detail: move cursor |
| [4-0006-15-label-flipped-at-right-edge](stills/4-0006-15-label-flipped-at-right-edge.png) | Near the right edge, label flipped to the left of the box |
| [4-0010-15-end-point-drag](stills/4-0010-15-end-point-drag.png) | End point being dragged |
| [4-0017-cross-by-start-point](stills/4-0017-cross-by-start-point.png) | Cross cursor just outside the start point |
| [4-0017-cross-by-start-point-crop](stills/4-0017-cross-by-start-point-crop.png) | Detail: cross cursor |
| [4-0017-15-press-on-start-point](stills/4-0017-15-press-on-start-point.png) | Move cursor on the start point as its drag begins |
| [4-0045-up-leftwards](stills/4-0045-up-leftwards.png) | Up measure drawn leftwards, label left |
| [4-0055-15-down-leftwards](stills/4-0055-15-down-leftwards.png) | Finished down measure drawn leftwards, pointer gone |
| [33-0020-axis-band](stills/33-0020-axis-band.png) | Down measure with price and time chips and bands |
| [33-0020-label-down-crop](stills/33-0020-label-down-crop.png) | Detail: down label and end dot |
| [33-0020-price-axis-crop](stills/33-0020-price-axis-crop.png) | Detail: price chips and band, down |
| [33-0020-time-axis-band-crop](stills/33-0020-time-axis-band-crop.png) | Detail: time band, down (the start chip is under the crosshair's) |
| [33-0109-01-before-cleared](stills/33-0109-01-before-cleared.png) | Last frame with the measure |
| [33-0109-02-cleared](stills/33-0109-02-cleared.png) | Next frame, measure gone |
| [65-0008-12-flip-before](stills/65-0008-12-flip-before.png) | End just above the start price: up |
| [65-0008-13-flip-after](stills/65-0008-13-flip-after.png) | Next frame, end below the start price: down |
| [65-0009-15-finished-down](stills/65-0009-15-finished-down.png) | Finished down measure drawn rightwards |
| [65-0054-finished-up](stills/65-0054-finished-up.png) | Finished up measure, pointer away |
| [65-0054-label-up-crop](stills/65-0054-label-up-crop.png) | Detail: up label |
| [65-0054-start-point-crop](stills/65-0054-start-point-crop.png) | Detail: start ring and dashed line |
| [65-0054-end-point-crop](stills/65-0054-end-point-crop.png) | Detail: end dot and end line |
| [65-0054-price-axis-crop](stills/65-0054-price-axis-crop.png) | Detail: price chips and band, up |
| [65-0054-time-axis-band-crop](stills/65-0054-time-axis-band-crop.png) | Detail: time chips and band, up |
