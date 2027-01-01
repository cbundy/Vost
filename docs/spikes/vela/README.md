# Vela: how to draw more than the market series

Question: Vela draws one series, its market data. How can the [Vela adapter](../../../client/src/engine/vela/README.md)
draw further series (line, area, histogram, baseline, bar, candle) on the price pane and on panes of their own?

Probed on `@luxalgo/vela` 0.11.13 by [`probe.test.ts`](probe.test.ts):

```sh
npx vitest run --config docs/spikes/vela/vitest.config.ts --silent=false
```

## Findings

| Question | Finding |
|---|---|
| Does Vela run in the test DOM? | Yes, under happy-dom on the canvas2d backend, with the fake canvas of `engine/adapter/testing/chartDom.ts`. Its stylesheet injection needs happy-dom's `document` to pass `instanceof Document`, which that setup now does. |
| Data without a provider | The chart's market load waits for good, `ready()` never resolves, and native indicators, which await it, never start. With `data` given at construction it resolves. |
| Native indicator series | Line, area, histogram, bar and candle draw on the price pane (on a scale of their own) and on a pane of their own. There is no baseline kind. |
| Renderer layer | Can draw a baseline with the pane's coordinates and scale. A pane with no indicator series is not fitted to what a layer draws, so the layer would have to fit its own scale. |
| Margins | One pair of price margins for the whole chart. No margins per scale and no `autoscaleInfoProvider`. |
| Coordinates outside a paint | Read from the renderer's `coords` and each pane's `scale` and `bounds`. A scale is only as new as the last paint; `scheduler.flushNow` makes it current at once. |
| Panes without an indicator | `renderer.ensurePane`, `setPaneHeightWeight` and `removePane` make and drop a pane synchronously. |

## Path for the next part

Draw further series with the kit's **overlay custom series** (`engine/adapter/overlayCustomSeries.ts`) over a Vela pane
made with `renderer.ensurePane`, not with native indicators:

- the app needs margins per price scale, `autoscaleInfoProvider` and baseline series, which native indicators lack;
- the chart API is synchronous, and native indicators start only after a market load that the adapter never completes,
  and take index-aligned arrays emitted again on every change.

The overlay draws on a scale the series owns, so the adapter will have to keep that scale (range, margins, axis) for a
pane Vela makes empty. Vela still owns the panes, the time scale and the market series.

## Speed of `/webgl2`

`/webgl2` runs the app on the [Vela adapter](../../../client/src/engine/vela/README.md). **On this machine it is slower
than `/` in gestures, and slower than `/webgl` on most of them with the heavy chart.** Switching symbol or timeframe is
often quicker than on both, except at CPU 4x on the light chart, where it takes 1.3 to 2.7 times as long as on
`/webgl`.

The `chart-perf` slices and method of [the WebGL engine's spike](../webgl-engine/README.md#method), with
`CHART_PERF_PATH=/webgl2` (raw results in `docs/evidence/chart-perf-webgl2-*/`):

```sh
CHART_PERF_PATH=/webgl2 CHART_PERF_ONLY=<slice> timeout 290 npm run -s e2e:capture -- chart-perf --slug chart-perf-webgl2-<name>
```

Times in milliseconds as **`/` / `/webgl` / `/webgl2`**. The first two are that spike's runs, made some hours earlier on
the same shared container (software rendering, load average 4 to 12 during the `/webgl2` runs), so read only the large
differences.

| Chart, CPU | Interaction | frame p95 | longest task | settle median |
|---|---|---|---|---|
| light, 1x | pan | 17 / 100 / 67 | 0 / 147 / 94 | |
| light, 1x | drag a drawing | 17 / 50 / 64 | 0 / 70 / 126 | |
| light, 1x | symbol switch | | | 136 / 113 / 73 |
| light, 4x | pan | 50 / 100 / 133 | 70 / 121 / 217 | |
| light, 4x | symbol switch | | | 122 / 235 / 524 |
| light, 4x | Bars change | | | 482 / 870 / 1522 |
| heavy, 1x | pan | 33 / 50 / 117 | 0 / 128 / 144 | |
| heavy, 1x | zoom | 17 / 50 / 195 | 0 / 69 / 385 | |
| heavy, 1x | crosshair | 17 / 67 / 107 | 52 / 94 / 146 | |
| heavy, 1x | drag a drawing | 17 / 50 / 226 | 0 / 83 / 270 | |
| heavy, 1x | symbol switch | | | 682 / 1245 / 460 |
| heavy, 4x | pan | 120 / 317 / 734 | 143 / 391 / 744 | |
| heavy, 4x | drag a drawing | 117 / 183 / 433 | 135 / 252 / 399 | |
| heavy, 4x | symbol switch | | | 3501 / 3513 / 2582 |

The CPU profiles of the heavy chart's gestures (`chart-perf-attribution-desktop.txt` in those folders) put the most
time of the adapter's own in fitting the price scales (`between`, `series.ts`) and in reading the pane bounds
(`measure`, `panes.ts`). Those are where to look first if the page is to be made faster.
