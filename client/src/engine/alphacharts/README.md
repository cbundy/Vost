# alphacharts adapter

A `ChartEngine` on [alphacharts](https://github.com/alphabench/alphacharts) (`@alphacharts/core`, MIT, pinned to 0.1.3),
which the app loads for `/webgl4` (`lib/chartEngine.ts`). `index.ts` exports `alphaEngine`: the adapter under the
[shared overlay](../adapter/README.md#the-overlay), which draws what alphacharts has none of.

- alphacharts is downloaded by that page alone, and the build fails if the package lands in the main download
  (`scripts/build/keepOutOfEntry.ts`).
- It draws with WebGL, or else on a 2D canvas. A browser with neither is refused: `alphaSupported` (`support.ts`) is
  asked before the app renders, and the page then says what it needs and links to `/`.

How it was built, why, and the [speed of `/webgl4`](../../../../docs/spikes/alphacharts/README.md#speed-of-webgl4) are in
[the spike](../../../../docs/spikes/alphacharts/README.md).

## What is covered

`conformance.test.ts` checks every entry of [`../webgl/API.md`](../webgl/API.md): those its "Overlay" column marks
through the overlay, the others on the adapter. `engine.test.ts` checks what the overlay draws and hears over
alphacharts. Both run the real library on its Canvas2D renderer in an emulated page (`testing/alphaDom.ts`), so neither
sees a pixel, and WebGL is not run there.

"Native" is alphacharts itself, "adapter" what the code here builds on it (series types registered with alphacharts,
its plugins and primitives).

| Section | Native | Built by the adapter | Through the shared overlay |
|---|---|---|---|
| Module | the drawing of bars and histograms | `createChart`, the series definitions, `customSeriesDefaultOptions` (the library's own value), `ColorType.Solid`, `LineStyle`, `LineType`, `CrosshairMode`, `MismatchDirection`, `PriceScaleMode`; the drawing of candles, lines, areas and baselines | `createSeriesMarkers` (the library's plugin, on the overlay's series primitives) |
| Chart | adding and removing series, the events, `takeScreenshot`'s canvases | panes (`addPane`, `removePane`, `panes`, `paneSize`), `priceScale(id, paneIndex)`, `options`, the subscriptions' params, `setCrosshairPosition`, `clearCrosshairPosition`, `remove` | `addCustomSeries` |
| Chart options | `autoSize`, background, text colour, size and font, grid, crosshair, `handleScroll` / `handleScale`, `localization` | the time formatters, each as lightweight-charts would write the other | none |
| Time scale | the visible range, pan and zoom, `fitContent`, the time formatter's place | logical indices, coordinates and times, the subscriptions | none |
| Price scale | the left and right axes, modes and margins | reading and setting a range, each pane's own scales | none |
| Series | drawing `setData` and `update`, coordinates | data, whitespace, formatter, options, subscriptions, `priceScale`, `getPane` | `createPriceLine`, `removePriceLine`, a price line's `applyOptions`, `attachPrimitive`, `detachPrimitive`, markers' `setMarkers` |
| Series options | `priceScaleId`, `priceFormat`, `visible`, `base`, `lastValueVisible`, `title`, histogram and bar colours | candle borders and wicks, line style and curves, point markers, baseline, price lines at the last value, crosshair dots, `autoscaleInfoProvider` | those of custom series (`chartType`, `neutralColor`, `footprintOwns`, `tpoHidden`) |
| Pane | `setStretchFactor`, separator drag | `paneIndex`, `getHeight`, `getStretchFactor`, `getHTMLElement` (a box over the pane, as alphacharts has one element) | none |
| What a primitive is given and asked for | none | none | every entry |

A member outside the inventory that is not done (`swapPanes`, `horzBehaviour`, `subscribeDblClick`, `scrollPosition`,
`scrollToPosition`, `resetTimeScale`, `subscribeSizeChange`) throws
`... is not implemented yet in the alphacharts adapter`.

## Where it differs from lightweight-charts

- Credit: the Alphabench brand mark is at the bottom-left of the chart, as the library shows it, and
  `layout.attributionLogo` does not touch it.
- One colour each: the grid takes the horizontal grid's colour, every border the price axis', and the crosshair the
  vertical line's colour, style and width. `vertLine.labelVisible` is not applied, and the panes' separators have no
  hover colour.
- `handleScroll` and `handleScale` are coarser: any scroll input on turns panning on, and the wheel or pinch turns
  zooming and axis dragging on.
- `minBarSpacing`, `fixLeftEdge`, `fixRightEdge` and `shiftVisibleRangeOnNewBar` are not applied, and a visible range
  set on a chart that is not on screen is lost.
- Margins that an `autoscaleInfoProvider` returns are not applied.
- The line, area and baseline series break at their own whitespace; lightweight-charts joins over it.
- A bar whose high or low does not hold its open and close is widened as drawn.
- alphacharts takes `#hex` and `rgb()` colours only, so the adapter has the canvas turn others into these.

What the overlay brings with it (more in [its README](../adapter/README.md#the-overlay)):

- Everything it draws (the main series, drawings, markers, price lines) lies over alphacharts' canvases: over the
  crosshair, the further series and a primitive's `bottom` views included.
- `takeScreenshot`, and so the app's chart snapshot, has alphacharts' canvases and none of the overlay's: **no main
  series and no drawings**.
- The main series has no last value label or price line.
- Its axis labels (price lines, drawings, the bar countdown) are drawn over alphacharts', and neither moves for the
  other.

## Inside alphacharts

The adapter reads a few things that are not in alphacharts' public API, which is why the version is pinned; they are
named in [the spike](../../../../docs/spikes/alphacharts/README.md#what-it-takes-from-inside-alphacharts).
