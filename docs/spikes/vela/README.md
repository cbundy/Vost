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
