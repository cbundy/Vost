# Vela adapter

A `ChartEngine` on [Vela](https://github.com/LuxAlgo/Vela) (`@luxalgo/vela`, Apache-2.0, pinned to 0.11.13), which the
app loads for `/webgl2` (`lib/chartEngine.ts`). `index.ts` exports `velaEngine`: the adapter under the
[shared overlay](../adapter/README.md#the-overlay), which draws what Vela has none of. Vela is downloaded by that page
alone, and the build fails if it lands in the main download (`scripts/build/keepOutOfEntry.ts`). Without WebGL, Vela
draws on a 2D canvas, so no browser is refused.

Vela draws the market series, and the adapter holds and draws everything else: series of every type on any pane and
price scale, with the panes and scales themselves. Why it draws on canvases of its own is in
[the probe](../../../../docs/spikes/vela/README.md), which also has the speed of `/webgl2`.

## What is covered

`conformance.test.ts` checks every entry of [`../webgl/API.md`](../webgl/API.md): those its "Overlay" column marks
through the overlay, the others on the adapter.

| Section | Done by Vela and the adapter (native) | Done through the shared overlay |
|---|---|---|
| Module | `createChart`, the six series definitions, `customSeriesDefaultOptions` (the library's own value), `ColorType.Solid`, `LineStyle`, `LineType`, `CrosshairMode.Normal`, `MismatchDirection`, `PriceScaleMode` | `createSeriesMarkers` (the library's plugin, on the overlay's series primitives) |
| Chart | `addSeries` on any pane, `removeSeries`, `addPane`, `removePane`, `panes`, `paneSize`, `priceScale(id, paneIndex)`, `timeScale`, `applyOptions`, `options`, `remove`, `takeScreenshot`, crosshair and click subscriptions, `setCrosshairPosition`, `clearCrosshairPosition` | `addCustomSeries` |
| Chart options | every entry | none |
| Time scale | every entry | none |
| Price scale | every entry (no axis for the left scale) | none |
| Series | data, coordinates, formatter, options, subscriptions, `priceScale`, `getPane` | `createPriceLine`, `removePriceLine`, a price line's `applyOptions`, `attachPrimitive`, `detachPrimitive`, markers' `setMarkers` |
| Series options | every entry of the built-in series | those of custom series (`chartType`, `neutralColor`, `footprintOwns`, `tpoHidden`) |
| Pane | every entry | none |
| What a primitive is given and asked for | none | every entry |

A member outside the inventory that is not done throws `... is not implemented yet in the Vela adapter`.

The overlay reads the chart through the public API, but for one thing (`surface.ts`): the adapter's pane elements take
no pointer events, so the element that hears the mouse over a pane is Vela's plot. With the default surface the overlay
saw no pointer, and a primitive's cursor and hover never showed.

## Further series

Every series Vela does not draw is drawn by the adapter (`seriesLayer.ts`) on two canvases of its own in Vela's plot:

- The shapes and price lines go on a canvas under Vela's axes, labels and crosshair, clipped to each pane. They are the
  WebGL engine's meshes (`../webgl/geometry`, from the same inputs, `../webgl/seriesViews.ts`, through `../webgl/seriesMeshes.ts`), which `../webgl/paintMesh.ts` fills
  on a 2D context: one path per flat colour, and a linear gradient for each area or baseline fill.
- The crosshair markers of Line, Area and Baseline series go on a canvas over Vela's crosshair.

Both are drawn anew after every data paint of Vela's (data, options, pan, zoom, scale and pane changes), and the
markers on every pointer move. `takeScreenshot` has the shapes and, as the library's, leaves the crosshair out.

## The market series

Vela draws one series of its own, its market data. That is the first series with data if its line is off
(`lineVisible: false` on a line, area or baseline series): the overlay's stand-in for the app's main series, which is a
custom series (`ChartPanel.tsx`) and the first added. Its bars are then the time scale, whatever series come later, a
script's candles included. Otherwise it is the first candlestick or bar series with data, and until there is one the
first series with data.

Vela draws the market while it is on the price pane's right scale; moved to another pane or scale it is held like the
others, and its bars stay the time scale. With `lineVisible: false` on a line, area or baseline market, Vela draws nothing
of it: no line, fill, price line or last value label. Vela draws no crosshair marker on the market, so
`crosshairMarkerVisible` has nothing to switch.

## Panes and price scales

- Panes (`panes.ts`) are the adapter's. Vela's are slots by position, the price pane first, which take the adapter's
  stretch factors and show its ranges. Vela cannot remove its price pane, so the pane on top is the price pane.
- Each pane has an element of its own at the pane's bounds (`getHTMLElement`), over the chart, that takes no pointer
  events itself.
- The adapter fits every price scale (`priceScale.ts`, on the WebGL engine's model): every visible series on it, their
  `autoscaleInfoProvider`, a histogram's `base`, the margins and the mode. Vela's axis of each pane shows the range of
  that pane's right scale. An overlay scale fits only its own series and has no axis.
- A user's drag or wheel on an axis switches that scale's autoscale off at the range it was left at, and a double click
  on the axis switches it back on. The percent modes do not scale by hand. A drag of the plot moves prices only while
  autoscale is off.
- Each further series has its last value and `title` on its pane's axis, unless `lastValueVisible` is off or it is
  hidden. Vela writes the market series' value itself.

## Where it differs from lightweight-charts

- Credit: Vela's attribution mark is on every chart. `layout.attributionLogo` does not touch it.
- Crosshair: one style for both lines, the vertical line's; the large dashes and sparse dots are drawn as dashes and
  dots. Per-line `labelVisible` and the horizontal line's label colour are not applied. A position set by the app is
  drawn dimmed, as Vela draws a crosshair that is not the pointer's. The magnet modes hold only to the market series,
  on the price pane. A position set on a series of another pane has its vertical line alone.
- Text: Vela changes a text colour that does not read on the background. The crosshair's time label is Vela's format
  unless `localization.timeFormatter` is given; `localization.dateFormat` is not read.
- Kept and read back but not drawn: grid line styles, `layout.panes.separatorHoverColor`, `timeScale.borderColor`,
  `visible`, `borderVisible` and `minimumHeight` of the scales, `minimumWidth`, `ticksVisible`, `tickMarkDensity`,
  `alignLabels`.
- Time scale: only the market series' times are on it, not every series' as in the library. Another series' item at a
  time the market has no bar for is kept in its data, but has no place: it is not fitted or labelled. Vela's own limits
  bound zoom and scroll; `minBarSpacing`, `fixLeftEdge`, `fixRightEdge` and `shiftVisibleRangeOnNewBar` are not applied.
  A bar's middle is at the coordinate, without the library's 1 px offset. A double click on the time axis fits Vela's
  view, at most the last 200 bars.
- Price scales: the axis has Vela's width, and there is one for the whole chart, so hiding a right scale hides it in
  every pane. There is no left axis: a series on `left` is fitted to a scale of its own without one. A range set by the
  app or by hand runs from one edge of the pane to the other, with no margins, and `getVisibleRange` gives what is at
  the edges, margins included.
- Panes: they touch, without the library's 1 px between them, and their heights are not whole pixels. `setHeight`,
  `moveTo`, `swapPanes` and `setPreserveEmptyPane` are not done.
- Series: further series are all drawn above the market series Vela draws, whatever order they were added in. On the
  market series per-bar colours, price line colour, width and style, line style and type and point markers are not
  applied (the app's main series is drawn by the overlay, with all of its options). `data()` leaves whitespace out. `setSeriesOrder` is not done.
- Time axis: Vela picks which times get a mark, fewer than the library's, and a new year is not named at its mark.
- Events: Vela reports nothing as hovered; what is hovered is what the overlay's primitives answer.
- Cursor: Vela's crosshair cursor is taken off, so the cursor is the app's and a primitive's, as with the library.
- Interaction is Vela's: touch gestures, the flick's decay and the drag of a price axis feel as Vela's do.
  `handleScroll`, `handleScale` and `kineticScroll.touch` switch them; a mouse drag never flicks.

What the overlay brings with it (more in [its README](../adapter/README.md#the-overlay)):

- Everything it draws (the main series, drawings, markers, price lines) lies over Vela's canvases: over its crosshair,
  its axes and the further series, a primitive's `bottom` views included.
- `takeScreenshot`, and so the app's chart snapshot, has none of it: **no main series and no drawings**.
- The main series has no last value label or price line.
- Its axis labels (price lines, drawings, the bar countdown) are drawn over the adapter's, and neither moves for the
  other. A price line's label keeps the transparency of the line's colour.

## Vela's own chrome

Off: volume, the drawing toolbar, settings dialogs, the scroll-to-latest button, the price axis and pane buttons, the
double click that folds panes, the countdown, keyboard shortcuts, the loading dots and all animation.

Cannot be left out: Vela builds its drawing toolbar even when it is off (it stays hidden), and adds its own stylesheet
to the document. The attribution mark could be turned off, and must not be.

## What it takes from inside Vela

Vela's public API has no synchronous way to feed data, read coordinates or keep the app's interaction options, so the
adapter reaches past it. All of it is why the version is pinned: check each on an upgrade (the tests here fail on a
member that moved).

- `renderer.ts`, on a subclass of the exported `NativeRenderer`: `wrapper`, `plot`, `coords`, `scene`, `scheduler`,
  `input`, `chromeCanvas`, `chrome`, `priceAxisTicks`, `scrollButton`, `axisScaleButtons`, `paneControls`,
  `setLoading`, `dataDblClick`, `paintData`, `computeScales`, `handlePointerMove`, `handleClick`, `applyViewport`,
  `applyConfig`, `applyFeature`, `setManualScale`, `setHolderAuto`, `beginPricePan`, `ensurePane`, `removePane`,
  `setPaneHeightWeight`, `setExternalCrosshair`, `screenshotCanvas`.
- `seriesLayer.ts`: `createPlotCanvas` for the adapter's two canvases, put in `plot` before `chromeCanvas` and after
  `cursorCanvas` and sized as `dataCanvas`; `canvasPile` is wrapped so that a screenshot has the series.
- `chart.ts`: the chart's `orchestrator.setBarSeries` and `orchestrator.applyBar`. Vela is given no data provider, so
  its market load never ends and never replaces these bars.
