# TapeDelta

Notes on `/webgl6`, which runs the app on the [TapeDelta adapter](../../../client/src/engine/tapedelta/README.md).

## Speed of `/webgl6`

**On this machine `/webgl6` keeps up with or beats the other test pages in most of the interactions below, but it draws
no indicators, so it has less to do than they have.** `/` is still ahead in switching symbol on a light chart at CPU 4x
(122 ms to 227 ms), in the heavy chart's crosshair at CPU 1x and in its pan at CPU 4x.

The `chart-perf` slices and method of [the WebGL engine's spike](../webgl-engine/README.md#method), with
`CHART_PERF_PATH=/webgl6` (raw results in `docs/evidence/chart-perf-webgl6-*/`):

```sh
CHART_PERF_PATH=/webgl6 CHART_PERF_ONLY=<slice> timeout 590 npm run -s e2e:capture -- chart-perf --slug chart-perf-webgl6-<name>
```

Commit `f854a067`, 2027-01-01, `HeadlessChrome` from Playwright, Linux. A shared container on a 12th Gen Intel Core
i5-12600H with a quota of 8 CPUs, no graphics card (software rendering) and other work running: 1 minute load average
2.6 to 5.3, read before and after each run.

On this page the script also waits for TapeDelta to load before it measures, and does not wait for the legends of RSI
and MACD to be visible: they are on the page but hidden, as their panes are not there.

Times in milliseconds as **`/` / `/webgl` / `/webgl2` / `/webgl3` / `/webgl4` / `/webgl6`**. The first five are
[the alphacharts spike's table](../alphacharts/README.md#speed-of-webgl4), made earlier on the same shared container
(load average 2 to 12), with one run per page, so read only the large differences. "Symbol switch" is the switch away.

| Chart, CPU | Interaction | frame p95 | longest task | settle median |
|---|---|---|---|---|
| light, 1x | pan | 17 / 100 / 67 / 50 / 50 / 17 | 0 / 147 / 94 / 60 / 83 / 0 | |
| light, 1x | drag a drawing | 17 / 50 / 64 / 33 / 50 / 17 | 0 / 70 / 126 / 62 / 87 / 0 | |
| light, 1x | symbol switch | | | 136 / 113 / 73 / 98 / 84 / 59 |
| light, 4x | pan | 50 / 100 / 133 / 100 / 100 / 50 | 70 / 121 / 217 / 99 / 97 / 59 | |
| light, 4x | symbol switch | | | 122 / 235 / 524 / 487 / 197 / 227 |
| light, 4x | Bars change | | | 482 / 870 / 1522 / 1973 / 885 / 346 |
| heavy, 1x | pan | 33 / 50 / 117 / 167 / 100 / 33 | 0 / 128 / 144 / 200 / 117 / 0 | |
| heavy, 1x | zoom | 17 / 50 / 195 / 167 / 83 / 17 | 0 / 69 / 385 / 205 / 94 / 0 | |
| heavy, 1x | crosshair | 17 / 67 / 107 / 100 / 33 / 33 | 52 / 94 / 146 / 104 / 56 / 68 | |
| heavy, 1x | drag a drawing | 17 / 50 / 226 / 144 / 133 / 17 | 0 / 83 / 270 / 171 / 166 / 0 | |
| heavy, 1x | symbol switch | | | 682 / 1245 / 460 / 2575 / 3121 / 159 |
| heavy, 4x | pan | 120 / 317 / 734 / 608 / 300 / 150 | 143 / 391 / 744 / 485 / 285 / 167 | |
| heavy, 4x | drag a drawing | 117 / 183 / 433 / 437 / 442 / 50 | 135 / 252 / 399 / 514 / 469 / 86 | |
| heavy, 4x | symbol switch | | | 3501 / 3513 / 2582 / 12368 / 7868 / 634 |

**Not like for like:** the heavy chart's indicators, sub panes and Pine series are not drawn on `/webgl6` (TapeDelta
keeps custom indicators for its paid tier), so its heavy numbers leave that work out. The light chart's SMA 20 line is
not drawn either. The drawings are, by the shared overlay.

In the CPU profiles of the heavy chart (`chart-perf-attribution-desktop.txt` in those folders), the largest share is
native code outside any script (`(program)`). In pan, zoom and crosshair the rest is spread over TapeDelta's WebAssembly
and its calls (`getPaneState`) and the text of the drawings (`fibLevels.ts`, `textBox.ts`). In the switches it is spread
over the app's own work: computing the indicators, which still happens (`indicatorCompute.ts`), the worker's messages
and placing the legends (`usePaneLegends.ts`). No one function stands out.
