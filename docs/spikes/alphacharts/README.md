# alphacharts as a chart engine

What was learnt building the base of the adapter in `client/src/engine/alphacharts/` on `@alphacharts/core` 0.1.3
(#883), and how the rest (#884 on) is to be built.

| Here | What it is |
|---|---|
| `browser/` | The adapter under the shared overlay, and the library beside it, in headless Chromium: `node docs/spikes/alphacharts/browser/run.mjs`; it writes `evidence/adapter-in-chromium.png` and prints `evidence/browser-output.json` |

![The adapter in Chromium: candles with the brand mark, a second pane, an overlay price line, a series title and a set crosshair](evidence/adapter-in-chromium.png)

## 1. Running the real alphacharts in tests

No stub of the library or of WebGL. happy-dom gives no WebGL context, so `renderer: "auto"` (the default, which the
adapter keeps) falls back to alphacharts' own Canvas2D renderer. `testing/alphaDom.ts` adds, on top of the kit's
`chartDom.ts` (the 2D recorder and fake timers):

- a `getBoundingClientRect` for elements, as nothing is laid out and alphacharts sizes itself from it;
- `Path2D`, which the Canvas2D renderer and the brand mark draw with;
- pointer capture, which the input handling asks for.

The layout, scales, data, events, errors and every text are then the real ones. **This cannot show:**

- any pixel: what is drawn, in which colour, or whether a screenshot is blank;
- the WebGL renderer, which is what a browser runs: its shaders, context loss, and that a screenshot reads the WebGL
  canvas;
- real layout, text widths and resizing (`ResizeObserver` does nothing).

The browser run covers the first two in part (Chromium with SwiftShader, `renderer` answers `webgl`, the screenshot has
many colours). A production Vite build of the library works, although its `package.json` says it has no side effects.

## 2. Pane and axis rectangles

| Rectangle | From |
|---|---|
| Plot width | `paneWidth()` |
| Price axis widths | `priceAxisWidth("left" / "right")` |
| A pane's height | A plugin's `PluginApi.paneView(i).height`; `paneCount` counts the panes |
| A pane's top | Not told: the heights above it plus a 1 px separator for each. The browser run checks it against `region(x, y)` |
| Time axis | What is left of the chart's height under the last pane |

There are no pane elements: one element takes all the pointer events, and `region(x, y)` says what is under a point.
`surface.ts` gives these to the shared overlay.

alphacharts lays out in its next frame. `Chart.render(7)` (public) paints what is waiting, which the adapter does before
a read that depends on the layout, so that coordinates and widths answer at once as lightweight-charts' do.

## 3. Entries of `API.md` with no equivalent

"Overlay" is the shared overlay (`engine/adapter/overlay.ts`). "Series type" is one registered with
`registerSeriesType`, which needs a WebGL renderer and a Canvas2D one.

The library's own series renderers and GL helpers are not public: a type is handed only the context's `GLContext`, whose
`program()` compiles and caches shaders, and brings its own. The adapter's types (`seriesTypes/`: line, area and candle)
take our engine's shaders and its line and candle geometry. The WebGL path is checked by the browser run below, which
counts the pixels of each look; the Canvas2D path by the tests.

| `API.md` entry | alphacharts gives | How it is built |
|---|---|---|
| `BaselineSeries`, `baseValue`, the six baseline colours | No baseline type | **Built**: the adapter's `vost-baseline` series type, both renderers, checks covered |
| `localization.timeFormatter`, `timeScale.tickMarkFormatter` | `timeLabel(time, "tick" / "crosshair")`, which replaces both texts at once | **Built** (native), checks covered: the adapter writes the other one as lightweight-charts would |
| `localization.locale` | `locale` | **Built** (native): passed on when the chart is made and on `applyOptions`. The app's formatters get it too |
| Price formatters (`priceFormat`, `priceFormatter`) | `priceFormat: { type: "custom" }` | **Built** (native): every series is given the app's own formatter |
| `setCrosshairPosition`, `clearCrosshairPosition` | Nothing public | **Built** (native): `Chart.setCrosshair`, which is not in the public types, with source `sync` so that the magnet leaves the price alone. A time with no bar clears it |
| Reading and setting a price scale's range | Options only | **Built**: the range is read off `chart.panes[i].scales` (not public); a held range goes back through the series' `autoscale` option |
| `autoscaleInfoProvider`, a primitive's `autoscaleInfo` | A series' `autoscale` option | **Built** (native). Margins an `autoscaleInfoProvider` returns are not applied |
| `lineType` Curved | Straight lines only, no steps either | **Built**: the adapter's `vost-line` and `vost-area` series types draw line and area series, and `vost-baseline` its line the same way, Simple, WithSteps and Curved |
| `lineStyle` of a series | Solid only | **Built**: the same series types, all five styles, and `lineVisible` |
| `pointMarkersVisible` / `pointMarkersRadius`, `crosshairMarkerVisible` | Neither | **Built**: point markers in the series types; crosshair dots, with their radius and colours, through a plugin's `drawPane` |
| `priceLineColor` / `priceLineWidth` / `priceLineStyle` | `priceLineVisible`: one look, which takes no colour, width or style | **Built**: alphacharts' line is always off, and the adapter's own pane primitive (`priceLine.ts`) on each series draws the line at the last value, every width and style. Its own `createPriceLine` takes 1 or 2 px only, so it is not used |
| Border colours, per-bar wick and border colours | No borders; a bar's `color` paints the whole candle | **Built**: the adapter's `vost-candles` series type draws every candlestick series with our engine's candle geometry. alphacharts keeps a bar's `color` through `setData` and `update` that name none, so the adapter clears it |
| `takeScreenshot` | Nothing | **Built** (native): paint, then copy the chart's canvases in one task, while the WebGL buffer still holds. The overlay's drawings are not in it |
| Primitives in the lightweight-charts shape (`attachPrimitive`, `attached`, `paneViews`, axis views, `hitTest`, the coordinate spaces) | Its own `PanePrimitive`: one context per pane, no `zOrder`, no time axis views | Overlay |
| `createSeriesMarkers`, markers `setMarkers` | `series.setMarkers`, which **throws** for a time that is not a bar of the series, and has no `inBar` or `atPrice*` positions | Overlay: lightweight-charts draws a marker between bars, so the native call cannot stand for it |
| `createPriceLine` | `createPriceLine`, 1 or 2 px wide | Overlay, which takes every option the app sets |
| `addCustomSeries`, custom series options | Series types only, not lightweight-charts' pane views | Overlay |
| `grid.vertLines.color` apart from `grid.horzLines.color` | One `theme.grid` | Cannot be built natively; the horizontal colour is drawn. A plugin cannot draw under the series |
| `layout.panes.separatorColor` / `separatorHoverColor`, `rightPriceScale.borderColor`, `timeScale.borderColor` | One `theme.border`, no hover colour | Cannot be built apart; the price axis' colour is drawn for all |
| `crosshair.vertLine` apart from `horzLine` | One line colour, style, width and label colour | Cannot be built apart; the vertical line's are drawn. `horzLine.labelVisible` is applied, `vertLine.labelVisible` is not |
| `addPane`, `removePane`, `panes` | Panes come with the series on them; only trailing empty ones are dropped | Built: the adapter keeps the pane list, holds a pane without an app series with a hidden series, and moves the series below a removed pane up with their `pane` option, taking each pane's stretch and price scales along |
| `getStretchFactor` / `setStretchFactor` | `setPaneStretch`, no getter | Built natively; read off `chart.panes[i].stretch`, which a dragged separator changes |
| `getHTMLElement` | No pane elements | Built: the adapter lays a box over each pane, with the helper the FerroChart adapter uses |
| `handleScroll` / `handleScale` by input | `interaction.pan` / `zoom` / `kinetic` | Native, coarser: any scroll input on turns panning on, wheel or pinch turns zooming (and axis dragging) on |

## What else differs

- **Whitespace**: alphacharts refuses an item with no value. The adapter keeps the times no series draws at on a hidden
  series, so that they stay on the time axis. The adapter's line, area and baseline types break at their series' own whitespace
  (lightweight-charts and our WebGL engine join over it) and join over times only other series have.
- **Bars** whose high or low does not hold open and close are refused; the adapter widens what it hands over.
- **Colours** must be `#hex` or `rgb()`; the adapter converts others through a canvas.
- `minBarSpacing`, `fixLeftEdge`, `fixRightEdge` and `shiftVisibleRangeOnNewBar` are not applied; a visible range set on
  a chart that is not on screen is lost.
- alphacharts' keyboard keys are off, as lightweight-charts has none.

## What it takes from inside alphacharts

`chart.setCrosshair` and `chart.panes` (a scale's `min`, `max`, `base`, `ranged`, `options`) and `chart.panes[i].stretch`. A test
in `chart.test.ts` fails if any of them moves, which is why the version is pinned.
