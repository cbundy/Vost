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

The chart object is `createWebglChart` in `chart.ts`. `done` in the last column: the entry works on it.

## Members that throw

Calling one throws `<member> is not implemented yet in the WebGL engine (<owner>)`; nothing is silently ignored.

- Not used by the app: `chart.swapPanes`, `horzBehaviour`; `series.setSeriesOrder`, `barsInLogicalRange`, `pop`,
  `lastValueData`, `update` with `historicalUpdate`; `pane.setHeight`, `moveTo`, `setPreserveEmptyPane`;
  `timeScale.scrollToPosition`, `resetTimeScale`, `subscribeSizeChange` / `unsubscribeSizeChange`; a
  `layout.background` other than `ColorType.Solid`.

After `remove()`, every method of the chart and of the objects it handed out throws.

## Where the model differs from lightweight-charts

- Times are UTC timestamps in seconds only (the app uses no business days or date strings).
- `removePane` also removes the series still in the pane. The library leaves them orphaned, holding their data; the
  app already treats removing such a series afterwards as "already gone".
- Ranges and events change on the call, not on the next frame.

## Where interaction differs from lightweight-charts

- `setCrosshairPosition` and `clearCrosshairPosition` tell the crosshair subscribers, with no `sourceEvent`; the
  library tells no one.
- The series under the pointer is not drawn on top of the others (`hoveredSeriesOnTop`), so that moving the pointer
  redraws only the overlay.
- The wheel zooms around the bar under the cursor also with a left price axis (the library is off by its width), and
  shift + wheel scrolls sideways in every browser.
- A drag takes hold at its first move past the click slop, not at its second.
- A touch the browser takes back (`touchcancel`) ends the gesture; the library ignores the next touches after one.
- A tap on an element the app put in a pane keeps the browser's own click.
- A primitive's renderer is passed `isHovered` and, for the hovered source, what its `hitTest` answered. The library
  passes its drawing utilities there instead, which no renderer of the app reads.
- A price line given an empty `color` takes the colour of the series' own price line.
- A custom series' renderer is passed `isHovered` when the series or its price line is hovered, not when a primitive
  attached to it is.

## Module (`lib/chartEngine.ts`)

| Entry | Owner | Note | On the chart object |
|---|---|---|---|
| `createChart` | #813 | Six callers | done |
| `createSeriesMarkers` | #793 | The library's own primitive, run on an engine series; `lib/chartEngine.ts` pairs it with `createChart` at the engine switch | done |
| `CandlestickSeries` | #812 | | done |
| `BarSeries` | #812 | | done |
| `LineSeries` | #812 | | done |
| `AreaSeries` | #812 | | done |
| `HistogramSeries` | #812 | | done |
| `BaselineSeries` | #812 | | done |
| `customSeriesDefaultOptions` | #793 | | done |
| `ColorType.Solid` | #813 | | done |
| `CrosshairMode.Normal` | #792 | Magnet (the default), Hidden and MagnetOHLC too | done |
| `LineStyle` | #812 | Solid, Dotted, Dashed | done |
| `LineType` | #812 | Simple, WithSteps, Curved | done |
| `MismatchDirection` | #811 | | done |
| `PriceScaleMode` | #811 | | done |

## Chart

| Entry | Owner | Note | On the chart object |
|---|---|---|---|
| `addSeries(definition, options, paneIndex)` | #811 | | done |
| `addCustomSeries(view, options)` | #793 | The main price series; the model reads it through `CustomSeriesReader` | done |
| `removeSeries` | #811 | Drops a pane it empties | done |
| `addPane` | #811 | | done |
| `removePane` | #811 | | done |
| `panes` | #811 | | done |
| `paneSize` | #811 | | done |
| `priceScale(id, paneIndex)` | #811 | `right`, `volume` and Pine's overlay ids | done |
| `timeScale` | #813 | The accessor; its methods are below | done |
| `applyOptions` | #813 | | done |
| `options` | #813 | Read for `localization.timeFormatter` | done |
| `remove` | #813 | | done |
| `takeScreenshot` | #813 | | done |
| `subscribeCrosshairMove` / `unsubscribeCrosshairMove` | #792 | Reads `time`, `point`, `seriesData`, `paneIndex`, `sourceEvent` | done |
| `subscribeClick` / `unsubscribeClick` | #792 | Reads `time` | done |
| `setCrosshairPosition` | #792 | | done |
| `clearCrosshairPosition` | #792 | | done |

## Chart options

| Entry | Owner | Note | On the chart object |
|---|---|---|---|
| `autoSize` | #813 | | done |
| `layout.background` | #813 | | done |
| `layout.textColor` | #813 | | done |
| `layout.fontSize` | #813 | The model takes it: it spaces the tick marks | done |
| `layout.fontFamily` | #813 | | done |
| `layout.panes.separatorColor` | #813 | Drawn by #812's geometry | done |
| `layout.panes.separatorHoverColor` | #792 | | done |
| `grid.vertLines.color` / `grid.horzLines.color` | #813 | Drawn by #812's geometry | done |
| `crosshair.mode` | #792 | | done |
| `crosshair.vertLine` / `crosshair.horzLine` (`color`, `visible`, `labelBackgroundColor`) | #792 | `width`, `style` and `labelVisible` too | done |
| `rightPriceScale.borderColor` | #813 | | done |
| `timeScale.borderColor` | #813 | | done |
| `timeScale.timeVisible` / `timeScale.secondsVisible` | #811 | | done |
| `timeScale.rightOffset` | #811 | | done |
| `timeScale.tickMarkFormatter` | #811 | | done |
| `localization.locale` | #811 | | done |
| `localization.timeFormatter` | #813 | Writes the crosshair's time label | done |
| `handleScroll` / `handleScale` | #792 | Objects or booleans; `kineticScroll` too | done |

