# TradeCanvas as a chart engine

What was learnt building the base of the adapter in `client/src/engine/tradecanvas/` on `@tradecanvas/chart` 3.19.0
(#915), and how the rest (#916 on) is to be built.

| Here | What it is |
|---|---|
| `browser/` | The probe: the adapter under the shared overlay, and TradeCanvas on its own, in headless Chromium. `node docs/spikes/tradecanvas/browser/run.mjs` builds, measures and exits |
| `evidence/` | What that run wrote: `browser-output.json` and `adapter-in-chromium.png` |

![In Chromium: the adapter with candles, an overlay price line, a marker and a set crosshair; TradeCanvas with its defaults; and two indicators and a compare symbol](evidence/adapter-in-chromium.png)

TradeCanvas is a whole chart application around **one** main series. The public `Chart` has no call that adds a
series and none that converts a price or a time to a pixel (`further.publicSeriesCalls` and `publicConversions` in the
output are both empty). So this base draws one series, on one pane, against the right price scale.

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
| Indicator panes' rectangles (for #916) | `getIndicatorPanes()` (public): the whole pane, its 20 px name header included. An indicator's `render` is given the viewport of the body under it (`own-pane` in the output: pane at y 130, 120 high; body at y 150, 100 high) | The header's height is not told |
| Pointer input | Pan, zoom and axis drag are gated by taking TradeCanvas's handlers out of `chart.interactionManager`; Alt-click, Shift-drag and Ctrl-drag are switched off there too, as no feature switch covers them | Private. A test drags and wheels with each off |

`client/src/engine/tradecanvas/internals.ts` lists every private member, and refuses to make a chart when one is gone.
That catches a rename, not a change of meaning, so the version is pinned and an upgrade has to pass the tests and this
probe.

## 3. Further series: registered indicators

**Use TradeCanvas's indicators** (`registerIndicator`, `addIndicator`): one per app series, whose `calculate` hands
back the series' values and whose `render` draws the series type from the viewport it is given. The probe does this with
an overlay indicator over the price and one on a pane of its own (the magenta and blue lines).

Why: TradeCanvas then owns what the adapter would otherwise have to write, which is pane layout and separators,
resizing, each pane's fit (negative values included, `switchedOff.drawnIn`), `moveIndicatorToPane`, `setPanelSize`,
`setPaneScale` and the pixels of each pane. Any look can be drawn, so one way serves line, area, histogram, baseline,
bar and candle, on the price pane (`placement: "overlay"`) and on others (`"panel"`, joined with `options.pane`).

What #916 has to deal with:

- `features.indicators` must be on: with it off `addIndicator` answers null (`switchedOff.addedWhileOff`).
- Every indicator pane writes its indicator's name in its header, also with the legend off
  (`switchedOff.paneNameWritten`). No switch for it was found.
- The time axis is the main series' bars. A time only a further series has cannot be on it, and the first series added
  must go on being the main one, or hand over.
- There is no named price scale besides the one left scale. A series on a scale of its own over the price pane (volume)
  maps its values itself in `render`, with its scale margins.
- A pane's range is TradeCanvas's fit. `autoscaleInfoProvider` and margins per pane need that fit replaced as the price
  pane's is. Not probed.
- `addCustomSeries` follows: the shared overlay backs a custom series with a line series, which is then an indicator.

Not chosen:

- **Compare symbols** (`addCompareSymbol`): a line in one colour, on the price pane only, on a scale TradeCanvas picks.
- **Overlay custom series over a TradeCanvas pane**: the overlay's custom series needs a native series behind it for
  the pane and the scale, which is the thing missing. The kit would have to lay out, scale and fit panes itself.

## 4. Entries of `API.md` with no equivalent

The covered list is `testing/coverage.ts`; `customSeriesDefaultOptions` is checked through the shared overlay, as is
the primitive the `remove` check attaches. Every entry not on the list is here or in the list under this table.
"Overlay" is the shared overlay (`engine/adapter/overlay.ts`).

| `API.md` entry | TradeCanvas gives | How it is built, or why not |
|---|---|---|
| `localization.timeFormatter`, `localization.locale`, `timeScale.tickMarkFormatter`, `timeScale.timeVisible` / `secondsVisible` | `setTimeFormatter`, `setNumberLocale` | Built (native); checks left for #916 |
| `priceFormat`, `priceFormatter` | `setPriceFormat` | Built for the main series; a further series formats in its `render`. Checks left for #916 |
| `lineType` Curved | A `spline` chart type, and no curved area or baseline | Built for a main line series. Area and baseline, and every further series: drawn curved in an indicator's `render` |
| Primitives in the lightweight-charts shape (`attachPrimitive`, `detachPrimitive`, everything under "What a primitive is given and asked for") | Overlay and drawing plugins in its own shape | Overlay |
| `createSeriesMarkers`, markers `setMarkers` | Only `setMarks`, event badges at the foot of the pane | Overlay |
| `createPriceLine`, `removePriceLine`, price line `applyOptions` | Only its last price and order lines | Overlay |
| `addCustomSeries`, custom series options | Nothing | Overlay, once further series exist (section 3) |
| `rightPriceScale.scaleMargins`, margins per scale | One fit with no margins | Built for the right scale by replacing the fit. Further scales: section 3 |
| `autoscaleInfoProvider` | Nothing | Built for the price pane in the same fit. Further panes: section 3 |
| `series.priceScale()` of an overlay scale, `priceScale(id, paneIndex)`, `priceScaleId` | One right and one left scale | Right only now. Others: the indicator maps its own values (section 3) |
| `addPane`, `removePane`, `panes`, `paneSize`, `series.getPane` and the Pane entries (`getHeight`, `getStretchFactor`, `setStretchFactor`, `paneIndex`, `getHTMLElement`) | Panes exist only with an indicator on them; sizes in px | Adapter keeps the pane list over indicator panes and `setPanelSize`, and lays a box over each for `getHTMLElement`. An empty pane needs a hidden indicator |
| `layout.panes.separatorHoverColor` | No hover colour | Cannot be built natively |
| `crosshair.vertLine` / `horzLine` label colours apart | One label background | Cannot be built apart; the vertical line's is drawn |
| `LineStyle` | Crosshair and last price lines: solid, dashed, dotted. A series' own `lineStyle` has no style key | LargeDashed and SparseDotted draw as the nearest of the three. A series' `lineStyle`: **not applied** on the main series; any style in an indicator's `render` |
| Per-bar colours, border colours, `borderVisible` | Neither on the built-in types | Cannot be built on the native main series. An indicator draws them; #916 can draw candles that way with the main series hidden |
| `pointMarkersVisible` / `pointMarkersRadius`, `crosshairMarkerVisible`, `title`, `base` | Nothing | Indicator `render` or overlay |
| `lastValueVisible`, `priceLineVisible` apart | One line with its tag | Either shows both; apart only by drawing them on the overlay |
| `takeScreenshot` with overlay drawings | `toCanvas()` of its own canvases | Built; the overlay's drawings are not in it |

The other entries left out are the rest of what a series does, checked once there are further series:

- `addSeries(definition, options, paneIndex)`, `removeSeries` and `priceScale(id, paneIndex)`: the one series on the
  first pane works, but each check reads a second series or pane.
- `subscribeDataChanged` / `unsubscribeDataChanged`, the series' `applyOptions` and `options`, `visible`, the series
  colours, `lineWidth` and `priceLineColor` / `Width` / `Style`: built for the one series, checks left for #916.
- `baseValue`, the four baseline fill colours (`topFillColor1` to `bottomFillColor2`) and `lineVisible`: **not
  applied**. TradeCanvas's style keys have none of them (its baseline takes two colours and a width); an indicator
  draws them.

## 5. Watermark, credit mark and licence

Made with no options, TradeCanvas shows no watermark or credit mark: no text or element naming it is in the chart
(`bare` in the output). `features.watermark` is on by default but draws only a watermark the host configures; the
"Powered by TradeCanvas" badge in `@tradecanvas/chart/brand` is for hosts that choose to add it. The licence is MIT
("Copyright (c) 2026 TradeCanvas Contributors") and asks only that its text go with copies, which
`docs/third-party-notices.md` does. The app adds no mark.

What it draws of its own that no switch removes: the time zone ("UTC+0") in the time axis' corner, and two tooltip
elements it makes hidden and that stay so.

## What else differs

- **Whitespace**: TradeCanvas refuses a bar with no price, so a time with no value is not on the time axis.
- **Bars** with a price below zero or a high under the low are left out by TradeCanvas; the adapter throws instead.
- TradeCanvas reads the time unit from the last bar's size, so a series ending before March 1973 would be misread.
- `handleScroll` / `handleScale` are coarse: wheel, drag and pinch, or the two axes, cannot be told apart. A flick
  always coasts, and dragging up or down can hold the price scale.
- `minBarSpacing`, `fixLeftEdge`, `fixRightEdge`, `shiftVisibleRangeOnNewBar` and `timeScale.visible` are not applied.
