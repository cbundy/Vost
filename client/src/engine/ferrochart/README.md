# FerroChart adapter

A `ChartEngine` on [FerroChart](https://ferrochart.com) (`@ferrochart/core`, MIT or Apache-2.0, pinned to 0.9.0), which
the app loads for `/webgl3` (`lib/chartEngine.ts`). `index.ts` exports `ferroEngine`: the adapter under the
[shared overlay](../adapter/README.md#the-overlay), which draws what FerroChart has none of.

- FerroChart and its WASM (3.0 MB, 1.2 MB gzipped) are downloaded by that page alone, and the build fails if the package
  lands in the main download (`scripts/build/keepOutOfEntry.ts`).
- It draws with WebGPU, or else WebGL2. A browser with neither is refused: `ferroSupported` (`support.ts`) is asked
  before the app renders, and the page then says what it needs and links to `/`.

How it was built, why, and the speed of `/webgl3` are in [the spike](../../../../docs/spikes/ferrochart/README.md).

## What is covered

`conformance.test.ts` checks every entry of [`../webgl/API.md`](../webgl/API.md): those its "Overlay" column marks
through the overlay, the others on the adapter. `engine.test.ts` checks what the overlay draws and hears over
FerroChart. Both run the real WASM on a WebGL2 context that draws nothing (`testing/ferroDom.ts`), so neither sees a
pixel, and WebGPU is not run.

"Native" is FerroChart itself, "adapter" what the code here builds on it (on FerroChart's layers or a canvas of its
own).

| Section | Native | Built by the adapter | Through the shared overlay |
|---|---|---|---|
| Module | the drawing of the six series kinds | `createChart`, the series definitions, `customSeriesDefaultOptions` (the library's own value), `ColorType.Solid`, `LineStyle`, `LineType` (Curved), `CrosshairMode`, `MismatchDirection`, `PriceScaleMode` | `createSeriesMarkers` (the library's plugin, on the overlay's series primitives) |
| Chart | adding and removing series and panes, crosshair and click events, `remove` | `paneSize`, `priceScale(id, paneIndex)`, `options`, `takeScreenshot`, the subscriptions' params, `setCrosshairPosition`, `clearCrosshairPosition` | `addCustomSeries` |
| Chart options | `autoSize`, background, text colour and size, grid, crosshair mode and colours, `handleScroll` / `handleScale` over the plot | the axes with their borders, fonts, formatters and locale; `handleScale` over the axes | none |
| Time scale | the visible range, bar spacing, right offset, pan and zoom | coordinates, times and indices, the subscriptions, the axis' marks and labels | none |
| Price scale | the right scale's range | every entry: each scale's fit, modes and margins, further scales mapped onto the right one, the axis | none |
| Series | drawing `setData` and `update` | data, coordinates, formatter, options, subscriptions, `priceScale`, `getPane` | `createPriceLine`, `removePriceLine`, a price line's `applyOptions`, `attachPrimitive`, `detachPrimitive`, markers' `setMarkers` |
| Series options | colours, line width and style, histogram columns and their per-bar colours | `priceScaleId`, `priceFormat`, `autoscaleInfoProvider`, `visible`, `base`, candle borders and wicks, per-bar colours of candles, bars and lines, curves, point markers, last values, titles, price lines, crosshair dots | those of custom series (`chartType`, `neutralColor`, `footprintOwns`, `tpoHidden`) |
| Pane | `setStretchFactor`, `getStretchFactor`, separator drag | `paneIndex`, `getHeight`, `getHTMLElement` (a box over the pane, as FerroChart has one canvas) | none |
| What a primitive is given and asked for | none | none | every entry |

A member outside the inventory that is not done (`swapPanes`, `horzBehaviour`, `subscribeDblClick`,
`scrollToPosition`, `resetTimeScale`, `subscribeSizeChange`) throws
`... is not implemented yet in the FerroChart adapter`.

## Where it differs from lightweight-charts

- Credit: FerroChart's logo, linking to its site, is at the bottom-left of the lowest pane (on charts of 320 by 160 and
  up), and `layout.attributionLogo` does not touch it. The adapter moves it up off its time axis.
- Left price scale: there is no left axis. A series on `left` is fitted to a scale of its own without one.
- Price scales: FerroChart has one, the right one. A series on another is handed over as the right scale's prices at
  the heights its own scale puts them, and again whole whenever either scale changes. In the percent modes with another
  scale in the pane, values are measured from the bar the plot's left edge is in the middle of. Margins must leave some
  height. A pane with nothing on the right scale has no price labels. The axis only widens until the bars in view
  change in number or the chart is zoomed, panned or resized.
- Text: FerroChart rasterises its own text inside the WASM, so series titles are not in `layout.fontFamily` and no text
  of theirs can be read from the page. The axes are the adapter's, on a 2D canvas.
- Kept and read back but not drawn: the pane separator colours, separate colours for the vertical grid and crosshair
  lines, the crosshair's width and style (dashed), `kineticScroll`. Pan and zoom over the plot are one switch each.
- Price line dashes are the nearest of FerroChart's: solid, dashed or dotted.
- Further looks the adapter draws (candles with borders, curves) lie above FerroChart's own series, whatever the order
  they were added in. Zoomed far out, histogram columns are merged and lose their per-bar colours.
- Before the first frame (FerroChart is made asynchronously) coordinates, sizes and fitted ranges are null or 0.
- Interaction over the plot is FerroChart's: drags, the wheel, touch gestures and its cursor feel as its do.
- Colour names are turned into a form FerroChart takes. A bar whose high or low does not hold its open and close is
  widened as drawn.

What the overlay brings with it (more in [its README](../adapter/README.md#the-overlay)):

- Everything it draws (the main series, drawings, markers, price lines) lies over FerroChart's canvas and the
  adapter's axes: over the crosshair, the further series and a primitive's `bottom` views included.
- `takeScreenshot`, and so the app's chart snapshot, has FerroChart's canvas and the axes, and none of the overlay's:
  **no main series and no drawings**. Nor has it the logo.
- The main series has no last value label or price line.
- Its axis labels (price lines, drawings, the bar countdown) are drawn over the adapter's, and neither moves for the
  other.
