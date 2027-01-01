# Vela adapter

A `ChartEngine` on [Vela](https://github.com/LuxAlgo/Vela) (`@luxalgo/vela`, Apache-2.0, pinned to 0.11.13).
`index.ts` exports `createVelaChart` and `createSeriesMarkers`. Nothing in the app loads it yet.

Vela draws the market series, and the adapter holds and draws everything else: series of every type on any pane and
price scale, with the panes and scales themselves. Why it draws on canvases of its own is in
[the probe](../../../../docs/spikes/vela/README.md).

## What is covered

`conformance.test.ts` lists the entries of [`../webgl/API.md`](../webgl/API.md) checked so far.

| Section | Done by Vela and the adapter (native) | Done through the shared overlay | Not yet |
|---|---|---|---|
| Module | `createChart`, the six series definitions, `ColorType.Solid`, `LineStyle`, `LineType`, `CrosshairMode.Normal`, `MismatchDirection`, `PriceScaleMode` | none | `createSeriesMarkers` and the rest |
| Chart | `addSeries` on any pane, `removeSeries`, `addPane`, `removePane`, `panes`, `paneSize`, `priceScale(id, paneIndex)`, `timeScale`, `applyOptions`, `options`, `takeScreenshot`, crosshair and click subscriptions, `setCrosshairPosition`, `clearCrosshairPosition` | `remove` (its check attaches a primitive) | custom series |
| Chart options | every entry | none | |
| Time scale | every entry | none | |
| Price scale | every entry | none | the left price scale's axis |
| Series | data, coordinates, formatter, options, subscriptions, `priceScale`, `getPane` | none | custom price lines, primitives, markers |
| Series options | `priceScaleId`, `priceFormat`, `autoscaleInfoProvider`, `visible`, `base`, `baseValue`, `lastValueVisible`, `title`, colours (also per bar), line looks, point markers, the price line, `crosshairMarkerVisible` (all on further series) | none | `baseLine*`, `hitTestTolerance` |
| Pane | every entry | none | |

What is not done throws `... is not implemented yet in the Vela adapter`.

## Further series

Every series Vela does not draw is drawn by the adapter (`seriesLayer.ts`) on two canvases of its own in Vela's plot:

- The shapes and price lines go on a canvas under Vela's axes, labels and crosshair, clipped to each pane. They are the
  WebGL engine's meshes (`../webgl/geometry`, from the same inputs, `../webgl/seriesViews.ts`), which `paint.ts` fills
  on a 2D context: one path per flat colour, and a linear gradient for each area or baseline fill.
- The crosshair markers of Line, Area and Baseline series go on a canvas over Vela's crosshair.

Both are drawn anew after every data paint of Vela's (data, options, pan, zoom, scale and pane changes), and the
markers on every pointer move. `takeScreenshot` has the shapes and, as the library's, leaves the crosshair out.

## The market series

Vela draws one series of its own, its market data: the first candlestick or bar series with data, and until there is one
the first series with data. Its bars are the time scale. Vela draws it while it is on the price pane's right scale; moved
to another pane or scale it is held like the others, and its bars stay the time scale.

The app's main series is a custom series (`ChartPanel.tsx`), which the adapter does not draw yet: switching the app to
this engine needs the next parts.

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
  market series per-bar colours, price line colour, width and style, line style and type, point markers and
  `crosshairMarkerVisible` are not applied. `data()` leaves whitespace out. `setSeriesOrder` is not done.
- Events: nothing is ever reported as hovered.
- Interaction is Vela's: touch gestures, the flick's decay and the drag of a price axis feel as Vela's do.
  `handleScroll`, `handleScale` and `kineticScroll.touch` switch them; a mouse drag never flicks.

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
