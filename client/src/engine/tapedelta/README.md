# The TapeDelta adapter

The chart engine of `/webgl6`: an `IChartApi` on one [TapeDelta](https://tapedelta.io) chart
(`kline-orderbook-chart`, pinned in `package.json`), run without a licence key.

## What TapeDelta draws

- The price pane: the app's main series, as the TapeDelta kind nearest the chart type (`SERIES_KINDS` in `look.ts`), fed
  from its own bars. Volume Bars, Volume Footprint and Time Price Opportunity draw plain candles, HLC Area a plain area.
- TapeDelta's own volume, while the app has a series on its volume scale. Its colours and average line are TapeDelta's.
- Its price and time axes, grid, crosshair, last price line and brand mark, in the app's colours and time zone.

The time scale's ranges and coordinates, the series' price coordinates, the crosshair subscription, pan and zoom, resize
and screenshot work. TapeDelta's horizontal axis is time; `time.ts` turns it into the app's bar indexes.

## What is inert so far

`inertMembers` in `inert.ts` names every member that accepts its call, draws nothing and answers with an empty value or
another stand-in: indicator and Pine series, sub panes, price lines, markers, primitives (so drawings, trade lines and
the options and order flow overlays), click subscriptions (so picking a replay start on the chart), moving the crosshair
from code, and price scale settings (so the log, percent and auto buttons). Pine `barcolor()` is not applied, and the
indicator rows of the legend show no values.

## The licence terms the adapter keeps

TapeDelta is commercial software; its free tier may be used in an application under sections 4 and 5 of its `LICENSE`.

- No licence key is passed.
- The brand mark is not removed, hidden or obscured, and nothing of the app is placed over it.
- Only members declared in the package's `index.d.ts` are used.
- No reverse engineering.
- No worker-mode panel is used, so no font is fetched from Google and the chart makes no outside request.

Read the `LICENSE` of the new version before moving the pin.

## How it is tested

`adapter.test.ts` runs the real engine: its WebAssembly from the package, in happy-dom, over a WebGL2 context that accepts
every call and draws nothing. It proves what the engine is asked and what it answers; what it paints is only seen in the
`engine-pages` capture.
