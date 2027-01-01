# FerroChart as a chart engine

What was learnt building the base of the adapter in `client/src/engine/ferrochart/` on `@ferrochart/core` 0.9.0
(#877), and how the rest was to be built. The adapter now has every entry of the chart inventory and runs the app on
`/webgl3`; what it does is in [its README](../../../client/src/engine/ferrochart/README.md).

| Here | What it is |
|---|---|
| `probe.mjs` | The real WASM in Node: `node docs/spikes/ferrochart/probe.mjs`; output in `evidence/probe-output.txt` |
| `browser/` | The adapter under the shared overlay in headless Chromium: `node docs/spikes/ferrochart/browser/run.mjs`; it writes `evidence/adapter-in-chromium.png` and prints `evidence/browser-output.json`. With `looks` it draws section 6's comparison |

![The adapter in Chromium: candles, a second pane, an overlay price line, a series title and a set crosshair](evidence/adapter-in-chromium.png)

## 1. Running the real WASM in tests

`testing/ferroDom.ts` in the adapter folder, on top of the kit's `chartDom.ts`:

- `initSync` with the `.wasm` read from `node_modules`.
- A WebGL2 context that answers without drawing. wgpu needs it to be `instanceof WebGL2RenderingContext` and to give a
  WebGL 2 version string and plausible limits (a uniform block of 16 KiB or more, an offset alignment of 256).
- `window` in FerroChart is `globalThis` only if that is `instanceof Window`, which the emulator's is not.
- Small animation frame ids. FerroChart keeps one in 32 bits; the fake timers' ids do not fit, `cancelAnimationFrame`
  then misses, and a destroyed chart's frame still runs and throws.
- A `getBoundingClientRect` for the canvas, as nothing is laid out. FerroChart sizes itself from it.
- Pointer events need `offsetX` and `offsetY`, which happy-dom does not give and FerroChart's click reads.

The layout, scales, data, events and errors are then the real ones. **The stub cannot show:**

- any pixel: what is drawn, in which colour, or whether a screenshot is blank;
- any text FerroChart writes itself (axis labels, last value labels, its price lines' titles). It rasterises text
  inside the WASM and never asks for a 2D context. The harness hears only the text on 2D canvases (the shared overlay)
  and the text the adapter's own layers hand FerroChart;
- WebGPU, real layout and resizing.

The browser run covers the first and last in part: Chromium with SwiftShader, WebGL2 only. WebGPU was not run.

**A production build needs `init()`.** The package wraps `FerroChart.create` to load the WASM, but says in its
`package.json` that it has no side effects, so a Vite build drops the wrapper and `create` fails. The adapter calls
`init()` itself. Tests cannot see this by themselves (they load the WASM first); a unit test watches for the call.

## 2. Calls made before FerroChart is ready

`createChart` returns at once. Every call that changes the chart is queued and applied in order when FerroChart is
there. The adapter holds its own options and data, so what it answers before the first frame is:

| Call | Answer |
|---|---|
| `data`, `dataByIndex`, `timeToIndex`, series / chart / pane options, `priceFormatter`, `getPane`, `panes` | The adapter's own, final |
| `timeScale().getVisibleLogicalRange()` / `getVisibleRange()` | A range set outright (`setVisibleLogicalRange`, `setVisibleRange`, `fitContent`) until data or spacing changes it; else null |
| `timeScale().options()` | The options as given |
| `priceScale().getVisibleRange()` | A range set outright; else null |
| `priceScale().options()` | As given |
| `priceToCoordinate`, `coordinateToPrice`, `timeToCoordinate`, `logicalToCoordinate`, `coordinateToLogical`, `coordinateToTime` | null |
| `timeScale().width()` / `height()`, `priceScale().width()`, `paneSize` | 0 |
| `takeScreenshot` | A blank canvas of the size the chart was given |
| `subscribe*` | Held by the adapter; nothing is lost |

**No answer is possible before the first frame** for a coordinate, a fitted price range, an axis width, or the range
the chart opens on: they depend on the plot's size and on how wide FerroChart draws its axis labels. lightweight-charts
answers these at once, so a caller that reads them straight after `setData` on a new chart gets null here. FerroChart
itself answers nonsense there (a visible range past the data), which the adapter hides.

After the first frame the answers follow each call at once: the adapter fits the price scales and places prices itself
(section 5).

## 3. Pane and axis rectangles

FerroChart reports none. A layer plugin is given the rectangle it draws in on every frame: one layer per pane records
the pane's, one chart-wide layer records the area of all panes. The price axis is the canvas width less that area, the
time axis the height less it. Both are the room the adapter keeps for its own axes (`padding`, section 4): the
chart-wide layer is given the whole canvas, of which that room is not the plot. That layer is also how the adapter hears
of a frame (through a microtask, as FerroChart must not be called while it builds one). `surface.ts` gives these to the
shared overlay.

## 4. Entries FerroChart has no equivalent for

"Own layer" is FerroChart's layer plugin (drawn into its canvas, clipped to the plot). "Own canvas" is a 2D canvas over
it, as the shared overlay uses.

| `API.md` entry | FerroChart gives | How it is built |
|---|---|---|
| Several price scales in a pane, `priceScaleId`, `priceScale(id, paneIndex)` | One scale per pane (an indicator's volume scale aside) | **Built** (section 5): the adapter holds every scale and gives FerroChart the other scales' values mapped onto the right one. A pane of its own (what FerroChart's compatibility layer does) is not the same chart |
| `autoscaleInfoProvider`, a primitive's `autoscaleInfo` | `applyPriceScaleOptions({ range })` only | **Built** (section 5): the adapter fits every scale itself and always gives FerroChart a range. What a primitive asks reaches the fit through the shared overlay's provider |
| `localization.timeFormatter`, `timeScale.tickMarkFormatter`, price formatters | No formatter hooks; a precision per series | **Built** (#891, `axes.ts`): FerroChart's axes are off, `padding` keeps their room, and the adapter writes the time axis, each pane's right price axis, the last values and the crosshair's labels on its own canvas with our engine's ticks and drawing. `takeScreenshot` includes it. The left price axis is not built |
| `setCrosshairPosition` at a price | Only a time, through a sync message | **Built**: both lines on own layers, their labels on the axes |
| `lineType` Curved | Straight and step lines | **Built** (#892, section 6): a curve as `polyline`s on the adapter's layer, with FerroChart's line and, for area and baseline, its fills off |
| `pointMarkersVisible` / `pointMarkersRadius` | A `points` series kind, with no radius | **Built** (#892): circles on the adapter's layer, not a `points` series, which could not take the radius |
| `crosshairMarkerVisible` | `crosshairStyle.dot`, one for the chart, on the first series | **Built** (#892): dots on the adapter's layer at the crosshair's bar, redrawn when the pointer moves to another bar |
| Series `title` | Nothing | **Built**: text on an own layer beside the series' last value label, at the plot's right edge |
| `lastValueVisible` | A label in a precision only, on the one scale | **Built** (#891): FerroChart's is off; the adapter labels each series at the height its own scale gives it, in its own format |
| Wick and border colours, per bar colours | `theme.upWick` / `downWick` for the whole chart; no borders; per point colours on histograms only | **Built** (#892): where FerroChart cannot draw a candle, bar or line series' look, the adapter draws all of its candles, bars or line. The theme is left alone, as one wick colour cannot serve several series |
| `priceLineColor` / `priceLineWidth` / `priceLineStyle` (the last value line) | `priceLineVisible` only, and a price line whose prices would have to be sent again on every pan of another scale | **Built** (#892): FerroChart's is always off and no price line is made; the adapter draws the line on its layer, in the nearest of FerroChart's dashes |
| `takeScreenshot` as a sync call | Only async `toBlob` / `toImageBitmap` | **Built**: the canvas is copied to a new one. A WebGL2 context keeps its picture only if made to, so the adapter makes the context first with `preserveDrawingBuffer` (without it Chromium gave one colour). The overlay's drawings are not in it. The WebGPU path is not verified |
| Series `visible` | Nothing | **Built**: gaps (`NaN`) for a hidden series, so that its times stay and it leaves the fit |

FerroChart's own price lines have `price`, `color`, `lineWidth`, `lineStyle`, `title` and `axisLabelVisible`, but no
`lineVisible`, `axisLabelColor` or `axisLabelTextColor`: price lines are the overlay's.

Options kept and read back but not drawn: the pane separator colours, separate vertical grid and crosshair colours,
crosshair line width and style, `kineticScroll` and single gestures of `handleScroll` / `handleScale` over the plot (pan
and zoom are each one switch). `layout.fontFamily` reaches the adapter's axes, not the text FerroChart draws on its
layers. The shared checks for options only read most of these back, so passing them says no more.

## 5. Price scales (#890)

`scales.ts` keeps a pane's scales by id, each one our engine's own `PriceScale` (so margins, modes and the fit are those
of `webgl/model/priceScale.ts`). FerroChart's one scale is the right one, and is always given a range: left to fit, the
mapped values of another scale would widen it. A series on another scale is given to FerroChart as the right scale's
prices at the heights its own scale puts them, and is sent again whole whenever either scale comes out differently: after
a change of data or options at once, after a pan, zoom or resize with the next frame.

Found on the way, and where the build differs from the plan above:

- **Percent modes.** FerroChart measures percentages from each series' own first value in view, so a mapped series
  cannot be placed in them. With another scale in the pane, FerroChart's scale is a plain one in percentages and the
  adapter converts the right scale's series too (the adapter's axis writes the percentages either way). Alone, the percent
  modes are FerroChart's own. The first value is taken as FerroChart takes it: from the bar the plot's left edge is in the
  middle or right half of, or the next (lightweight-charts also counts a bar cut off on its right half).
- **Pane drag.** FerroChart moves a range it was given when the pane is dragged. The adapter gives its own back while the
  scale fits, as lightweight-charts leaves a fitted scale alone. An axis drag or wheel holds the scale, and the axis'
  double click fits it again.
- **Margins** must leave some height (`top + bottom < 1`); lightweight-charts also takes 1, which is cut to 0.999.
- **A pane with nothing on the right scale** has no price labels.
- **The price axis width** is that of its widest label, measured on each frame. A change of it moves the plot's edge, so
  until the bar spacing, right offset, chart size or number of bars changes, the axis only widens: shrinking it could
  bring back the value that widened it, and so on.
- **The mouse on the axes** is the adapter's (`axisInput.ts`): drags, double click and wheel as lightweight-charts
  answers them.
- **Inverted candles.** FerroChart colours candles by the values it is given, so up and down are swapped when just one
  of the two scales is inverted.

## 6. Series looks on the adapter's layer (#892)

`seriesLayers.ts` builds the commands, with the WebGL engine's paths, widths and colours. `node
docs/spikes/ferrochart/browser/run.mjs looks` draws lightweight-charts (left) beside the adapter (right):

![Curves, fills, markers, dots, candles, bars and last value lines, lightweight-charts beside the adapter](evidence/series-looks-in-chromium.png)

What FerroChart's layer commands do, found on the way:

- **A polygon is filled as a fan from its first point**, so it must be convex. A gradient is bands of one colour (4px
  tall, at most 64 to a fill, which wins on a fill over 256px), each made of one rectangle for the segments wholly past
  it and one shape for each segment that crosses it. Abutting polygons leave no seam.
- **A polyline's dashes start again on every segment**, which draws a dashed curve solid. The adapter cuts the dashes
  itself, as the WebGL engine does.
- **A polyline joins no segments**, which shows as beads along a curve. An opaque line gets a dot on its joins; a
  translucent one does not, as the dots would show darker than the line.
- **An `icon` circle** has `size` as its diameter, and its border inside that.
- A histogram's per bar colours stay FerroChart's, which draws the series colour instead once it merges bars far out.
- The adapter's candles and lines sit above FerroChart's series, so a FerroChart line added before such candles is drawn
  under them.
- **Cost.** With 200 bars in view a curved area is about 3,000 commands a frame, and with 2,000 bars about 6,000 to
  9,000 (random walk, 1200 by 600). Prices that jump far from bar to bar cross many bands: a sawtooth of that kind with
  2,000 bars in view took 56,000 to 78,000 commands and over half a second a frame under SwiftShader. A GPU was not
  measured.

## Shared checks

`conformance.test.ts` runs every entry of the chart inventory, those the overlay gives through the overlay. Not built,
and in no shared entry: the left price axis. Many checks for options only read them back; `seriesLayers.test.ts` and
`chart.test.ts` check what is drawn, and `engine.test.ts` what the overlay draws and hears over FerroChart.

## Other differences to know

- FerroChart tells no element per pane, as it draws them all in one canvas. The adapter lays an empty one over each
  pane's plot (`../adapter/paneElement.ts`), placed by the pane layer's rectangle, for the pane legends to line up to.
- FerroChart removes any pane but the last, its main pane included, so the adapter's pane 0 is removed like any other.
- FerroChart refuses a whole `setData` for one bar whose high or low does not hold its open and close. The adapter
  widens the bar it hands over; `data()` still gives the app's.
- A removed series' times stay on FerroChart's axis until a series is given its data again; the adapter does so.
- Colour names are refused; the adapter has the canvas turn them into a form FerroChart takes.
- `maxBarSpacing` is a creation option. A later one holds `barSpacing` set by a call, not the user's zoom.
- The attribution logo is FerroChart's own element (canvases of 320 by 160 and up), placed from the canvas' bottom;
  the adapter moves it up by the height of its time axis.
- A drag of a pane separator is FerroChart's own, so `getStretchFactor` asks FerroChart.

## Speed of `/webgl3`

`/webgl3` runs the app on the [FerroChart adapter](../../../client/src/engine/ferrochart/README.md). **On this machine
a light chart keeps up with the other test pages in most interactions, and a heavy chart is much slower than `/`:** in
its gestures, and above all in switching symbol or timeframe, which takes 3 to 4 times as long as on `/`. A light chart
is behind `/` in gestures too, and at CPU 4x its Bars change is the slowest of the four pages.

The `chart-perf` slices and method of [the WebGL engine's spike](../webgl-engine/README.md#method), with
`CHART_PERF_PATH=/webgl3` (raw results in `docs/evidence/chart-perf-webgl3-*/`):

```sh
CHART_PERF_PATH=/webgl3 CHART_PERF_ONLY=<slice> timeout 590 npm run -s e2e:capture -- chart-perf --slug chart-perf-webgl3-<name>
```

Times in milliseconds as **`/` / `/webgl` / `/webgl2` / `/webgl3`**. The first three are the runs of
[the Vela spike's table](../vela/README.md#speed-of-webgl2), made earlier on the same shared container (software
rendering, WebGL2 and no WebGPU; load average 4 to 5 during the `/webgl3` runs, up to 12 during theirs), so read only
the large differences.

| Chart, CPU | Interaction | frame p95 | longest task | settle median |
|---|---|---|---|---|
| light, 1x | pan | 17 / 100 / 67 / 50 | 0 / 147 / 94 / 60 | |
| light, 1x | drag a drawing | 17 / 50 / 64 / 33 | 0 / 70 / 126 / 62 | |
| light, 1x | symbol switch | | | 136 / 113 / 73 / 98 |
| light, 4x | pan | 50 / 100 / 133 / 100 | 70 / 121 / 217 / 99 | |
| light, 4x | symbol switch | | | 122 / 235 / 524 / 487 |
| light, 4x | Bars change | | | 482 / 870 / 1522 / 1973 |
| heavy, 1x | pan | 33 / 50 / 117 / 167 | 0 / 128 / 144 / 200 | |
| heavy, 1x | zoom | 17 / 50 / 195 / 167 | 0 / 69 / 385 / 205 | |
| heavy, 1x | crosshair | 17 / 67 / 107 / 100 | 52 / 94 / 146 / 104 | |
| heavy, 1x | drag a drawing | 17 / 50 / 226 / 144 | 0 / 83 / 270 / 171 | |
| heavy, 1x | symbol switch | | | 682 / 1245 / 460 / 2575 |
| heavy, 4x | pan | 120 / 317 / 734 / 608 | 143 / 391 / 744 / 485 | |
| heavy, 4x | drag a drawing | 117 / 183 / 433 / 437 | 135 / 252 / 399 / 514 | |
| heavy, 4x | symbol switch | | | 3501 / 3513 / 2582 / 12368 |

The CPU profiles of the heavy chart (`chart-perf-attribution-desktop.txt` in those folders) put little of the time in
the app's own code. Much of it is in crossing into FerroChart (`decode` and the property writes of
`ferrochart_wasm.js`, as series data and layer commands are handed over), then in the overlay walking the main series'
bars (`overlayCustomSeries.ts`). Those are where to look first if the page is to be made faster. The download of the
WASM on first load is not measured by these runs, and the server does not gzip it.
