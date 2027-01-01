# Chart engine conformance

One test that every chart engine runs on itself. It walks every entry of the chart inventory,
[`../webgl/API.md`](../webgl/API.md), and fails, naming the entry, on any the engine neither does itself nor leaves to
the shared overlay.

| File | What it holds |
|---|---|
| `types.ts` | The contract: `EngineAdapter`, `ConformanceHarness`, `MountedChart` |
| `conformance.ts` | `describeConformance`, `allNative` and one probe per entry |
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

A harness's `mount` gives a chart of 800 by 400 pixels with:

- `flush()`: run pending frames and timers until the chart is at rest;
- `pointer.move(x, y)` and `pointer.click(x, y)`: the user's mouse over the first pane;
- `drawnText()`: the texts written on screen since the last call. The suite sees what a chart shows only through this
  (axis and price line labels, titles, marker texts), so an engine that writes text by other means must report it here.

## `provides`

`provides` maps every entry to who delivers it: `'native'` (the engine) or `'overlay'` (the shared overlay over it).
An entry's key is its exact text in the first column of `API.md`, with the section before it where several sections
have that text: `` '`setData`' ``, but `` 'Series: `applyOptions`' ``.

Start from `allNative()` and name the exceptions:

```ts
provides: { ...allNative(), '`createPriceLine`': 'overlay' }
```

An `overlay` entry shows as a skipped test, "left to the overlay host", and does not fail. To move an entry from
`overlay` to `native`, implement it in the engine and delete its line: the suite then probes it.

## A new row in `API.md`

Add its probe to `PROBES` in `conformance.ts`, under its key. Without one the suite fails on every engine. A probe must
fail on an engine that ignores the call: check that a value or a drawing differs from what was there before.

Whether methods throw after `remove()` differs between engines, so it belongs in each engine's own tests.
