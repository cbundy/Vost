# Our WebGL chart engine against lightweight-charts

Spike for issue #794 (epic #782). `/webgl` runs the whole app on Vost's own engine (`client/src/engine/webgl/`); `/` runs
it on lightweight-charts. This measures whether the own engine is faster, and records what still differs.

## Verdict

**On this machine the own engine is not faster. It is slower, so nothing measured here argues for moving the main page
to it.**

- **Gestures and idle:** at CPU 1x the main page holds most pans, zooms and crosshair sweeps at 16.7-33 ms (p95); `/webgl`
  is at 33-100 ms, with long tasks of up to 216 ms. The one-second bar countdown alone repaints the whole chart, which
  gives `/webgl` long tasks of 86-198 ms on an idle chart, where the main page has none at CPU 1x.
- **At CPU 4x** the gap widens: on the heavy chart `/webgl` pans, zooms and sweeps the crosshair at 250-330 ms (p95)
  against 83-120 ms.
- **Switches** (symbol, timeframe, bars) settle about as fast in some rows and take up to 2.6 times as long in others. The
  worst include the Bars change (light 4x: 870 against 482 ms; heavy 4x: 3035 against 1705 ms) and the symbol switch on the
  light chart at 4x (370 against 141 ms). The two symbol switches on the light chart at 1x were quicker on `/webgl`.

**What this means for a real machine: not much either way.** The browser was headless Chromium with **software WebGL**
(ANGLE on SwiftShader): there was no graphics card, so the processor did the GPU's work. A CPU profile of a light-chart
pan shows where that costs: the engine's own JavaScript is small, and the main thread's time is in `texImage2D` (it
uploads the 2D canvas that drawings and other primitives are painted on as a texture, each frame) and in native code
outside any script. Both are the work a graphics card exists to do. So these numbers say that `/webgl` is clearly worse
on a machine without a usable GPU (a virtual machine, a remote desktop, a blocklisted driver), and say nothing about a
machine with one. Measure there before deciding anything about the main page.

## Method

The same `chart-perf` slices, each run on `/` and then at once on `/webgl` on the same machine:

```sh
CHART_PERF_ONLY=<slice> timeout 290 npm run -s e2e:capture -- chart-perf --slug chart-perf-main-<name>
CHART_PERF_PATH=/webgl CHART_PERF_ONLY=<slice> timeout 290 npm run -s e2e:capture -- chart-perf --slug chart-perf-webgl-<name>
```

| `<name>` | `<slice>` |
|---|---|
| `light1` | `light:1` |
| `light4-gestures` | `light:4:idle,idle-countdown-off,pan,zoom,crosshair,draw-trend-line,drag-drawing` |
| `light4-switches` | `light:4:symbol-switch-away,symbol-switch-back,tf-1d-to-1h,tf-1h-to-1d,bars-1000-to-20000` |
| `heavy1-gestures`, `heavy4-gestures` | `heavy:<1 or 4>:pan,zoom,crosshair` |
| `heavy1-drawing`, `heavy4-drawing` | `heavy:<1 or 4>:idle,idle-countdown-off,draw-trend-line,drag-drawing` |
| `heavy1-switches`, `heavy4-switches` | `heavy:<1 or 4>:` the five switches of `light4-switches` |

