# TradeCanvas as a chart engine

What was learnt building the adapter in `client/src/engine/tradecanvas/` on `@tradecanvas/chart` 3.19.0: its base
(#915), then the further series, panes and price scales (#916). The probe and its output date from the base.

| Here | What it is |
|---|---|
| `browser/` | The probe: the adapter under the shared overlay, and TradeCanvas on its own, in headless Chromium. `node docs/spikes/tradecanvas/browser/run.mjs` builds, measures and exits |
| `evidence/` | What that run wrote: `browser-output.json` and `adapter-in-chromium.png` |

![In Chromium: the adapter with candles, an overlay price line, a marker and a set crosshair; TradeCanvas with its defaults; and two indicators and a compare symbol](evidence/adapter-in-chromium.png)

TradeCanvas is a whole chart application around **one** main series. The public `Chart` has no call that adds a
series and none that converts a price or a time to a pixel (`further.publicSeriesCalls` and `publicConversions` in the
output are both empty).

## 1. Running the real TradeCanvas in tests

No stub of the library. Its default renderer is Canvas2D (`renderer: "canvas"` in the output; the adapter never asks
for WebGL), which draws into the kit's 2D recorder in happy-dom. `testing/tradeDom.ts` adds, on top of the kit's
`chartDom.ts` (the recorder and fake timers):

- `clientWidth` / `clientHeight`, as nothing is laid out and TradeCanvas sizes itself from them;
- `Path2D`, which it draws with.

The viewport, scales, data, events, errors and every text are then the real ones. **This cannot show:**

- any pixel: what is drawn, in which colour, or whether a screenshot is blank;
- real layout, text widths and resizing (`ResizeObserver` does nothing);
- a wheel event's position, which happy-dom drops (the test gives it one);
- the WebGL renderer, which nothing here runs.

The browser run covers the first in part (a candle's body is in its colour where `priceToCoordinate` and
`timeToCoordinate` say it is) and a real drag and wheel (`input`).

## 2. Conversions and rectangles

| What | From | Risk |
|---|---|---|
| Bar index to x and back | The public functions `barIndexToX` / `xToBarIndex`, given the viewport state read off `chart.viewport.getState()` | `viewport` is private. The functions and the state's shape may change together in any release |
| Price to y and back | The public `priceToY` / `yToPrice`, on the same state | The same |
| Moving and zooming the view | `viewport.applyUnit`, a write to `viewport.state.offset`, `updateVisibleRange`, `updateViewportAndRender`: TradeCanvas tells the range in whole bars only, and takes no spacing | The highest: this is its inside, not a value it hands out |
| Fitting and holding the price range | The adapter replaces `chart.fitPriceScale` (lightweight-charts' margins and `autoscaleInfoProvider`), with `viewport.setPriceRange` and `chart.priceFit` | A release that fits from somewhere else would ignore the margins. A test checks the fitted pixels |
| Hearing that the view changed | The adapter wraps `chart.emitViewportEvents` | A release that stops calling it there silences the range subscriptions. Tests drag and wheel |
| Bar spacing limits | `viewport.minUnit` / `maxUnit` replaced | Only the limits move |
| Plot rectangle | `getPlotRect()` (public) | None |
| Price axis width, time axis height | What the container has left beside and under the plot. Hiding the axis takes `layoutManager.setPriceAxisWidth` and `viewport.setPriceAxisWidth`, as `priceAxis: false` keeps its room | The switch is private |
| Indicator panes' rectangles | `chart.panes.resolved()`: the whole pane, its 20 px name header included. The body is what is under the header (`own-pane` in the output: pane at y 130, 120 high; body at y 150, 100 high) | The header's height is not told: a test holds the bodies to the chart's height |
| Pane sizes | `layoutManager.getPanels()` sizes, written after every `layoutManager.resize`; `squeezed` answers none; `setPanelHeightOnScreen`, the divider drag, changes the stretch factors | Private. Tests resize and drag |
| A further pane's range and labels | `chart.panes.panels` wrapped: each pane's viewport takes the adapter's range, mode and `formatPrice` | Private. A release that builds the viewport elsewhere would show TradeCanvas's fit |
| The left axis | `chart.computeLeftViewport` wrapped; shown with `setLeftPriceScaleVisible` (public) | Private |
| Pointer input | Pan, zoom and axis drag are gated by taking TradeCanvas's handlers out of `chart.interactionManager`; Alt-click, Shift-drag and Ctrl-drag are switched off there too, as no feature switch covers them | Private. A test drags and wheels with each off |

`client/src/engine/tradecanvas/internals.ts` lists every private member, and refuses to make a chart when one is gone.
That catches a rename, not a change of meaning, so the version is pinned and an upgrade has to pass the tests and this
probe.

## 3. Further series: registered indicators

**Each series after the first is an instance of a registered indicator** (`registerIndicator`, `addIndicator`). There
are three plugins, one for the price pane (`overlay`), one for further panes (`panel`) and one that draws nothing and
holds a pane; `features.indicatorIds` allows no other. A series' `calculate` hands back its values at the main series'
times, and its `render` paints the series type with the WebGL engine's looks and geometry (`webgl/seriesMeshes.ts`,
`webgl/paintMesh.ts`, shared with Vela). TradeCanvas owns the pane layout, the separators and each further pane's
right axis. The indicators are removed and added again whenever which series each pane holds changes.

Why not the others:

- **Compare symbols** (`addCompareSymbol`): a line in one colour, on the price pane only, on a scale TradeCanvas picks.
- **Overlay custom series over a TradeCanvas pane**: the overlay's custom series needs a native series behind it for
  the pane and the scale, which is the thing missing. The kit would have to lay out, scale and fit panes itself.

How the build went, where it differs from the plan #915 left:

- **Header text**: an indicator pane writes its indicator's name in its header (`switchedOff.paneNameWritten`).
  `setPaneTitlesVisible(false)` (public) stops that, and the values written there on hover. The adapter's indicators
  have no name either. The 20 px header stays, empty.
- **Panes**: every further pane has a holder indicator of its own, which its series join, so that an empty pane needs
  nothing special and removing a series never removes a pane by accident. The adapter writes the pane sizes itself
  rather than calling `setPanelSize`, which keeps a pane under about 60% of the height. Each pane's element is made when
  first asked for, and takes no pointer: the chart's one element hears it for all.
- **Main series**: TradeCanvas draws it while it can (`drawsNatively` in `series.ts`): on the price pane and the right
  scale, with no per-bar colours, no border colour of its own, a solid visible line, no point markers, no curved or
  stepped area, no histogram base and never a baseline. Otherwise it is hidden (`setMainSeriesVisible(false)`) and an
  indicator paints it, while its bars stay the time axis. Its price line and last value are always the adapter's.
- **Hand-over**: when the main series is removed, the first series that remains (in the order they were added) gives its
  bars to `setData`. TradeCanvas takes no bar below zero or with a high under its low, so such a bar is clamped there
  and the series is painted from its own values. A series added as the main one still refuses those bars.
- **Price scales**: the price pane's right scale is TradeCanvas's viewport, fitted by the adapter over every series on
  it. Every other scale (left, overlay, and the right scale of a further pane) is the WebGL engine's `PriceScale` model,
  one per pane and id, which fits with `scaleMargins` and `autoscaleInfoProvider`; the series maps its own values in
  `render`.
- **Labels**: price lines, last values, titles, crosshair markers, left-axis ticks of further panes and the crosshair's
  time while it is over a further pane are drawn by an overlay plugin (`decor.ts`), as an indicator's `render` is
  clipped to its plot.
- **Time axis**: the main series' bars. **A point of a further series at a time the main series does not have is not
  drawn**, and `timeToCoordinate` answers null for that time.
- **Custom series**: the shared overlay backs one with a line series, which is then an indicator.

## 4. Entries of `API.md` with no equivalent

The covered list is `testing/coverage.ts`; `customSeriesDefaultOptions` is checked through the shared overlay, as is
the primitive the `remove` check attaches. Every entry not on the list is here or in the list under this table.
"Overlay" is the shared overlay (`engine/adapter/overlay.ts`).

| `API.md` entry | TradeCanvas gives | How it is built, or why not |
|---|---|---|
| `localization.timeFormatter`, `localization.locale`, `timeScale.tickMarkFormatter`, `timeScale.timeVisible` / `secondsVisible` | `setTimeFormatter`, `setNumberLocale` | Native |
| `priceFormat`, `priceFormatter` | `setPriceFormat`, and each pane viewport's `formatPrice` | Native; a series' own labels are written by `decor.ts` |
| Primitives in the lightweight-charts shape (`attachPrimitive`, `detachPrimitive`, everything under "What a primitive is given and asked for") | Overlay and drawing plugins in its own shape | Overlay (#917) |
| `createSeriesMarkers`, markers `setMarkers` | Only `setMarks`, event badges at the foot of the pane | Overlay (#917) |
| `createPriceLine`, `removePriceLine`, price line `applyOptions` | Only its last price and order lines | Overlay (#917) |
| `addCustomSeries`, custom series options | Nothing | Overlay |
| `layout.panes.separatorHoverColor` | No hover colour | Held and read back, not drawn |
| `crosshair.vertLine` / `horzLine` label colours apart | One label background | Cannot be built apart; the vertical line's is drawn |
| `LineStyle` on the crosshair lines | Solid, dashed, dotted | LargeDashed and SparseDotted draw as the nearest of the three. A series' `lineStyle` and its price line take all five |
| `takeScreenshot` with overlay drawings | `toCanvas()` of its own canvases | Built; the overlay's drawings are not in it |

The entries not on the list are the rows above marked #917.

## 5. Watermark, credit mark and licence

Made with no options, TradeCanvas shows no watermark or credit mark: no text or element naming it is in the chart
(`bare` in the output). `features.watermark` is on by default but draws only a watermark the host configures; the
"Powered by TradeCanvas" badge in `@tradecanvas/chart/brand` is for hosts that choose to add it. The licence is MIT
("Copyright (c) 2026 TradeCanvas Contributors") and asks only that its text go with copies, which
`docs/third-party-notices.md` does. The app adds no mark.

What it draws of its own that no switch removes: the time zone ("UTC+0") in the time axis' corner, and two tooltip
elements it makes hidden and that stay so.

## What else differs

- The crosshair's vertical line is TradeCanvas's and stays in the pane the pointer is over.
- A further pane has no grid lines.
- Last-value labels of series at close prices overlap; lightweight-charts moves them apart.
- The right axis' width follows TradeCanvas's tick and tag texts, not a series' title.
- **Whitespace**: TradeCanvas refuses a bar with no price, so a time with no value is not on the time axis.
- **Bars** with a price below zero or a high under the low are left out by TradeCanvas; the adapter throws instead for
  a series added as the main one (section 3 has the others).
- TradeCanvas reads the time unit from the last bar's size, so a series ending before March 1973 would be misread.
- `handleScroll` / `handleScale` are coarse: wheel, drag and pinch, or the two axes, cannot be told apart. A flick
  always coasts, and dragging up or down can hold the price scale.
- `minBarSpacing`, `fixLeftEdge`, `fixRightEdge`, `shiftVisibleRangeOnNewBar` and `timeScale.visible` are not applied.
