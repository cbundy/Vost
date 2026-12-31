# What the app asks of a chart

Every method, option and subscription the app uses on a lightweight-charts chart, series, pane, time scale and price
scale, and the piece of work that delivers it on our own engine. The list comes from a grep of the files under
`client/src` that import `lightweight-charts` or `lib/chartEngine.ts`. `apiInventory.test.ts` fails on an entry whose
owner is not one of these:

| Owner | Piece of work |
|---|---|
| #811 | The chart model in `model/`: data, time scale, price scales, panes |
| #812 | The WebGL layer and the geometry of the built-in series |
| #813 | The chart object, canvases and axis text |
| #792 | Interaction: crosshair, pan, zoom, pane resizing |
| #793 | Primitives, markers, price lines, custom series |

An entry owned by #811 is behaviour the model has; #813 puts it on the chart object under the name below.

## Where the model differs from lightweight-charts

- Times are UTC timestamps in seconds only (the app uses no business days or date strings).
- `removePane` also removes the series still in the pane. The library leaves them orphaned, holding their data; the
  app already treats removing such a series afterwards as "already gone".
- `scrollToRealTime` moves at once; animating it is interaction's (#792).
- Ranges and events change on the call, not on the next frame.
- A primitive's `autoscaleInfo` (autoscale room asked for by a footprint or markers) is not merged yet: #793.

## Module (`lib/chartEngine.ts`)

| Entry | Owner | Note |
|---|---|---|
| `createChart` | #813 | Six callers |
| `createSeriesMarkers` | #793 | |
| `CandlestickSeries` | #812 | |
| `BarSeries` | #812 | |
| `LineSeries` | #812 | |
| `AreaSeries` | #812 | |
| `HistogramSeries` | #812 | |
| `BaselineSeries` | #812 | |
| `customSeriesDefaultOptions` | #793 | |
| `ColorType.Solid` | #813 | |
| `CrosshairMode.Normal` | #792 | |
| `LineStyle` | #812 | Solid, Dotted, Dashed |
| `LineType` | #812 | Simple, WithSteps, Curved |
| `MismatchDirection` | #811 | |
| `PriceScaleMode` | #811 | |

## Chart

| Entry | Owner | Note |
|---|---|---|
| `addSeries(definition, options, paneIndex)` | #811 | |
| `addCustomSeries(view, options)` | #793 | The main price series; the model reads it through `CustomSeriesReader` |
| `removeSeries` | #811 | Drops a pane it empties |
| `addPane` | #811 | |
| `removePane` | #811 | |
| `panes` | #811 | |
| `paneSize` | #811 | |
| `priceScale(id, paneIndex)` | #811 | `right`, `volume` and Pine's overlay ids |
| `timeScale` | #813 | The accessor; its methods are below |
| `applyOptions` | #813 | |
| `options` | #813 | Read for `localization.timeFormatter` |
| `remove` | #813 | |
| `takeScreenshot` | #813 | |
| `subscribeCrosshairMove` / `unsubscribeCrosshairMove` | #792 | Reads `time`, `point`, `seriesData`, `paneIndex`, `sourceEvent` |
| `subscribeClick` / `unsubscribeClick` | #792 | Reads `time` |
| `setCrosshairPosition` | #792 | |
| `clearCrosshairPosition` | #792 | |

## Chart options

| Entry | Owner | Note |
|---|---|---|
| `autoSize` | #813 | |
| `layout.background` | #813 | |
| `layout.textColor` | #813 | |
| `layout.fontSize` | #813 | The model takes it: it spaces the tick marks |
| `layout.fontFamily` | #813 | |
| `layout.panes.separatorColor` | #813 | Drawn by #812's geometry |
| `layout.panes.separatorHoverColor` | #792 | |
| `grid.vertLines.color` / `grid.horzLines.color` | #813 | Drawn by #812's geometry |
| `crosshair.mode` | #792 | |
| `crosshair.vertLine` / `crosshair.horzLine` (`color`, `visible`, `labelBackgroundColor`) | #792 | |
| `rightPriceScale.borderColor` | #813 | |
| `timeScale.borderColor` | #813 | |
| `timeScale.timeVisible` / `timeScale.secondsVisible` | #811 | |
| `timeScale.rightOffset` | #811 | |
| `timeScale.tickMarkFormatter` | #811 | |
| `localization.locale` | #811 | |
| `localization.timeFormatter` | #813 | Axis label text |
| `handleScroll` / `handleScale` | #792 | |

## Series