Together they are every row of a full run. The charts and how each number is taken are described in
[chart-responsiveness](../chart-responsiveness/README.md#method). Raw results are in
`docs/evidence/chart-perf-main-*/` and `docs/evidence/chart-perf-webgl-*/`.

- Commit `566682fd`, 2026-12-31, `HeadlessChrome` from Playwright, Linux.
- A shared container with a quota of 8 CPUs and other work running: load average 2 to 12 during the runs. Each pair ran
  back to back, but one run per page is not enough to read small differences; read only the large ones.

## Results

All times in milliseconds, as **main page / `/webgl`**. `-` means the measurement has no such number for that row.

### Light chart, CPU 1x

| Interaction | frame median | frame p95 | worst frame | frames > 50 ms | longest task | settle median |
|---|---|---|---|---|---|---|
| idle | 17 / 17 | 17 / 17 | 33 / 116 | 0 / 15 | 0 / 131 | - / - |
| idle-countdown-off | 17 / 17 | 17 / 17 | 17 / 33 | 0 / 0 | 0 / 0 | - / - |
| pan | 17 / 17 | 17 / 100 | 17 / 150 | 0 / 34 | 0 / 147 | - / - |
| zoom | 17 / 17 | 17 / 67 | 17 / 217 | 0 / 14 | 0 / 216 | - / - |
| crosshair | 17 / 17 | 17 / 33 | 17 / 67 | 0 / 2 | 0 / 59 | - / - |
| draw-trend-line | 17 / 17 | 17 / 50 | 17 / 50 | 0 / 3 | 0 / 64 | - / - |
| drag-drawing | 17 / 17 | 17 / 50 | 33 / 67 | 0 / 7 | 0 / 70 | - / - |
| symbol-switch-away | 17 / 17 | 65 / 87 | 83 / 117 | 4 / 5 | 66 / 101 | 136 / 113 |
| symbol-switch-back | 17 / 17 | 67 / 70 | 83 / 117 | 5 / 5 | 57 / 83 | 157 / 105 |
| tf-1d-to-1h | 17 / 17 | 62 / 67 | 117 / 117 | 2 / 4 | 69 / 88 | 85 / 108 |
| tf-1h-to-1d | 17 / 17 | 33 / 54 | 33 / 67 | 0 / 3 | 0 / 61 | 75 / 94 |
| bars-1000-to-20000 | 17 / 17 | 100 / 117 | 167 / 150 | 9 / 16 | 117 / 117 | 324 / 455 |

### Light chart, CPU 4x

| Interaction | frame median | frame p95 | worst frame | frames > 50 ms | longest task | settle median |
|---|---|---|---|---|---|---|
| idle | 17 / 17 | 17 / 17 | 83 / 183 | 1 / 16 | 82 / 198 | - / - |
| idle-countdown-off | 17 / 17 | 17 / 17 | 50 / 17 | 0 / 0 | 60 / 0 | - / - |
| pan | 17 / 17 | 50 / 100 | 67 / 133 | 6 / 42 | 70 / 121 | - / - |
| zoom | 17 / 17 | 67 / 118 | 83 / 150 | 16 / 33 | 78 / 147 | - / - |
| crosshair | 17 / 17 | 50 / 83 | 117 / 117 | 8 / 14 | 126 / 111 | - / - |
| draw-trend-line | 17 / 17 | 83 / 119 | 200 / 133 | 20 / 39 | 109 / 126 | - / - |
| drag-drawing | 17 / 17 | 83 / 100 | 133 / 133 | 24 / 47 | 80 / 120 | - / - |
| symbol-switch-away | 17 / 17 | 67 / 195 | 167 / 250 | 6 / 7 | 97 / 159 | 122 / 235 |
| symbol-switch-back | 17 / 17 | 83 / 193 | 133 / 283 | 6 / 8 | 105 / 247 | 141 / 370 |
| tf-1d-to-1h | 17 / 17 | 115 / 167 | 133 / 283 | 5 / 8 | 96 / 167 | 120 / 316 |
| tf-1h-to-1d | 25 / 17 | 83 / 150 | 117 / 300 | 5 / 9 | 80 / 177 | 136 / 225 |
| bars-1000-to-20000 | 17 / 33 | 133 / 200 | 183 / 250 | 12 / 24 | 102 / 199 | 482 / 870 |

### Heavy chart, CPU 1x

| Interaction | frame median | frame p95 | worst frame | frames > 50 ms | longest task | settle median |
|---|---|---|---|---|---|---|
| idle | 17 / 17 | 17 / 17 | 33 / 83 | 0 / 6 | 0 / 86 | - / - |
| idle-countdown-off | 17 / 17 | 17 / 17 | 33 / 17 | 0 / 0 | 0 / 0 | - / - |
| pan | 17 / 17 | 33 / 50 | 34 / 117 | 0 / 10 | 0 / 128 | - / - |
| zoom | 17 / 17 | 17 / 50 | 33 / 67 | 0 / 7 | 0 / 69 | - / - |
| crosshair | 17 / 17 | 17 / 67 | 50 / 100 | 1 / 24 | 52 / 94 | - / - |
| draw-trend-line | 17 / 17 | 33 / 83 | 50 / 117 | 1 / 23 | 0 / 96 | - / - |
| drag-drawing | 17 / 17 | 17 / 50 | 33 / 83 | 0 / 10 | 0 / 83 | - / - |
| symbol-switch-away | 17 / 33 | 66 / 117 | 83 / 167 | 11 / 52 | 72 / 171 | 682 / 1245 |
| symbol-switch-back | 17 / 42 | 67 / 119 | 84 / 200 | 24 / 54 | 83 / 186 | 877 / 1212 |
| tf-1d-to-1h | 17 / 33 | 49 / 83 | 100 / 183 | 3 / 31 | 81 / 128 | 577 / 655 |
| tf-1h-to-1d | 17 / 17 | 50 / 67 | 83 / 117 | 6 / 24 | 69 / 73 | 626 / 626 |
| bars-1000-to-20000 | 17 / 33 | 50 / 67 | 83 / 83 | 4 / 9 | 52 / 68 | 329 / 519 |

### Heavy chart, CPU 4x

| Interaction | frame median | frame p95 | worst frame | frames > 50 ms | longest task | settle median |
|---|---|---|---|---|---|---|
| idle | 17 / 17 | 17 / 17 | 133 / 183 | 14 / 15 | 134 / 190 | - / - |
| idle-countdown-off | 17 / 17 | 17 / 17 | 67 / 17 | 2 / 0 | 59 / 0 | - / - |
| pan | 17 / 17 | 120 / 317 | 167 / 433 | 47 / 37 | 143 / 391 | - / - |
| zoom | 42 / 200 | 117 / 333 | 150 / 383 | 41 / 25 | 132 / 378 | - / - |
| crosshair | 17 / 17 | 83 / 253 | 100 / 400 | 42 / 20 | 93 / 374 | - / - |
| draw-trend-line | 67 / 83 | 117 / 262 | 133 / 300 | 41 / 35 | 127 / 300 | - / - |
| drag-drawing | 50 / 17 | 117 / 183 | 200 / 233 | 57 / 37 | 135 / 252 | - / - |
| symbol-switch-away | 33 / 33 | 150 / 167 | 333 / 317 | 105 / 130 | 292 / 276 | 3501 / 3513 |
| symbol-switch-back | 33 / 33 | 117 / 183 | 283 / 250 | 102 / 130 | 192 / 239 | 3385 / 3706 |
| tf-1d-to-1h | 33 / 17 | 100 / 167 | 183 / 283 | 100 / 131 | 157 / 193 | 2828 / 3946 |
| tf-1h-to-1d | 33 / 33 | 141 / 183 | 283 / 300 | 94 / 127 | 172 / 216 | 3113 / 3760 |
| bars-1000-to-20000 | 17 / 33 | 100 / 183 | 200 / 450 | 53 / 99 | 123 / 355 | 1705 / 3035 |

## What still looks different

`npm run -s e2e:capture -- webgl` captures the same saved chart on both pages
([main](../../evidence/webgl/webgl-main-desktop.png), [/webgl](../../evidence/webgl/webgl-webgl-desktop.png)). The gaps it
showed are fixed in the engine: chart size (an even number of pixels), how axis labels are measured, shaped and placed,
bold time marks, the hovered series drawn on top, and the time axis' border. What is left, apart from the anti-aliasing of
line edges:

- **The TradingView logo** in the lower left is missing on `/webgl`. It is lightweight-charts' attribution mark
  (`layout.attributionLogo`); putting it on a chart the library did not draw would be wrong.
- **Text sizes, in normal use.** The library keeps the text sizes it measured before the web font had loaded (a price is
  27.5 px wide to it, 31 px once the font is there; the hidden countdown 42.8 against 48 px). So on the main page the
  price axis can be up to about 6 px narrower than on `/webgl`, which can take one more bar into view at the left edge
  and with it change the High label and the price range, and some price marks sit 1 px higher. The engine measures the
  font that is drawn; copying this would mean copying a load race. The `webgl` capture therefore starts the app only once
  its fonts are in, so that both pages measure the same font.

The price axis' width also depends on the time of day, on both engines: it can be set by the bar countdown's text, even
while the countdown is off, and a "1" is narrower than a "0" (45 px for `00:00:10` against 48 px for `00:00:00`). The
`webgl` capture therefore gives both pages the same fixed clock; by the real clock the two axes could differ by 4 px.