## Series

| Entry | Owner | Note | On the chart object |
|---|---|---|---|
| `setData` | #811 | | done |
| `update` | #811 | | done |
| `data` | #811 | | done |
| `dataByIndex(index, mismatch)` | #811 | | done |
| `priceToCoordinate` | #811 | | done |
| `coordinateToPrice` | #811 | | done |
| `priceFormatter` | #811 | | done |
| `priceScale` | #811 | | done |
| `getPane` | #811 | | done |
| `applyOptions` | #811 | | done |
| `options` | #811 | Read for `priceFormat.minMove` | done |
| `subscribeDataChanged` / `unsubscribeDataChanged` | #811 | | done |
| `createPriceLine` | #793 | Options `price`, `color`, `lineWidth`, `lineStyle`, `lineVisible`, `axisLabelVisible`, `title`, `axisLabelColor`, `axisLabelTextColor` | done |
| `removePriceLine` | #793 | | done |
| price line `applyOptions` | #793 | | done |
| `attachPrimitive` | #793 | | done |
| `detachPrimitive` | #793 | | done |
| markers `setMarkers` | #793 | | done |

## Series options

| Entry | Owner | Note | On the chart object |
|---|---|---|---|
| `priceScaleId` | #811 | | done |
| `priceFormat` | #811 | `price` (precision, minMove), `volume`, `percent`, `custom` | done |
| `autoscaleInfoProvider` | #811 | | done |
| `visible` | #811 | | done |
| `base` | #811 | Histogram: fitted by the model, drawn by #812 | done |
| `baseValue` | #812 | | done |
| `color`, `lineColor`, `topColor`, `bottomColor` | #812 | | done |
| `upColor`, `downColor`, `borderVisible`, `wickVisible`, `borderUpColor`, `borderDownColor`, `wickUpColor`, `wickDownColor` | #812 | | done |
| `topLineColor`, `topFillColor1`, `topFillColor2`, `bottomLineColor`, `bottomFillColor1`, `bottomFillColor2` | #812 | | done |
| `lineWidth`, `lineStyle`, `lineType`, `lineVisible` | #812 | | done |
| `pointMarkersVisible`, `pointMarkersRadius` | #812 | | done |
| per-bar colours in data items | #812 | The model keeps every field of an item | done |
| `lastValueVisible`, `title` | #813 | | done |
| `priceLineVisible`, `priceLineColor`, `priceLineWidth`, `priceLineStyle` | #813 | Drawn by #812's geometry | done |
| `crosshairMarkerVisible` | #792 | | done |
| custom series options (`chartType`, `neutralColor`, `footprintOwns`, `tpoHidden`) | #793 | | done |

## Pane

| Entry | Owner | Note | On the chart object |
|---|---|---|---|
| `getHeight` | #811 | | done |
| `getStretchFactor` | #811 | | done |
| `setStretchFactor` | #811 | | done |
| `paneIndex` | #811 | Read through `series.getPane()` | done |
| `getHTMLElement` | #813 | The pane legends sit in it | done |

## Time scale

| Entry | Owner | Note | On the chart object |
|---|---|---|---|
| `getVisibleLogicalRange` | #811 | | done |
| `setVisibleLogicalRange` | #811 | | done |
| `getVisibleRange` | #811 | | done |
| `setVisibleRange` | #811 | | done |
| `fitContent` | #811 | | done |
| `logicalToCoordinate` | #811 | | done |
| `coordinateToLogical` | #811 | | done |
| `timeToCoordinate` | #811 | | done |
| `coordinateToTime` | #811 | | done |
| `timeToIndex` | #811 | | done |
| `width` | #811 | | done |
| `applyOptions` | #811 | `barSpacing`, `maxBarSpacing`, `rightOffset`, `secondsVisible`, `tickMarkFormatter` | done |
| `options` | #811 | Read for `barSpacing` | done |
| `subscribeVisibleLogicalRangeChange` / `unsubscribeVisibleLogicalRangeChange` | #811 | | done |
| `subscribeVisibleTimeRangeChange` / `unsubscribeVisibleTimeRangeChange` | #811 | | done |

## Price scale

| Entry | Owner | Note | On the chart object |
|---|---|---|---|
| `applyOptions` | #811 | `mode`, `autoScale`, `scaleMargins`, `visible` | done |
| `options` | #811 | Read for `mode` and `autoScale` | done |
| `getVisibleRange` | #811 | | done |
| `setVisibleRange` | #811 | Keeps the library's log-scale behaviour `lib/priceScaleMode.ts` relies on | done |
| `setAutoScale` | #811 | | done |
| `width` | #813 | Measured from the axis text | done |

## What a primitive is given and asked for

| Entry | Owner | Note | On the chart object |
|---|---|---|---|
| `attached({ chart, series, requestUpdate })` / `detached` | #793 | No `series` for a pane primitive | done |
| `updateAllViews` | #793 | | done |
| `paneViews` with `zOrder` and `renderer` | #793 | | done |
| `priceAxisViews` / `timeAxisViews` | #793 | `priceAxisPaneViews` / `timeAxisPaneViews` too | done |
| `autoscaleInfo` | #793 | | done |
| `hitTest` | #793 | | done |
| `useBitmapCoordinateSpace` / `useMediaCoordinateSpace` | #793 | | done |