| Entry | Owner | Note |
|---|---|---|
| `setData` | #811 | |
| `update` | #811 | |
| `data` | #811 | |
| `dataByIndex(index, mismatch)` | #811 | |
| `priceToCoordinate` | #811 | |
| `coordinateToPrice` | #811 | |
| `priceFormatter` | #811 | |
| `priceScale` | #811 | |
| `getPane` | #811 | |
| `applyOptions` | #811 | |
| `options` | #811 | Read for `priceFormat.minMove` |
| `subscribeDataChanged` / `unsubscribeDataChanged` | #811 | |
| `createPriceLine` | #793 | Options `price`, `color`, `lineWidth`, `lineStyle`, `lineVisible`, `axisLabelVisible`, `title`, `axisLabelColor`, `axisLabelTextColor` |
| `removePriceLine` | #793 | |
| price line `applyOptions` | #793 | |
| `attachPrimitive` | #793 | |
| `detachPrimitive` | #793 | |
| markers `setMarkers` | #793 | |

## Series options

| Entry | Owner | Note |
|---|---|---|
| `priceScaleId` | #811 | |
| `priceFormat` | #811 | `price` (precision, minMove), `volume`, `percent`, `custom` |
| `autoscaleInfoProvider` | #811 | |
| `visible` | #811 | |
| `base` | #811 | Histogram: fitted by the model, drawn by #812 |
| `baseValue` | #812 | |
| `color`, `lineColor`, `topColor`, `bottomColor` | #812 | |
| `upColor`, `downColor`, `borderVisible`, `wickVisible`, `borderUpColor`, `borderDownColor`, `wickUpColor`, `wickDownColor` | #812 | |
| `topLineColor`, `topFillColor1`, `topFillColor2`, `bottomLineColor`, `bottomFillColor1`, `bottomFillColor2` | #812 | |
| `lineWidth`, `lineStyle`, `lineType`, `lineVisible` | #812 | |
| `pointMarkersVisible`, `pointMarkersRadius` | #812 | |
| per-bar colours in data items | #812 | The model keeps every field of an item |
| `lastValueVisible`, `title` | #813 | |
| `priceLineVisible`, `priceLineColor`, `priceLineWidth`, `priceLineStyle` | #813 | Drawn by #812's geometry |
| `crosshairMarkerVisible` | #792 | |
| custom series options (`chartType`, `neutralColor`, `footprintOwns`, `tpoHidden`) | #793 | |

## Pane

| Entry | Owner | Note |
|---|---|---|
| `getHeight` | #811 | |
| `getStretchFactor` | #811 | |
| `setStretchFactor` | #811 | |
| `paneIndex` | #811 | Read through `series.getPane()` |
| `getHTMLElement` | #813 | The pane legends sit in it |

## Time scale

| Entry | Owner | Note |
|---|---|---|
| `getVisibleLogicalRange` | #811 | |
| `setVisibleLogicalRange` | #811 | |
| `getVisibleRange` | #811 | |
| `setVisibleRange` | #811 | |
| `fitContent` | #811 | |
| `logicalToCoordinate` | #811 | |
| `coordinateToLogical` | #811 | |
| `timeToCoordinate` | #811 | |
| `coordinateToTime` | #811 | |
| `timeToIndex` | #811 | |
| `width` | #811 | |
| `applyOptions` | #811 | `barSpacing`, `maxBarSpacing`, `rightOffset`, `secondsVisible`, `tickMarkFormatter` |
| `options` | #811 | Read for `barSpacing` |
| `subscribeVisibleLogicalRangeChange` / `unsubscribeVisibleLogicalRangeChange` | #811 | |
| `subscribeVisibleTimeRangeChange` / `unsubscribeVisibleTimeRangeChange` | #811 | |

## Price scale

| Entry | Owner | Note |
|---|---|---|
| `applyOptions` | #811 | `mode`, `autoScale`, `scaleMargins`, `visible` |
| `options` | #811 | Read for `mode` and `autoScale` |
| `getVisibleRange` | #811 | |
| `setVisibleRange` | #811 | Keeps the library's log-scale behaviour `lib/priceScaleMode.ts` relies on |
| `setAutoScale` | #811 | |
| `width` | #813 | Measured from the axis text |

## What a primitive is given and asked for

| Entry | Owner | Note |
|---|---|---|
| `attached({ chart, series, requestUpdate })` / `detached` | #793 | |
| `updateAllViews` | #793 | |
| `paneViews` with `zOrder` and `renderer` | #793 | |
| `priceAxisViews` / `timeAxisViews` | #793 | |
| `autoscaleInfo` | #793 | |
| `hitTest` | #793 | |
| `useBitmapCoordinateSpace` / `useMediaCoordinateSpace` | #793 | |
