# TradeCanvas adapter

A `ChartEngine` on [TradeCanvas](https://github.com/bonguynvan/tradecanvas) (`@tradecanvas/chart`, MIT, pinned to
3.19.0), which the app loads for `/webgl5` (`lib/chartEngine.ts`). `index.ts` exports `tradeEngine`: the adapter under
the [shared overlay](../adapter/README.md#the-overlay), which draws what TradeCanvas has none of.

- TradeCanvas is downloaded by that page alone, and the build fails if one of its packages lands in the main download
  (`scripts/build/keepOutOfEntry.ts`).
- It draws its text, axes and crosshair on 2D canvases whatever its renderer. A browser without a 2D canvas is refused:
  `tradeSupported` (`support.ts`) is asked before the app renders, and the page then says what it needs and links to `/`.

How it was built, why, what it takes from inside TradeCanvas and the
[speed of `/webgl5`](../../../../docs/spikes/tradecanvas/README.md#speed-of-webgl5) are in
[the spike](../../../../docs/spikes/tradecanvas/README.md).

## Renderer

Each chart asks for `setRenderer('auto')`. TradeCanvas then takes WebGL 2 where the browser gives it without a "major
performance caveat", and otherwise stays on Canvas 2D, also after a lost context and while the page holds as many WebGL
contexts as TradeCanvas allows. Headless Chromium grants it on its software GPU.

WebGL draws only what TradeCanvas draws of its main series and volume. In the app the price bars are the overlay's and
volume is a further series, which the adapter paints on 2D, so the choice changes little there.

## What is covered

`conformance.test.ts` checks every entry of [`../webgl/API.md`](../webgl/API.md): those its "Overlay" column marks
through the overlay, the others on the adapter. None is absent. `engine.test.ts` checks what the overlay draws and hears
over TradeCanvas. Both run the real library on its Canvas2D renderer in an emulated page (`testing/tradeDom.ts`), so
neither sees a pixel, and WebGL is not run there; the spike's browser probe covers both in part.

"Native" is TradeCanvas itself, "adapter" what the code here builds on it (indicator plugins, a decor plugin, its own
price scales).

| Section | Native | Built by the adapter | Through the shared overlay |
|---|---|---|---|
| Module | the drawing of a plain main series | `createChart`, the series definitions, `customSeriesDefaultOptions`, `ColorType.Solid`, `LineStyle`, `LineType`, `CrosshairMode`, `MismatchDirection`, `PriceScaleMode`; the drawing of every other series | `createSeriesMarkers` (the library's plugin, on the overlay's series primitives) |
| Chart | panes' layout, `takeScreenshot`'s canvases | adding and removing series and panes, `paneSize`, `priceScale(id, paneIndex)`, `options`, the subscriptions, `setCrosshairPosition`, `clearCrosshairPosition`, `remove` | `addCustomSeries` |
| Chart options | background, text colour, size and font, grid, crosshair, `localization` | `autoSize`, the time formatters, `handleScroll` / `handleScale` | none |
| Time scale | bar positions, pan and zoom | the visible range, logical indices, coordinates and times, `fitContent`, spacing and offset, the subscriptions | none |
| Price scale | the price pane's right scale and the panes' axes | fit and margins, modes, ranges, the left and overlay scales, further panes' scales | none |
| Series | the price pane's main series | data, coordinates, formatter, options, subscriptions, further series | `createPriceLine`, `removePriceLine`, a price line's `applyOptions`, `attachPrimitive`, `detachPrimitive`, markers' `setMarkers` |
| Series options | the main series' colours | `priceScaleId`, `priceFormat`, `autoscaleInfoProvider`, `visible`, `base`, per-bar colours, line and point styles, price lines at the last value, last value labels, titles, crosshair dots | those of custom series (`chartType`, `neutralColor`, `footprintOwns`, `tpoHidden`) |
| Pane | separator drag | `paneIndex`, `getHeight`, stretch factors, `getHTMLElement` (a box over the pane, as TradeCanvas has one element) | none |
| What a primitive is given and asked for | none | none | every entry |

A member outside the inventory that is not done (`swapPanes`, `horzBehaviour`, `subscribeDblClick`, `scrollPosition`,
`scrollToPosition`, `resetTimeScale`, `subscribeSizeChange`) throws
`... is not implemented in the TradeCanvas adapter`.

## Where it differs from lightweight-charts

- The crosshair's vertical line stays in the pane the pointer is over.
- A further pane has no grid lines.
- Last-value labels of series at close prices overlap; lightweight-charts moves them apart.
- The right axis' width follows TradeCanvas's tick and tag texts, not a series' title.
- A time with no value is not on the time axis, and **a point of a further series at a time the main series does not
  have is not drawn**.
- A bar with a price below zero or a high under its low is left out by TradeCanvas; the adapter throws instead for a
  series added as the main one.
- A series ending before March 1973 would have its times misread.
- `handleScroll` and `handleScale` are coarse: wheel, drag and pinch, or the two axes, cannot be told apart. A flick
  always coasts, and dragging up or down can hold the price scale.
- `minBarSpacing`, `fixLeftEdge`, `fixRightEdge`, `shiftVisibleRangeOnNewBar` and `timeScale.visible` are not applied.
- The crosshair's two labels share one background colour, and its lines have three styles, not five.
- The panes' separators have no hover colour.

What the overlay brings with it (more in [its README](../adapter/README.md#the-overlay)):

- Everything it draws (the main series, drawings, markers, price lines) lies over TradeCanvas's canvases: over the
  crosshair, the further series and a primitive's `bottom` views included.
- `takeScreenshot`, and so the app's chart snapshot, has TradeCanvas's canvases and none of the overlay's: **no main
  series and no drawings**.
- The main series has no last value label or price line.
- Its axis labels (price lines, drawings, the bar countdown) are drawn over TradeCanvas's, and neither moves for the
  other.
