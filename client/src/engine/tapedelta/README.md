# The TapeDelta adapter

The chart engine of `/webgl6`: an `IChartApi` on one [TapeDelta](https://tapedelta.io) chart
(`kline-orderbook-chart`, pinned in `package.json`), run without a licence key, under the
[shared overlay](../adapter/README.md#the-overlay).

Its [speed, measured beside the other engine pages](../../../../docs/spikes/tapedelta/README.md#speed-of-webgl6), is in
[the spike](../../../../docs/spikes/tapedelta/README.md).

## Who draws what

- TapeDelta draws the price pane's first series from its own bars: the app's main series, as the kind nearest the chart
  type (`SERIES_KINDS` in `look.ts`), or the first built-in series of a small chart. Volume Bars, Volume Footprint and
  Time Price Opportunity draw plain candles, HLC Area a plain area. A line or histogram value is a bar that opened and
  closed at it.
- TapeDelta also draws its own volume while the app has a series on its volume scale (the colours and average line are
  TapeDelta's), its price and time axes, grid, crosshair, last price line and brand mark.
- The overlay draws primitives (so drawings), markers, price lines (so alerts) and any other custom series, on canvases
  over TapeDelta's. `surface.ts` tells it where things are.
- The price pane's right scale is TapeDelta's (`priceScale.ts`): mode, auto scale, margins and range, one scale for
  `chart.priceScale('right', 0)` and the drawn series. Clicks and the crosshair moved from code are TapeDelta's too.
- Nothing draws the rest: indicator and Pine series and sub panes, which would take TapeDelta's paid custom indicators.
  Pine `barcolor()` is not applied, and the indicator rows of the legend show no values. `inertMembers` in `inert.ts`
  names the members that accept their call and do nothing.

The tables hold every entry of the chart inventory ([`webgl/API.md`](../webgl/API.md)): who delivers it (`native` is
TapeDelta through this adapter, `overlay` the shared overlay, `absent` neither) and what differs.
`conformance.test.ts` holds the adapter to them. "Reads back" means `options()` answers what was set, which is all the
conformance suite asks of most options.

## Module (`lib/chartEngine.ts`)

| Entry | Who | Differs from lightweight-charts |
|---|---|---|
| `createChart` | native | TapeDelta arrives after the chart is made; what is asked until then is kept and handed over |
| `createSeriesMarkers` | overlay |  |
| `CandlestickSeries` | native | Drawn only as the first series of the price pane; a later one takes no data |
| `BarSeries` | native | Drawn only as the first series of the price pane; a later one takes no data |
| `LineSeries` | native | Drawn only as the first series of the price pane; a later one takes no data |
| `AreaSeries` | native | Drawn only as the first series of the price pane; a later one takes no data |
| `HistogramSeries` | native | As above, as columns from the bottom of the pane, not from `base`. On the `volume` scale it is TapeDelta's own volume |
| `BaselineSeries` | native | Drawn only as the first series of the price pane; a later one takes no data |
| `customSeriesDefaultOptions` | native |  |
| `ColorType.Solid` | native |  |
| `CrosshairMode.Normal` | native | TapeDelta's magnet off |
| `LineStyle` | native | On the crosshair and the last price line (`SparseDotted` as dotted, `LargeDashed` as dashed there); series lines are solid |
| `LineType` | native | Reads back; not drawn (no steps or curves) |
| `MismatchDirection` | native | On the drawn series |
| `PriceScaleMode` | native | A log scale stays linear while the visible prices are not all positive |

## Chart

| Entry | Who | Differs from lightweight-charts |
|---|---|---|
| `addSeries(definition, options, paneIndex)` | native | The first series of the price pane is drawn; every other takes no data |
| `addCustomSeries(view, options)` | overlay | TapeDelta draws the app's main series as its nearest kind, not by the app's view; the overlay draws any other view |
| `removeSeries` | absent | The drawn series and volume go; TapeDelta's free tier draws no other series to remove with its pane |
| `addPane` | absent | A sub pane would take TapeDelta's paid custom indicators, so it holds its place in the list with no height |
| `removePane` | absent | A sub pane would take TapeDelta's paid custom indicators, so it holds its place in the list with no height |
| `panes` | native | The sub panes have no height |
| `paneSize` | absent | A sub pane would take TapeDelta's paid custom indicators, so it holds its place in the list with no height |
| `priceScale(id, paneIndex)` | absent | Only the price pane's right scale is TapeDelta's; a scale of another pane or series would take its paid custom indicators |
| `timeScale` | native |  |
| `applyOptions` | native |  |
| `options` | native |  |
| `remove` | native |  |
| `takeScreenshot` | native | TapeDelta's picture, without what the overlay drew |
| `subscribeCrosshairMove` / `unsubscribeCrosshairMove` | native | Told of the pointer only, with no browser event of its own |
| `subscribeClick` / `unsubscribeClick` | native | A click on the plot; none on an axis |
| `setCrosshairPosition` | native | At a price of the drawn series; for another series the line is at mid height |
| `clearCrosshairPosition` | native |  |

## Chart options

| Entry | Who | Differs from lightweight-charts |
|---|---|---|
| `autoSize` | native |  |
| `layout.background` | native | Also picks TapeDelta's light or dark theme |
| `layout.textColor` | native | Reads back; not drawn |
| `layout.fontSize` | native |  |
| `layout.fontFamily` | native | Reads back; not drawn |
| `layout.panes.separatorColor` | native | Reads back; not drawn |
| `layout.panes.separatorHoverColor` | native | Reads back; not drawn |
| `grid.vertLines.color` / `grid.horzLines.color` | native | One colour for both, the vertical lines' |
| `crosshair.mode` | native | `Magnet` and `MagnetOHLC` are TapeDelta's strong snap to the bar's prices |
| `crosshair.vertLine` / `crosshair.horzLine` (`color`, `visible`, `labelBackgroundColor`) | native | Colour, width and style are the vertical line's for both; both show unless both are hidden; label colours read back only |
| `rightPriceScale.borderColor` | native | Reads back; not drawn |
| `timeScale.borderColor` | native | Reads back; not drawn |
| `timeScale.timeVisible` / `timeScale.secondsVisible` | native | Reads back; not drawn |
| `timeScale.rightOffset` | native |  |
| `timeScale.tickMarkFormatter` | native |  |
| `localization.locale` | native | Month and weekday names |
| `localization.timeFormatter` | native |  |
| `handleScroll` / `handleScale` | absent | TapeDelta has no switch for wheel and pinch zoom or for dragging the pane, which stay on where the app turns them off |

## Series

| Entry | Who | Differs from lightweight-charts |
|---|---|---|
| `setData` | native | The drawn series only; whitespace items are left out of `data` |
| `update` | native | The drawn series only |
| `data` | native | The drawn series only; another answers empty |
| `dataByIndex(index, mismatch)` | native | The drawn series only |
| `priceToCoordinate` | native | The drawn series only; another answers null |
| `coordinateToPrice` | native | The drawn series only; another answers null |
| `priceFormatter` | native |  |
| `priceScale` | native | The drawn series' is the chart's right scale; another series' reads back its options only |
| `getPane` | native |  |
| `applyOptions` | native |  |
| `options` | native |  |
| `subscribeDataChanged` / `unsubscribeDataChanged` | native | The drawn series only |
| `createPriceLine` | overlay | Its axis label lies over TapeDelta's axis |
| `removePriceLine` | overlay |  |
| price line `applyOptions` | overlay |  |
| `attachPrimitive` | overlay | Lies over everything TapeDelta draws, a `bottom` view too, and never over the brand mark |
| `detachPrimitive` | overlay |  |
| markers `setMarkers` | overlay |  |

## Series options

| Entry | Who | Differs from lightweight-charts |
|---|---|---|
| `priceScaleId` | native | `volume` is TapeDelta's volume; other ids are not scales of their own |
| `priceFormat` | native | `price`, `percent`, `volume` and `custom`; TapeDelta writes its own labels for a named type, and `tickmarksFormatter` is not applied |
| `autoscaleInfoProvider` | native | Adds room around the data, outside the scale's margins; a range narrower than the data shows the data |
| `visible` | absent | TapeDelta hides the drawn series only; it has no other series to hide or give room to |
| `base` | absent | TapeDelta's columns start at the bottom of the pane; it takes no base |
| `baseValue` | native | The base price of the drawn Baseline series |
| `color`, `lineColor`, `topColor`, `bottomColor` | native | Of the drawn series |
| `upColor`, `downColor`, `borderVisible`, `wickVisible`, `borderUpColor`, `borderDownColor`, `wickUpColor`, `wickDownColor` | native | Colours of the drawn series; borders and wicks are always shown |
| `topLineColor`, `topFillColor1`, `topFillColor2`, `bottomLineColor`, `bottomFillColor1`, `bottomFillColor2` | native | Of the drawn Baseline series, one fill colour a side |
| `lineWidth`, `lineStyle`, `lineType`, `lineVisible` | native | Width and visibility of the drawn series' line; no style or type |
| `pointMarkersVisible`, `pointMarkersRadius` | native | Reads back; not drawn |
| per-bar colours in data items | native | Kept with the item; bars are drawn in the series' colours |
| `lastValueVisible`, `title` | absent | TapeDelta's last price label and line follow the visibility options; it has no series title |
| `priceLineVisible`, `priceLineColor`, `priceLineWidth`, `priceLineStyle` | native | Visibility, width and dashes; TapeDelta's last price line takes no colour |
| `crosshairMarkerVisible` | native | Reads back; not drawn |
| custom series options (`chartType`, `neutralColor`, `footprintOwns`, `tpoHidden`) | overlay | Read back; on the main series TapeDelta follows `chartType` alone |

## Pane

| Entry | Who | Differs from lightweight-charts |
|---|---|---|
| `getHeight` | native | A sub pane answers 0 |
| `getStretchFactor` | absent | A sub pane would take TapeDelta's paid custom indicators, so it holds its place in the list with no height |
| `setStretchFactor` | absent | A sub pane would take TapeDelta's paid custom indicators, so it holds its place in the list with no height |
| `paneIndex` | native |  |
| `getHTMLElement` | absent | TapeDelta draws its panes in one canvas, so there is none and no pane legend is shown |

## Time scale

| Entry | Who | Differs from lightweight-charts |
|---|---|---|
| `getVisibleLogicalRange` | native | TapeDelta's window, which is the library's less half a bar at each side |
| `setVisibleLogicalRange` | native | As above |
| `getVisibleRange` | native |  |
| `setVisibleRange` | native |  |
| `fitContent` | native |  |
| `logicalToCoordinate` | native |  |
| `coordinateToLogical` | native |  |
| `timeToCoordinate` | native |  |
| `coordinateToTime` | native |  |
| `timeToIndex` | native |  |
| `width` | native |  |
| `applyOptions` | absent | `rightOffset` and `tickMarkFormatter`; `barSpacing` is not mapped and TapeDelta takes no `maxBarSpacing` |
| `options` | absent | `barSpacing` is TapeDelta's, which counts the window half a bar narrower at each side |
| `subscribeVisibleLogicalRangeChange` / `unsubscribeVisibleLogicalRangeChange` | native |  |
| `subscribeVisibleTimeRangeChange` / `unsubscribeVisibleTimeRangeChange` | native |  |

## Price scale

The price pane's right scale; every other answers with what it was told. TapeDelta's axis has a fixed width, which clips
the end of a signed percentage.

| Entry | Who | Differs from lightweight-charts |
|---|---|---|
| `applyOptions` | absent | `mode`, `autoScale` and `scaleMargins` (each side 0 to 0.9) are applied; TapeDelta cannot hide its axis, so `visible` is not |
| `options` | native | `mode` and `autoScale` are TapeDelta's, so a drag on the axis shows |
| `getVisibleRange` | native | Percentages and indexed values count from the first close in view |
| `setVisibleRange` | native | As the library, a log scale takes its own log values |
| `setAutoScale` | native |  |
| `width` | absent | The axis is measured; TapeDelta cannot hide it, so `visible: false` leaves its width |

## What a primitive is given and asked for

| Entry | Who | Differs from lightweight-charts |
|---|---|---|
| `attached({ chart, series, requestUpdate })` / `detached` | overlay |  |
| `updateAllViews` | overlay |  |
| `paneViews` with `zOrder` and `renderer` | overlay | Every `zOrder` lies over what TapeDelta draws, and never over the brand mark |
| `priceAxisViews` / `timeAxisViews` | overlay | The labels do not widen TapeDelta's axes or move apart from its labels |
| `autoscaleInfo` | overlay | As `autoscaleInfoProvider` |
| `hitTest` | overlay |  |
| `useBitmapCoordinateSpace` / `useMediaCoordinateSpace` | overlay |  |

## The licence terms the adapter keeps

TapeDelta is commercial software; its free tier may be used in an application under sections 4 and 5 of its `LICENSE`.

- No licence key is passed.
- The brand mark is not removed, hidden or obscured, and nothing of the app is placed over it. The package does not say
  where it draws the mark, so `BRAND_MARK` in `surface.ts` holds its measured place, which the overlay clears after
  drawing. Measure it again before moving the pin.
- Only members declared in the package's `index.d.ts` are used.
- No reverse engineering.
- No worker-mode panel is used, so no font is fetched from Google and the chart makes no outside request.

Read the `LICENSE` of the new version before moving the pin.

## How it is tested

`adapter.test.ts` and `conformance.test.ts` run the real engine: its WebAssembly from the package, in happy-dom, over a
WebGL2 context that accepts every call and draws nothing (`testing/engine.ts`). They prove what the engine is asked and
what it answers, and what the overlay draws; what TapeDelta paints is only seen in the `engine-pages` capture.
