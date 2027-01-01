# Vela adapter

A `ChartEngine` on [Vela](https://github.com/LuxAlgo/Vela) (`@luxalgo/vela`, Apache-2.0, pinned to 0.11.13).
`index.ts` exports `createVelaChart` and `createSeriesMarkers`. Nothing in the app loads it yet.

This is the base: one Vela chart drawing one series, with its time scale, its right price scale, the crosshair, pan and
zoom. How the next part draws further series and panes is in [the probe](../../../../docs/spikes/vela/README.md).

## What is covered

`conformance.test.ts` lists the entries of [`../webgl/API.md`](../webgl/API.md) checked so far.

| Section | Done by Vela and the adapter (native) | Done through the shared overlay | Not yet |
|---|---|---|---|
| Module | `createChart`, `CandlestickSeries`, `BarSeries`, `ColorType.Solid`, `CrosshairMode.Normal`, `PriceScaleMode` | none | `createSeriesMarkers` and the rest |
| Chart | `timeScale`, `priceScale` (right), `applyOptions`, `options`, `takeScreenshot`, crosshair and click subscriptions, `setCrosshairPosition`, `clearCrosshairPosition` | `remove` (its check attaches a primitive) | further series, panes, `priceScale(id, paneIndex)` of another pane or an overlay scale |
| Chart options | every entry | none | |
| Time scale | every entry | none | |
| Price scale | every entry | none | the left and overlay price scales |

What is not done throws `... is not implemented yet in the Vela adapter`.

## The market series

Vela draws one series of its own, its market data. The first candlestick or bar series added is it. Until there is one,
a line, area, baseline or histogram series can stand for it; a candlestick or bar series added after takes its place,
and the earlier one then holds its data without being drawn. Every other further series throws.

The app's main series is a custom series (`ChartPanel.tsx`), which the adapter does not draw yet: switching the app to
this engine needs the next parts.

## Where it differs from lightweight-charts

- Credit: Vela's attribution mark is on every chart. `layout.attributionLogo` does not touch it.
- Crosshair: one style for both lines, the vertical line's; the large dashes and sparse dots are drawn as dashes and
  dots. Per-line `labelVisible` and the horizontal line's label colour are not applied. A position set by the app is
  drawn dimmed, as Vela draws a crosshair that is not the pointer's.
- Text: Vela changes a text colour that does not read on the background. The crosshair's time label is Vela's format
  unless `localization.timeFormatter` is given; `localization.dateFormat` is not read.
- Kept and read back but not drawn: grid line styles, `layout.panes.separatorHoverColor`, `timeScale.borderColor`,
  `visible`, `borderVisible` and `minimumHeight` of the scales, `minimumWidth`, `ticksVisible`, `tickMarkDensity`,
  `alignLabels`.
- Time scale: Vela's own limits bound zoom and scroll; `minBarSpacing`, `fixLeftEdge`, `fixRightEdge` and
  `shiftVisibleRangeOnNewBar` are not applied. A bar's middle is at the coordinate, without the library's 1 px offset.
  A double click on the time axis fits Vela's view, at most the last 200 bars.
- Price scale: the axis has Vela's width. The wheel over the axis rescales prices. Vela fits the scale as it paints, so
  asking for a coordinate paints what is waiting first.
- Series: per-bar colours, `title`, price line colour, width and style, line style and type, point markers,
  `autoscaleInfoProvider`, `base` and `crosshairMarkerVisible` are not applied. `data()` leaves whitespace out.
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
  `input`, `priceAuto`, `scrollButton`, `axisScaleButtons`, `paneControls`, `setLoading`, `dataDblClick`, `paintData`,
  `handlePointerMove`, `handleClick`, `applyViewport`, `applyConfig`, `applyFeature`, `setPriceAuto`,
  `setManualScale`, `setExternalCrosshair`, `screenshotCanvas`.
- `chart.ts`: the chart's `orchestrator.setBarSeries` and `orchestrator.applyBar`. Vela is given no data provider, so
  its market load never ends and never replaces these bars.
