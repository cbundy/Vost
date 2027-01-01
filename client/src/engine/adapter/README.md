# Chart engine conformance

One test that every chart engine runs on itself. It walks every entry of the chart inventory,
[`../webgl/API.md`](../webgl/API.md), and fails, naming the entry, on any the engine neither does itself nor leaves to
the shared overlay.

| File | What it holds |
|---|---|
| `types.ts` | The contract: `EngineAdapter`, `ConformanceHarness`, `MountedChart`, `OverlaySurface` |
| `overlay.ts` | `withOverlay` and `surfaceFromChart`, the drawing layer over an engine's chart |
| `overlayPriceLines.ts`, `overlayCustomSeries.ts` | Price lines and custom series on that layer |
| `paneViews.ts`, `primitives/` | How primitives are run and drawn, which the overlay and our own engine share |
| `conformance.ts` | `describeConformance`, `allNative`, `absentEntries` and one probe per entry |
| `apiEntries.ts` | The parser of `API.md` and the keys of its entries |
| `testing/chartDom.ts` | The DOM emulator setup and harness for an engine that draws into a real element |
| `conformance.test.ts` | The suite's own tests, with broken stand-in engines |

Nothing here imports our own engine, so that another engine's test does not carry it (`conformance.test.ts` checks).

## Running it on an engine

Write a test file beside the engine. `lightweightCharts.conformance.test.ts` is the example for an engine that draws
into a real element:

```ts
// @vitest-environment happy-dom
let dom: ReturnType<typeof setupChartDom>;
beforeAll(() => {
  dom = setupChartDom();
});
afterAll(() => dom.restore());

const adapter: EngineAdapter = { createChart, createSeriesMarkers, provides: allNative() };

describeConformance('my engine', domHarness(() => dom, adapter, paneElement), adapter);
```

`paneElement(chart)` names the element on which the engine hears the mouse over its first pane.

`chartDom.ts` gives a 2D context that records text, a device pixel ratio of 2, fake timers that drive animation frames,
and no WebGL: an engine that needs WebGL or WASM stubs that itself. An engine with its own test browser writes its
`ConformanceHarness` instead, as [`../webgl/conformance.test.ts`](../webgl/conformance.test.ts) does.

A harness's `mount(options, engine)` makes the chart with `engine.createChart`, which is the adapter's, wrapped in the
overlay where the adapter leaves an entry to it. It gives a chart of 800 by 400 pixels with:

- `flush()`: run pending frames and timers until the chart is at rest. An engine that starts up asynchronously may
  return a promise, which the suite waits for (`../ferrochart/conformance.test.ts`);
- `pointer.move(x, y)` and `pointer.click(x, y)`: the user's mouse over the first pane;
- `drawnText()`: the texts written on screen since the last call. The suite sees what a chart shows only through this
  (axis and price line labels, titles, marker texts), so an engine that writes text by other means must report it here.

## `provides`

`provides` maps every entry to who delivers it: `'native'` (the engine), `'overlay'` (the shared overlay over it) or
`'absent'` (neither).
An entry's key is its exact text in the first column of `API.md`, with the section before it where several sections
have that text: `` '`setData`' ``, but `` 'Series: `applyOptions`' ``.

Start from `allNative()` and name the exceptions:

```ts
provides: { ...allNative(), '`createPriceLine`': 'overlay' }
```

An adapter with an `overlay` entry is run wrapped in `withOverlay`, with its `overlaySurface` or else
`surfaceFromChart`, and every entry is probed on that chart: an `overlay` entry fails when the overlay does not deliver
it, and a `native` one when the overlay does not pass it through. Only the entries with `yes` in the "Overlay" column of
`API.md` can be left to it. `overlay.conformance.test.ts` runs lightweight-charts this way, with those entries taken
away. To move an entry from `overlay` to `native`, implement it in the engine and delete its line.

### Absent entries

Mark an entry `'absent'` only where neither the engine nor the overlay can deliver it, such as a feature the engine
sells separately and is run without. An entry with `yes` in the "Overlay" column of `API.md` is never `absent`: its
check fails and says to mark it `overlay`. The engine must still accept the call, because the app makes it.

The check is titled `<key> (absent)`, so the test output lists every gap of an engine. It runs the entry's probe:

- it passes when the probe fails on an assertion, so the calls returned and the entry is missing;
- it fails when a call throws, or gives nothing where the app expects an object: the app would crash there;
- it fails when the probe passes: the engine delivers the entry now, so mark it `native` or `overlay`.

`absentEntries(adapter)` returns the absent keys in `provides` order, for a test that holds an engine's own list of
gaps (in its README) to what its adapter declares.

## The overlay

`withOverlay(engine, surfaceFor, options)` returns a `ChartEngine` whose charts have primitives (`attachPrimitive` on series and
panes, and so the library's series markers), price lines and custom series, drawn on 2D canvases laid over the engine's
chart: one over each pane and each axis, which the pointer passes through. Every other call reaches the engine.

An engine that draws some custom series itself claims them with `ownsCustomSeries(view, options)`, given in `options`
of `withOverlay` and on its adapter. Where it answers true, `addCustomSeries(view, options, paneIndex)` reaches the
engine, and the overlay treats the series it returns like one of `addSeries`: the engine draws and fits it, and the
overlay still gives it primitives, markers and price lines. The overlay draws every other custom series itself.

A surface may also name areas the overlay leaves clear (`keepClear`), such as the brand mark an engine's licence says
nothing may cover: they are cleared on every canvas after everything is drawn.

What the overlay needs to know of the engine's chart is an `OverlaySurface` (`types.ts`): where each pane and axis is,
the time and price coordinates, each series' data, when to draw again, and a way to set a series'
`autoscaleInfoProvider`. The default, `surfaceFromChart`, reads all of it from the public chart API (`panes`,
`getHTMLElement`, `paneSize`, `priceScale(...).width`, the time scale, `priceToCoordinate`, `subscribeDataChanged`), so an
engine that does those natively writes no surface. An engine whose API cannot answer one of them gives its own as
`surfaceFor`, and as `overlaySurface` on its adapter. Panes may share the `element` that hears the mouse: the pointer's
place within it says which pane it is over. `panes()` and `getPane()` must give the same object for the same
pane each time, as the library's do.

What an overlay cannot do from outside an engine:

- everything it draws lies over the engine's chart, a primitive's `bottom` views included;
- its axis labels do not widen the engine's axes, and do not move apart from one another or from the engine's;
- `takeScreenshot` is the engine's, without what the overlay drew;
- a custom series the overlay draws has no last value label or price line of its own.

## A new row in `API.md`

Add its probe to `PROBES` in `conformance.ts`, under its key. Without one the suite fails on every engine. A probe must
fail on an engine that ignores the call: check that a value or a drawing differs from what was there before.

Whether methods throw after `remove()` differs between engines, so it belongs in each engine's own tests.
