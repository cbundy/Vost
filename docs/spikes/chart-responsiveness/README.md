# Chart responsiveness: baseline and slow spots

Spike for issue #542. It measures how fast the main chart interactions are today and ranks what is slow. No app code
changed; the fixes are the follow-ups under [Proposed issues](#proposed-issues).

## Verdict

**Final: slow spots are left (switches and history loads, gestures at 4x and the heavy crosshair), and what limits them is now the chart
library and the browser's drawing rather than our code; for switches and loads the engine is the floor** - see
[Final measurement](#final-measurement); nothing measured argues for replacing it.

Vost's own WebGL engine, which `/webgl` runs on, was later measured with the same scenario and was not faster on a
machine without a graphics card: see [webgl-engine](../webgl-engine/README.md).

At the baseline:

**Replacing the chart engine is not warranted.** The library takes 1-5% of the CPU time of panning, zooming, drawing and switching timeframe on the heavy
chart (12-13% of a symbol or Bars change). Our own code takes 75-93%, and one function that turns a drawing's time into
a chart position takes 62-80%. A light chart already holds 60 frames a second without throttling on the same engine.
Fix our code first, then measure again.

## Method

`npm run -s e2e:capture -- chart-perf` (scenario `e2e/capture/scenarios/chart-perf.ts`) builds the app, serves it
against the fake upstream, drives it in headless Chromium at 1440x900 and writes the numbers. It fails only when a
step cannot run.

- **Light chart:** demo provider, DEMO, 1d, 1000 bars, volume and SMA 20, no drawings.
- **Heavy chart:** 20000 bars; volume, SMA 20, EMA 200, Bollinger bands, VWAP, RSI, MACD and one Pine indicator with
  plots, labels, lines and boxes; 200 drawings (trend lines, fib retracements, rectangles, text, long positions), half
  in the visible year and half over the older history.
- Each chart runs at CPU throttling 1x and 4x, and each interaction five times. The throttle applies to the measured
  part only, not to preparing or checking it.
- **Continuous interactions** (pan, zoom, crosshair, drawing a trend line, dragging one): frame times from a
  `requestAnimationFrame` loop, long tasks, long animation frames and Event Timing. Mouse input is sent at a real
  mouse's pace without waiting for the page.
- **Switches** (symbol, timeframe, 1000 to 20000 bars): time from the input to a **settled** chart - the legend shows
  the new symbol and timeframe (for bars, the chart data button shows the new count), no loading overlay is up, and two
  animation frames have passed with no long task between them.
- `idle` is three seconds with no input. At the baseline the bar countdown's one-second timer repainted the whole chart,
  also with the countdown turned off, so it ran for `idle` only and was held for every other row. It still is; the
  scenario now also measures `idle-countdown-off` (see [After fix 4](#after-fix-4)).
- **Attribution:** the CPU profile of the slowest run of each heavy-chart interaction at 1x, mapped to source by
  `probes/map-profile.ts` (a hidden-source-map build that must be byte identical to `client/dist`). Self time is split
  into the chart library, our chart code (`components/chart/`, `ChartPanel.tsx`, the Pine primitives and the drawing
  geometry in `lib/`), React and other (the browser's own work, garbage collection and the rest of the app).

### Run it

```sh
timeout 5400 npm run -s e2e:capture -- chart-perf     # about 10 minutes (about 70 at the baseline)
timeout 60 node docs/spikes/chart-responsiveness/probes/baseline.ts   # the baseline tables, from raw/run*-timings.txt
timeout 60 node docs/spikes/chart-responsiveness/probes/baseline.ts final run   # old -> new, from raw/final* and raw/run*
timeout 300 node docs/spikes/chart-responsiveness/probes/map-profile.ts docs/evidence/chart-perf   # after a run
CHART_PERF_ONLY=heavy:1:pan,zoom timeout 600 npm run -s e2e:capture -- chart-perf   # one chart, CPU speed or interaction
CHART_PERF_ONLY=light:4 CHART_PERF_PROFILE=light:4 timeout 1800 npm run -s e2e:capture -- chart-perf   # profile more
```

### Where and how the baseline ran

- Commit `e4a04c7` (app code as on `main` at 8d6f268, release v0.26.0), 2026-12-27.
- A container with a quota of 4 CPUs (12 visible cores), Linux, `HeadlessChrome/156.0.8078.4`.
- Three full runs of the command, each about 68 minutes.

Limits of these numbers:

- The three runs ran **at the same time**, each from its own copy of the repository, because one run is too long to
  repeat three times in a row. The container hit its CPU quota in about 16% of scheduler periods while they ran. A later single run on a quiet machine should be a little faster, so compare
  a fix against a new baseline taken the same way when the difference is small.
- Headless Chromium draws in software on a shared container. Read the numbers as ratios between runs on the same
  machine, not as what a given user sees.
- On a heavy chart one repaint outlasts a whole gesture, so an interaction gets very few frames. Frame median is then
  noisy (it is 16.7 ms when most callbacks fall between repaints); p95, max and the longest task say what a person feels.
- Event Timing reports nothing for mouse moves and wheel turns, so input delay is `-` for those.

## Baseline

Median of 3 runs (lowest-highest), all times in ms.

### Continuous interactions

| Chart | CPU | Interaction | frame median | frame p95 | frame max | frames > 16.7 | frames > 50 | frames | longest task | longest animation frame | input delay |
|---|---|---|---|---|---|---|---|---|---|---|---|
| light | 1x | idle | 16.7 (16.7-16.7) | 16.8 (16.7-16.8) | 50 (33.3-50) | 327 (324-329) | 0 (0-0) | 953 (948-953) | 0 (0-0) | 0 (0-52.1) | - |
| light | 1x | pan | 16.7 (16.7-16.7) | 16.7 (16.7-16.8) | 16.8 (16.8-50.1) | 133 (133-136) | 0 (0-1) | 265 (264-268) | 0 (0-64) | 0 (0-54.6) | 12.7 (8.7-13.4) |
| light | 1x | zoom | 16.7 (16.7-16.7) | 16.8 (16.8-16.8) | 33.4 (16.8-33.4) | 111 (108-114) | 0 (0-0) | 228 (225-229) | 0 (0-0) | 0 (0-0) | 2.3 (1.9-9) |
| light | 1x | crosshair | 16.7 (16.7-16.7) | 16.8 (16.8-16.8) | 33.3 (16.8-33.4) | 138 (130-142) | 0 (0-0) | 287 (287-288) | 0 (0-0) | 0 (0-0) | 16.9 (14.9-17.1) |
| light | 1x | draw-trend-line | 16.7 (16.7-16.7) | 16.7 (16.7-16.8) | 16.8 (16.8-16.8) | 52 (49-55) | 0 (0-0) | 190 (187-193) | 0 (0-0) | 0 (0-0) | 15.8 (8.8-17.3) |
| light | 1x | drag-drawing | 16.7 (16.7-16.7) | 16.7 (16.7-16.8) | 16.8 (16.8-16.8) | 62 (61-63) | 0 (0-0) | 220 (218-224) | 0 (0-0) | 0 (0-0) | 9.1 (4.2-9.1) |
| light | 4x | idle | 16.7 (16.7-16.7) | 16.8 (16.7-16.8) | 133 (49.9-183) | 312 (309-343) | 2 (0-5) | 937 (913-954) | 54 (50-65) | 152 (0-202) | - |
| light | 4x | pan | 16.7 (16.7-16.7) | 33.4 (33.3-33.4) | 83.4 (66.6-133) | 150 (130-155) | 2 (2-2) | 249 (249-255) | 66 (56-69) | 53.6 (51.7-134) | 22.8 (17-29.9) |
| light | 4x | zoom | 16.7 (16.7-16.7) | 33.3 (33.3-33.4) | 50 (50-50.1) | 113 (106-119) | 0 (0-1) | 204 (201-209) | 50 (0-58) | 0 (0-0) | - |
| light | 4x | crosshair | 16.7 (16.7-16.7) | 33.3 (33.3-50) | 50 (33.4-66.8) | 124 (122-130) | 0 (0-8) | 259 (236-277) | 0 (0-63) | 0 (0-71.4) | 18.6 (16.7-19.4) |
| light | 4x | draw-trend-line | 16.7 (16.7-16.7) | 33.4 (33.4-33.4) | 66.7 (50-66.7) | 79 (74-83) | 2 (0-3) | 186 (177-187) | 55 (50-58) | 0 (0-57.4) | 46.2 (40.9-50.7) |
| light | 4x | drag-drawing | 16.7 (16.7-16.7) | 50 (33.3-50) | 66.7 (66.7-100) | 99 (98-100) | 5 (3-6) | 210 (197-224) | 68 (56-77) | 55.4 (0-77.3) | 36.5 (35.6-54.9) |
| heavy | 1x | idle | 933 (933-933) | 1160 (1017-1287) | 1183 (1050-1633) | 14 (14-15) | 14 (14-14) | 14 (14-15) | 1421 (1303-1626) | 1143 (1038-1618) | - |
| heavy | 1x | pan | 1183 (1183-1217) | 1608 (1591-1658) | 1733 (1667-2117) | 25 (23-31) | 24 (21-26) | 35 (34-39) | 1745 (1571-1746) | 1759 (1561-1759) | 16 (10.6-17.3) |
| heavy | 1x | zoom | 1333 (1300-1350) | 1608 (1503-1625) | 1783 (1717-1800) | 32 (27-33) | 25 (25-25) | 35 (35-35) | 1716 (1549-1884) | 1479 (1337-1494) | - |
| heavy | 1x | crosshair | 16.7 (16.7-16.8) | 1521 (1383-1530) | 1533 (1383-1717) | 11 (10-11) | 5 (5-5) | 17 (16-17) | 1543 (1396-1720) | 0 (0-0) | 15.4 (14.2-16.7) |
| heavy | 1x | draw-trend-line | 1033 (1033-1042) | 1388 (1333-1587) | 1417 (1417-1833) | 18 (16-22) | 16 (15-20) | 21 (18-24) | 1428 (1417-1844) | 1441 (1430-1857) | 934 (13.7-956) |
| heavy | 1x | drag-drawing | 967 (933-983) | 1305 (1300-1354) | 1850 (1600-2467) | 48 (48-56) | 41 (40-42) | 56 (55-66) | 1859 (1578-2478) | 1855 (1580-2483) | - |
| heavy | 4x | idle | 33.3 (33.3-33.3) | 33.3 (33.3-33.3) | 33.3 (33.3-33.3) | 0 (0-1) | 0 (0-0) | 0 (0-1) | 4580 (4337-4735) | 0 (0-0) | - |
| heavy | 4x | pan | 5250 (5200-5267) | 6483 (6466-6517) | 6750 (6716-6766) | 59 (51-61) | 51 (45-51) | 65 (61-66) | 6504 (6317-6702) | 6721 (6680-6739) | 15.7 (13.9-19.7) |
| heavy | 4x | zoom | 5416 (5375-5483) | 7463 (7451-7630) | 8033 (7750-8433) | 29 (28-32) | 25 (25-25) | 38 (35-38) | 6767 (6471-7150) | 8025 (7739-8419) | - |
| heavy | 4x | crosshair | 16.7 (16.7-16.7) | 5930 (5893-5936) | 6183 (6050-6450) | 12 (11-14) | 5 (5-5) | 27 (25-35) | 6188 (6062-6449) | 0 (0-0) | 19.1 (18.4-21.7) |
| heavy | 4x | draw-trend-line | 4100 (4100-4166) | 5751 (5733-6010) | 6367 (6266-6650) | 38 (34-38) | 33 (32-35) | 42 (41-44) | 6375 (6283-6660) | 6375 (6284-6658) | 15.8 (10.4-17.5) |
| heavy | 4x | drag-drawing | 3817 (33.4-3950) | 4573 (4443-4608) | 5250 (5150-5266) | 65 (48-82) | 49 (42-54) | 91 (67-125) | 5205 (5186-5222) | 5104 (4814-5211) | - |

### Switches

| Chart | CPU | Interaction | settle median | settle max | longest task |
|---|---|---|---|---|---|
| light | 1x | symbol-switch-away | 73.3 (68.1-74.5) | 75.3 (71.6-92) | 0 (0-0) |
| light | 1x | symbol-switch-back | 75.7 (69.4-77.6) | 81.9 (79.2-89.3) | 0 (0-0) |
| light | 1x | tf-1d-to-1h | 88.7 (82.8-91.2) | 108 (92.9-121) | 0 (0-0) |
| light | 1x | tf-1h-to-1d | 87.2 (83.6-88.2) | 99.1 (96.7-101) | 0 (0-0) |
| light | 1x | bars-1000-to-20000 | 94.7 (79.6-96.1) | 113 (112-118) | 71 (64-83) |
| light | 4x | symbol-switch-away | 152 (143-196) | 170 (161-230) | 73 (69-111) |
| light | 4x | symbol-switch-back | 142 (136-150) | 192 (175-216) | 55 (53-81) |
| light | 4x | tf-1d-to-1h | 250 (235-345) | 285 (279-396) | 123 (117-176) |
| light | 4x | tf-1h-to-1d | 237 (232-317) | 344 (287-689) | 122 (117-287) |
| light | 4x | bars-1000-to-20000 | 372 (289-376) | 393 (389-442) | 274 (273-275) |
| heavy | 1x | symbol-switch-away | 5085 (4476-5688) | 6304 (5696-6969) | 2243 (1879-2697) |
| heavy | 1x | symbol-switch-back | 15520 (14490-16543) | 18950 (17624-19255) | 8742 (8396-9267) |
| heavy | 1x | tf-1d-to-1h | 30126 (29961-31023) | 37205 (32712-39188) | 25445 (21852-27333) |
| heavy | 1x | tf-1h-to-1d | 31146 (29929-32268) | 34112 (33328-35329) | 22784 (22019-24509) |
| heavy | 1x | bars-1000-to-20000 | 1521 (1246-4311) | 3943 (2142-4562) | 1709 (1032-1758) |
| heavy | 4x | symbol-switch-away | 13304 (12337-15874) | 16071 (15393-16970) | 3632 (3503-4209) |
| heavy | 4x | symbol-switch-back | 51891 (48579-52035) | 53213 (52460-56317) | 24093 (24068-25210) |
| heavy | 4x | tf-1d-to-1h | 111655 (110703-112153) | 114219 (113242-124040) | 76527 (75738-77229) |
| heavy | 4x | tf-1h-to-1d | 110746 (110525-111224) | 112260 (111616-172057) | 75154 (74321-122875) |
| heavy | 4x | bars-1000-to-20000 | 12877 (12789-12955) | 13910 (13398-14634) | 5315 (5057-6837) |

`heavy 4x idle` shows almost no frames because one repaint (the longest task, 4.6 s) outlasts the three seconds.
`heavy 4x tf-1h-to-1d` has one outlier run in its maximum (172 s against about 112 s).

## Slow spots

Proposed budgets (the owner may change them): **16.7 ms** a frame for a continuous interaction, **100 ms** for a switch
to settle. Ranked by how far the heavy chart at 1x misses them; "over budget" is p95 frame time (or settle time)
divided by the budget.

| # | Interaction (heavy, 1x) | Measured | Budget | Times over | Chart library | Our chart code | of which time-to-position | React | Other |
|---|---|---|---|---|---|---|---|---|---|
| 1 | tf-1h-to-1d | settle 31146 (29929-32268) ms | 100 ms | 311x | 5% | 86% | 75% | 0% | 9% |
| 2 | tf-1d-to-1h | settle 30126 (29961-31023) ms | 100 ms | 301x | 5% | 87% | 75% | 0% | 8% |
| 3 | symbol-switch-back | settle 15520 (14490-16543) ms | 100 ms | 155x | 4% | 86% | 74% | 0% | 10% |
| 4 | zoom | frame p95 1608 (1503-1625) ms | 16.7 ms | 96x | 1% | 93% | 80% | 0% | 6% |
| 5 | pan | frame p95 1608 (1591-1658) ms | 16.7 ms | 96x | 1% | 92% | 78% | 0% | 7% |
| 6 | crosshair | frame p95 1521 (1383-1530) ms | 16.7 ms | 91x | 1% | 88% | 77% | 0% | 12% |
| 7 | draw-trend-line | frame p95 1388 (1333-1587) ms | 16.7 ms | 83x | 1% | 92% | 80% | 0% | 7% |
| 8 | drag-drawing | frame p95 1305 (1300-1354) ms | 16.7 ms | 78x | 1% | 92% | 80% | 0% | 7% |
| 9 | idle | frame p95 1160 (1017-1287) ms | 16.7 ms | 69x | 1% | 92% | 79% | 0% | 7% |
| 10 | symbol-switch-away | settle 5085 (4476-5688) ms | 100 ms | 51x | 13% | 75% | 66% | 0% | 11% |
| 11 | bars-1000-to-20000 | settle 1521 (1246-4311) ms | 100 ms | 15x | 12% | 75% | 62% | 0% | 13% |

"Chart library", "Our chart code", "React" and "Other" add up to the busy CPU time; "time-to-position" is the part of
"Our chart code" spent in `medianInterval` and `timeToLogical` (`client/src/lib/drawingGeometry.ts`).

The light chart is within budget at 1x (frame p95 16.7-16.8 ms, switches 73-95 ms). At 4x it misses it: frame p95
33-50 ms (2-3x) and switches 142-372 ms (1.4-3.7x), worst for the Bars change.

## Why it is slow

`timeToLogical` places every drawing anchor and every Pine object on the time axis, on every repaint. Each call first
computes the median gap between bars, by walking all loaded bars and sorting the gaps (`medianInterval`). With 20000
bars, 200 drawings and a few hundred Pine lines, labels and boxes, one repaint does that many hundreds of times and
takes about a second. That one cost explains why every interaction on the heavy chart is slow together.

Two more things make it worse:

- **The chart repaints every second while nobody touches it.** The bar countdown's timer asks for a repaint each second,
  also with the countdown turned off, so the heavy chart is busy all the time.
- **A switch blocks the page for one long task** (25 s of a 30 s timeframe switch). The profile shows the same
  conversion inside it, but this spike did not establish what repeats it so often.

## Proposed issues

In this order. The first changes the numbers so much that the others should start with a new run of `chart-perf`.
All six are done: see [After fix 1](#after-fix-1) to [After fix 5](#after-fix-5) and, for the sixth,
[Final measurement](#final-measurement).
All numbers are the heavy chart at 1x unless said. "After 1" figures are estimates from the CPU shares, not measured.

1. **Compute the bar interval once per data set, not once per anchor.** Slows everything ranked above (62-80% of CPU
   time). Now: pan and zoom p95 1608 ms, timeframe switch 31 s. Target: under 1% of CPU time in the conversion; pan p95
   under 400 ms and a timeframe switch under 8 s. Files: `client/src/lib/drawingGeometry.ts`,
   `client/src/components/chart/drawingPrimitive.ts`, `client/src/components/pineDrawingsPrimitive.ts`.
2. **Paint only the drawings and Pine objects in view.** Interactions: pan, zoom, crosshair, drawing, dragging. Now:
   p95 1305-1608 ms, about 12% of it in chart code other than the conversion (after 1: roughly 150-200 ms of painting).
   Target: p95 16.7 ms. Files: `drawingPrimitive.ts`, `pineDrawingsPrimitive.ts`, `client/src/components/chart/tools/`.
3. **Break up or remove the long task in a symbol or timeframe switch.** Now: settle 5-31 s, longest task up to 25 s.
   Target: 100 ms, and no task over 50 ms. Start by finding what repeats the anchor conversion within one task. Files:
   `client/src/components/ChartPanel.tsx`, `drawingPrimitive.ts`, `chart/useDrawings.ts`, `components/usePineSeries.ts`.
4. **Stop the once-a-second repaint of the whole chart.** Now: an untouched chart runs tasks of 1.4 s (4.6 s at 4x).
   Target: no repaint with the countdown off; with it on, no task over 50 ms. Files:
   `client/src/components/chart/useBarCountdown.ts`, `countdownPrimitive.ts`.
5. **Speed up loading a long history.** Now: 1000 to 20000 bars settles in 1.5 s (12.9 s at 4x); the light chart's
   Bars change takes 372 ms at 4x with a 274 ms task. The library is 12% of the heavy one. Target: 100 ms, or visible
   progress within 100 ms. Files: `ChartPanel.tsx`, `client/src/state/chart.ts`, the indicator computations.
6. **Light chart on a slow CPU.** Now (4x): dragging a drawing p95 50 ms, other gestures 33 ms, symbol switch 150 ms,
   timeframe switch 250 ms. Target: 16.7 ms frames, 100 ms switches. Measure again after 1 to 4 first. Files:
   `ChartPanel.tsx`, `drawingPrimitive.ts`.

## After fix 1

Issue #570 did proposed issue 1: the bar interval is computed once per set of loaded bars. Measured on 2026-12-28 with
`CHART_PERF_ONLY=heavy:1` (the heavy chart at 1x, every interaction, about 3 minutes) on the same container, at commit
`faab8f3`. Two runs, one at a time on a shared machine (load average 3-6), against a baseline of three concurrent runs:
read the figures as orders of magnitude, not as differences of a few milliseconds.

| Interaction (heavy, 1x) | Measured | Baseline | Run 1 | Run 2 | With fix 4 | Time-to-position, run 1 / run 2 / with fix 4 |
|---|---|---|---|---|---|---|
| idle | frame p95 ms | 1160 | 16.8 | 33.3 | 16.8 | 0.2% / 0.3% / 0.3% |
| pan | frame p95 ms | 1608 | 33.4 | 99.9 | 33.3 | 0.7% / 0.5% / 0.8% |
| zoom | frame p95 ms | 1608 | 50 | 100 | 16.8 | 0.6% / 0.3% / 0.6% |
| crosshair | frame p95 ms | 1521 | 50 | 50.1 | 33.3 | 4.3% / 0.8% / 1.2% |
| draw-trend-line | frame p95 ms | 1388 | 50 | 33.4 | 16.8 | 2.6% / 0.8% / 0.7% |
| drag-drawing | frame p95 ms | 1305 | 45 | 50 | 33.4 | 0.5% / 0.3% / 0.9% |
| symbol-switch-away | settle ms | 5085 | 664 | 662 | 606 | 0.0% / 0.0% / 0.0% |
| symbol-switch-back | settle ms | 15520 | 852 | 861 | 700 | 0.3% / 0.3% / 0.4% |
| tf-1d-to-1h | settle ms | 30126 | 1722 | 1871 | 1570 | 0.2% / 0.3% / 0.4% |
| tf-1h-to-1d | settle ms | 31146 | 1644 | 1870 | 1623 | 0.4% / 0.3% / 0.2% |
| bars-1000-to-20000 | settle ms | 1521 | 579 | 361 | 328 | 0.1% / 0.1% / 0.0% |

"Time-to-position" is the share of busy CPU time in `medianInterval`, `timeToLogical` and the binary search it calls
(62-80% before). `medianInterval` itself is at most 1.3 ms in any profile. The two high readings of run 1 are not
typical: its crosshair figure is nearly all one reading of the binary search (`medianInterval` plus `timeToLogical` was
0.5%), and three further draw-trend-line runs read 0.8%, 0.4% and 0.5%.

"With fix 4" is one more run of the same command after merging the bar countdown fix below (commit `791f5b7`). Its
`idle-countdown-off` row read 16.8 ms.

The pan target (under 400 ms) and the timeframe switch target (under 8 s) are met. The 16.7 ms frame and 100 ms settle
budgets are not yet: what remains is painting and the library, which proposed issues 2 to 5 address.

Raw files: `raw/after1-heavy1x-run{1,2}-timings.txt` and `-attribution.txt`, `raw/after1-merged-heavy1x-timings.txt`
and `-attribution.txt`, and
`raw/after1-heavy1x-draw-trend-line-repeat{1,2,3}-attribution.txt`.

## After fix 4

The countdown's timer now runs only while the countdown is on and outside replay, and repaints only when the label
changes. Heavy chart, longest task over five idle runs of 3 s, 2026-12-28, one machine, only these rows run:

| Row | CPU | Before the fix | After the fix |
|---|---|---|---|
| `idle-countdown-off` | 1x | 1136 ms | none over 50 ms |
| `idle-countdown-off` | 4x | 4508 ms | none over 50 ms |
| `idle` (countdown on, the default) | 1x | 1527 ms | 1281 ms |
| `idle` (countdown on, the default) | 4x | 4523 ms | 4155 ms |

With the countdown on, a day chart's label changes every second, so it still repaints every second until a repaint is
cheap (proposals 1 and 2). Raw: `raw/fix4-before-timings.txt` and `raw/fix4-after2-timings.txt`. A first run after the
fix (`raw/fix4-after1-timings.txt`) also had no long task with the countdown off; its one 9 s task in 4x `idle` did not
come back in the second run.

## After fix 2

Issue #573 did proposed issue 2: a drawing or Pine object wholly outside the visible time window (the view and one view
width on each side) is skipped in paint, hover and axis labels, and a drawing's style is resolved once rather than on
every repaint. Measured on 2026-12-28 with
`CHART_PERF_ONLY=heavy:1:pan,zoom,crosshair,draw-trend-line,drag-drawing` on the same container (load average 3-7).
"Before" is the same branch with `drawingPrimitive.ts` and `pineDrawingsPrimitive.ts` as on `main`.

| Interaction (heavy, 1x) | frame p95 ms, before (4 runs) | frame p95 ms, after (2 runs) | chart code ms, before (runs 2-4) | chart code ms, after |
|---|---|---|---|---|
| pan | 103, 33, 33, 33 | 33, 33 | 290-301 | 164, 234 |
| zoom | 78, 33, 33, 33 | 33, 17 | 179-260 | 151, 96 |
| crosshair | 67, 33, 33, 33 | 33, 33 | 300-343 | 249, 216 |
| draw-trend-line | 100, 33, 33, 50 | 33, 17 | 231-295 | 221, 105 |
| drag-drawing | 100, 33, 33, 33 | 33, 17 | 281-308 | 185, 144 |

"Chart code ms" is the CPU time of our chart code in the profile of the slowest run of each interaction. The first
"before" run ran on a busier machine and is left out of it.

**The 16.7 ms target is not reliably met; the measured floor is 33 ms (two display frames).** Our chart code takes less
time, but it was never most of a repaint after fix 1: the chart library takes 12-20% of busy time and the browser's own
work (software canvas drawing in headless Chromium, garbage collection) more than half, so frame times barely move.
Off-screen painting was cheap already, because the canvas clips it.

Two things still cost more than what is in view:

- A fib retracement that shows level labels (the default) is painted wherever it is, because its labels are clamped
  into the pane: today they stack at the pane's edge for a retracement scrolled far away. Skipping those too would
  change what the chart shows.
- A long or short position in view reads the bars after its entry on every repaint to find its outcome
  (`positionOutcome`), the largest single function of our own code left.

Raw files: `raw/fix2-before{1,2,3,4}-heavy1x-timings.txt` and `-attribution.txt`, and `raw/fix2-after{1,2}-heavy1x-*`.

## After fix 3

Issue #572: a symbol or timeframe switch no longer holds the page for about a second.

**Cause.** Every `setData` call in lightweight-charts (5.2.1) on a chart with more than one series with data rebuilds
and sorts the whole list of time points (`_internal_setSeriesData`), then re-sets every series and recalculates every
pane, even when the times did not change. A switch made about twenty such calls of 20000 points in one task. A
timeframe switch also removed and re-added every indicator series, sub pane and Pine series, and each recalculation
rebuilt the drawings' axis labels and copied whole series for the pane legends.

**Fix.** A timeframe switch with the same indicators keeps its series and panes and only replaces data. The switch is
split into one step per series, run over several tasks (`switchScheduler.ts`): old data is removed first, then the
candles and the view are set, then the indicator and Pine data follow. A newer switch drops the steps still queued.
The candles come after the removal, not before it, so that no old line is ever drawn over the new symbol. Each
indicator is computed once, drawing labels are rebuilt only when an input changes, and legends read single values.

**Measured** on 2026-12-28, base `722c450`, both on one machine (4 CPU quota, load average 3-6), five runs each:
`CHART_PERF_ONLY=heavy:1:symbol-switch-away,symbol-switch-back,tf-1d-to-1h,tf-1h-to-1d` ("filtered") and
`CHART_PERF_ONLY=heavy:1` ("full", where the switches follow the drawing interactions).

| Switch (heavy, 1x) | longest task ms, filtered | settle ms, filtered | longest task ms, full | settle ms, full |
|---|---|---|---|---|
| symbol-switch-away | 427 -> 141 | 456 -> 613 | 803 -> 117 | 638 -> 1055 |
| symbol-switch-back | 595 -> 114 | 571 -> 522 | 821 -> 108 | 612 -> 1181 |
| tf-1d-to-1h | 727 -> 193 | 1166 -> 532 | 1167 -> 106 | 1463 -> 609 |
| tf-1h-to-1d | 887 -> 265 | 1265 -> 935 | 1069 -> 185 | 1325 -> 978 |

**The targets (about 100 ms settle, no task over 50 ms) are not met; this is the floor of the library as used here.**
Settle is wall-clock time until the chart is whole. Timeframe switches settle sooner. A symbol switch can settle later
than before, because the browser now repaints between the pieces; the page answers input meanwhile (about four times
as many frames are painted during a switch). The longest tasks are single calls that our code cannot split
(`raw/fix3-step-timings.txt`, `raw/fix3-step-probe.md`):

| One step on the heavy chart | Measured ms |
|---|---|
| empty one series (`setData([])`), with other series still filled | 10-100 |
| set the 20000 candles and the view | 10-70 |
| fill one indicator series | 10-80 |
| compute one indicator over 20000 bars | up to 90 |
| repaint of the chart after a step | 50-100 |

Going lower needs fewer series, fewer bars, or a change in the library (a batched `setData`).

Pan, zoom, crosshair, drawing and idle did not get worse (`raw/fix3-*-heavy-full-timings.txt`).

**A bug this removes.** On `722c450` a timeframe switch on the heavy chart could open on the wrong dates (July instead
of the latest bars on `1d`), because the view was set while other series still held the old timeframe's times. Later
symbol switches carried that window along. Old data is now removed before the view is set. The same `1d` chart after `1d` to `1h` and back:
[before](fix3-before-1d-after-switch.png), [after](fix3-after-1d-after-switch.png).

Still open: the live tick recomputes every indicator over all bars (`ChartPanel.tsx`).

Raw files: `raw/fix3-{before,after}-timings.txt` and `-attribution.txt` (filtered),
`raw/fix3-{before,after}-heavy-full-timings.txt`.

## After fix 5

Issue #574: loading a long history (1000 to 20000 bars with the Load button) shows progress at once and holds the page
far less. It still takes about 0.3 s on the heavy chart at 1x, not the 0.1 s aimed for.

`chart-perf` now profiles the slowest Bars change of **every** chart and CPU speed it measures, not only the heavy chart
at 1x (the profiles of the others are named `bars-1000-to-20000-<chart>-<cpu>`). The light chart at 4x is attributed
from these.

**Where the time went** (`client/src` as on `8a75240`, before the change; `raw/fix5-before-*-attribution.txt`, main
thread of the slowest run, times are a function's own unless a share is given):

| Part | Cost |
|---|---|
| Chart library (`setData`, repaint) | the largest named part: 19-39% of busy CPU time. Most of the "other" share is the browser drawing and collecting garbage (77 ms at 1x and 146 ms at 4x on the heavy chart) |
| Repaint of the heavy chart: a position drawing walked every bar before its entry to find its outcome | 49 ms (heavy, 4x) |
| Indicator compute | at least 15 ms (heavy, 1x) and 38 ms (heavy, 4x) |
| Our styling and mapping | the series steps took 25 ms (heavy, 4x); each one styled every series of its indicator and, for a styled one, listed all bar times again |
| Copy of the bars to the Pine worker | 14 ms (heavy, 1x), 29 ms (heavy, 4x), per Pine indicator |
| React re-renders | 6 ms (heavy, 1x), 22 ms (light, 4x), 36 ms (heavy, 4x) |
| Quick range buttons, inside that re-render: a new date formatter per range, and a copy of the bars to count them | about 16 ms in the formatter (light, 4x) |
| All of it | the whole load up to the first switch step ran in the click's task, so nothing painted until it ended (the progress column below) |

**Fix.** Each indicator series is styled once per set of bars, and the bar times are listed once. Making a series' data
and handing it to the library are separate scheduler steps. From 5000 bars on, the loading state paints before the demo
provider makes the bars, showing them and starting the switch each take a task of their own, and so does the copy to the
Pine worker. The profile also named two walks over the whole history: a position's outcome now starts at its entry, and
the quick ranges count bars by halving and keep one date formatter per time zone.

**Measured** on 2026-12-28, five runs each, back to back on one machine (4 CPU quota, load average 2.7-3.6):
`CHART_PERF_ONLY=<chart>:1,4:bars-1000-to-20000`. "Before" is the same tree with `client/src` as on `8a75240` (`main`
then), "after" is this change. "Progress" is the longest event duration of the click: from pressing Load to the next
paint, which shows the Load button's and the chart data button's spinner. The measurement relies on that paint.

| Chart, CPU | settle ms | longest task ms | progress ms |
|---|---|---|---|
| light, 1x | 109 -> 111 | 64 -> none over 50 | 96 -> 40 |
| light, 4x | 361 -> 339 | 130 -> 108 | 240 -> 56 |
| heavy, 1x | 345 -> 330 | 108 -> 70 | 120 -> 32 |
| heavy, 4x | 1943 -> 1687 | 153 -> 160 | 240 -> 48 |

The gain is in how the page answers, not in the total: settle times moved little, and by about 100 ms (light, 4x) and
several hundred (heavy, 4x) from run to run with the machine's load. The longest task at 4x did not improve on the heavy
chart: it is one of the tasks listed below.

**The floor.** Progress shows within 100 ms everywhere. **The settle target of about 100 ms is met on neither chart at
4x nor on the heavy chart at 1x** (light at 1x: 98-166 ms over six measurements): a load is now mostly the library's
own `setData` calls, each followed by a repaint the browser does between steps so the page keeps answering, and the
garbage those calls leave. Going lower needs fewer series, fewer bars, or a batched `setData` in the library.

**Tasks still over 50 ms** (from Chromium traces of five runs of the change on `32d5329`; tracing makes them longer than
in the table above):

| Task | Measured ms |
|---|---|
| one `setData` of 20000 points or bars (one library call), with at most 16 ms of earlier steps in front | up to 102 (light, 4x), up to 150 (heavy, 4x) |
| one repaint: the library's frame callback, which also paints our drawings and Pine objects | 56-75 (heavy, 1x), up to 93 (4x) |
| a major garbage collection (24-77 ms) inside a repaint or a `setData` | up to 195 (heavy, 1x and 4x), 103 (light, 4x) |
| computing indicators over 20000 bars, a few steps together | 63 (heavy, 4x) |
| input handled in a frame, and the Pine result arriving | up to 145 (heavy, 4x) |

None is over 50 ms on the light chart at 1x.

**The other interactions did not get worse.** Heavy chart at 1x with every row but `idle-countdown-off`, the change on
`32d5329` (load average 1.3-2.2): frame p95 16.7-33.3 ms for idle, pan, zoom, crosshair, drawing and dragging, and switches settling
in 476-528 ms with a longest task of at most 100 ms (after fix 3: 522-935 ms and up to 265 ms).

`idle-countdown-off` does not finish on `32d5329` either (the run stops there until it is ended), so it was left out.

Raw files: `raw/fix5-{before,after}-{light,heavy}-timings.txt` and `-attribution.txt` (taken with `MAP_PROFILE_TOP=30`,
which lists more functions per profile), and `raw/fix5-after-heavy1x-{switches,gestures}-timings.txt`.

## Final measurement

Proposed issue 6 (#575): everything measured again after the other five fixes. Three full runs of
`chart-perf`, **one after another**, on 2026-12-28 at commit `306f82b` (app code as on `main` at `194ecde`), in the same
kind of container as the baseline (4 CPU quota, 12 visible cores, `HeadlessChrome/156.0.8078.4`), load average 1.6-4.0.
Each run took about 10 minutes.

Read old against new with two differences in mind:

- The baseline's three runs ran at the same time and these did not, which favours the new numbers a little.
- The app has changed beyond the speed fixes: the default layout, its appearance and a trading dock under the chart
  are new, so the [heavy chart screenshot](../../evidence/chart-perf/chart-perf-heavy-desktop.png) looks different.

A p95 of 16.7 or 16.8 ms is one display frame at 60 Hz, so within budget (the ranking rounds it to "1x").

#### Continuous interactions

| Chart | CPU | Interaction | frame median | frame p95 | frame max | frames > 16.7 | frames > 50 | frames | longest task | longest animation frame | input delay |
|---|---|---|---|---|---|---|---|---|---|---|---|
| light | 1x | idle | 16.7 -> 16.7 | 16.8 -> 16.7 | 50 -> 100 | 327 -> 328 | 0 -> 1 | 953 -> 950 | 0 -> 0 | 0 -> 84.7 | - -> - |
| light | 1x | idle-countdown-off | - -> 16.7 | - -> 16.8 | - -> 16.8 | - -> 448 | - -> 0 | - -> 957 | - -> 0 | - -> 0 | - -> - |
| light | 1x | pan | 16.7 -> 16.7 | 16.7 -> 16.8 | 16.8 -> 16.8 | 133 -> 73 | 0 -> 0 | 265 -> 265 | 0 -> 0 | 0 -> 0 | 12.7 -> 15.3 |
| light | 1x | zoom | 16.7 -> 16.7 | 16.8 -> 16.7 | 33.4 -> 16.8 | 111 -> 63 | 0 -> 0 | 228 -> 227 | 0 -> 0 | 0 -> 0 | 2.3 -> 3.8 |
| light | 1x | crosshair | 16.7 -> 16.7 | 16.8 -> 16.8 | 33.3 -> 16.8 | 138 -> 83 | 0 -> 0 | 287 -> 285 | 0 -> 0 | 0 -> 0 | 16.9 -> 17.2 |
| light | 1x | draw-trend-line | 16.7 -> 16.7 | 16.7 -> 16.8 | 16.8 -> 16.8 | 52 -> 53 | 0 -> 0 | 190 -> 191 | 0 -> 0 | 0 -> 0 | 15.8 -> 17.1 |
| light | 1x | drag-drawing | 16.7 -> 16.7 | 16.7 -> 16.7 | 16.8 -> 49.9 | 62 -> 52 | 0 -> 0 | 220 -> 224 | 0 -> 0 | 0 -> 60.7 | 9.1 -> 5.6 |
| light | 4x | idle | 16.7 -> 16.7 | 16.8 -> 16.8 | 133 -> 117 | 312 -> 328 | 2 -> 7 | 937 -> 925 | 54 -> 91 | 152 -> 128 | - -> - |
| light | 4x | idle-countdown-off | - -> 16.7 | - -> 16.8 | - -> 16.8 | - -> 443 | - -> 0 | - -> 959 | - -> 0 | - -> 0 | - -> - |
| light | 4x | pan | 16.7 -> 16.7 | 33.4 -> 33.4 | 83.4 -> 50.1 | 150 -> 94 | 2 -> 1 | 249 -> 254 | 66 -> 57 | 53.6 -> 0 | 22.8 -> 28.5 |
| light | 4x | zoom | 16.7 -> 16.7 | 33.3 -> 33.2 | 50 -> 50 | 113 -> 73 | 0 -> 0 | 204 -> 216 | 50 -> 52 | 0 -> 0 | - -> - |
| light | 4x | crosshair | 16.7 -> 16.7 | 33.3 -> 33.4 | 50 -> 83.4 | 124 -> 110 | 0 -> 4 | 259 -> 230 | 0 -> 76 | 0 -> 0 | 18.6 -> 16.5 |
| light | 4x | draw-trend-line | 16.7 -> 16.7 | 33.4 -> 50 | 66.7 -> 117 | 79 -> 82 | 2 -> 8 | 186 -> 158 | 55 -> 95 | 0 -> 53.8 | 46.2 -> 66.6 |
| light | 4x | drag-drawing | 16.7 -> 16.7 | 50 -> 50 | 66.7 -> 100 | 99 -> 93 | 5 -> 10 | 210 -> 211 | 68 -> 84 | 55.4 -> 86.2 | 36.5 -> 47 |
| heavy | 1x | idle | 933 -> 16.7 | 1160 -> 16.7 | 1183 -> 50.1 | 14 -> 349 | 14 -> 1 | 14 -> 951 | 1421 -> 52 | 1143 -> 57 | - -> - |
| heavy | 1x | idle-countdown-off | - -> 16.7 | - -> 16.8 | - -> 50 | - -> 408 | - -> 0 | - -> 951 | - -> 0 | - -> 55 | - -> - |
| heavy | 1x | pan | 1183 -> 16.7 | 1608 -> 16.8 | 1733 -> 50.1 | 25 -> 78 | 24 -> 1 | 35 -> 257 | 1745 -> 55 | 1759 -> 55.1 | 16 -> 16.6 |
| heavy | 1x | zoom | 1333 -> 16.7 | 1608 -> 16.8 | 1783 -> 33.4 | 32 -> 70 | 25 -> 0 | 35 -> 221 | 1716 -> 0 | 1479 -> 0 | - -> - |
| heavy | 1x | crosshair | 16.7 -> 16.7 | 1521 -> 33.4 | 1533 -> 83.2 | 11 -> 86 | 5 -> 2 | 17 -> 254 | 1543 -> 90 | 0 -> 57.5 | 15.4 -> 16.9 |
| heavy | 1x | draw-trend-line | 1033 -> 16.7 | 1388 -> 16.8 | 1417 -> 50 | 18 -> 44 | 16 -> 0 | 21 -> 190 | 1428 -> 0 | 1441 -> 0 | 934 -> 22.1 |
| heavy | 1x | drag-drawing | 967 -> 16.7 | 1305 -> 16.8 | 1850 -> 50 | 48 -> 44 | 41 -> 0 | 56 -> 234 | 1859 -> 0 | 1855 -> 71.6 | - -> 14.7 |
| heavy | 4x | idle | 33.3 -> 16.7 | 33.3 -> 16.8 | 33.3 -> 167 | 0 -> 322 | 0 -> 17 | 0 -> 857 | 4580 -> 150 | 0 -> 127 | - -> - |
| heavy | 4x | idle-countdown-off | - -> 16.7 | - -> 16.8 | - -> 167 | - -> 427 | - -> 2 | - -> 941 | - -> 53 | - -> 183 | - -> - |
| heavy | 4x | pan | 5250 -> 16.7 | 6483 -> 100 | 6750 -> 183 | 59 -> 82 | 51 -> 45 | 65 -> 147 | 6504 -> 135 | 6721 -> 143 | 15.7 -> 60.6 |
| heavy | 4x | zoom | 5416 -> 16.7 | 7463 -> 83.4 | 8033 -> 150 | 29 -> 61 | 25 -> 35 | 38 -> 101 | 6767 -> 134 | 8025 -> 110 | - -> - |
| heavy | 4x | crosshair | 16.7 -> 16.7 | 5930 -> 100 | 6183 -> 183 | 12 -> 70 | 5 -> 40 | 27 -> 127 | 6188 -> 139 | 0 -> 127 | 19.1 -> 17.6 |
| heavy | 4x | draw-trend-line | 4100 -> 50 | 5751 -> 100 | 6367 -> 133 | 38 -> 68 | 33 -> 30 | 42 -> 92 | 6375 -> 111 | 6375 -> 78.4 | 15.8 -> 85.6 |
| heavy | 4x | drag-drawing | 3817 -> 50 | 4573 -> 100 | 5250 -> 183 | 65 -> 85 | 49 -> 41 | 91 -> 117 | 5205 -> 145 | 5104 -> 89.1 | - -> 86.4 |

#### Switches

| Chart | CPU | Interaction | settle median | settle max | longest task |
|---|---|---|---|---|---|
| light | 1x | symbol-switch-away | 73.3 -> 75.9 | 75.3 -> 82.2 | 0 -> 0 |
| light | 1x | symbol-switch-back | 75.7 -> 73.5 | 81.9 -> 76.8 | 0 -> 0 |
| light | 1x | tf-1d-to-1h | 88.7 -> 76.6 | 108 -> 88.2 | 0 -> 0 |
| light | 1x | tf-1h-to-1d | 87.2 -> 74.8 | 99.1 -> 88.8 | 0 -> 0 |
| light | 1x | bars-1000-to-20000 | 94.7 -> 129 | 113 -> 148 | 71 -> 0 |
| light | 4x | symbol-switch-away | 152 -> 210 | 170 -> 374 | 73 -> 86 |
| light | 4x | symbol-switch-back | 142 -> 186 | 192 -> 287 | 55 -> 91 |
| light | 4x | tf-1d-to-1h | 250 -> 209 | 285 -> 288 | 123 -> 137 |
| light | 4x | tf-1h-to-1d | 237 -> 220 | 344 -> 297 | 122 -> 121 |
| light | 4x | bars-1000-to-20000 | 372 -> 494 | 393 -> 934 | 274 -> 180 |
| heavy | 1x | symbol-switch-away | 5085 -> 777 | 6304 -> 1023 | 2243 -> 71 |
| heavy | 1x | symbol-switch-back | 15520 -> 973 | 18950 -> 1166 | 8742 -> 80 |
| heavy | 1x | tf-1d-to-1h | 30126 -> 793 | 37205 -> 1242 | 25445 -> 206 |
| heavy | 1x | tf-1h-to-1d | 31146 -> 708 | 34112 -> 1280 | 22784 -> 82 |
| heavy | 1x | bars-1000-to-20000 | 1521 -> 380 | 3943 -> 446 | 1709 -> 92 |
| heavy | 4x | symbol-switch-away | 13304 -> 3367 | 16071 -> 4420 | 3632 -> 181 |
| heavy | 4x | symbol-switch-back | 51891 -> 4229 | 53213 -> 5223 | 24093 -> 250 |
| heavy | 4x | tf-1d-to-1h | 111655 -> 3532 | 114219 -> 3870 | 76527 -> 196 |
| heavy | 4x | tf-1h-to-1d | 110746 -> 3545 | 112260 -> 4488 | 75154 -> 288 |
| heavy | 4x | bars-1000-to-20000 | 12877 -> 1722 | 13910 -> 2055 | 5315 -> 151 |

#### Ranked

| # | Interaction (heavy, 1x) | Measured | Budget | Times over | Chart library | Our chart code | of which time-to-position | React | Other |
|---|---|---|---|---|---|---|---|---|---|
| 1 | symbol-switch-back | settle 15520 -> 973 ms | 100 ms | 10x | 33% | 10% | 0% | 1% | 55% |
| 2 | tf-1d-to-1h | settle 30126 -> 793 ms | 100 ms | 8x | 29% | 5% | 0% | 1% | 66% |
| 3 | symbol-switch-away | settle 5085 -> 777 ms | 100 ms | 8x | 37% | 3% | 0% | 1% | 57% |
| 4 | tf-1h-to-1d | settle 31146 -> 708 ms | 100 ms | 7x | 36% | 8% | 0% | 1% | 52% |
| 5 | bars-1000-to-20000 | settle 1521 -> 380 ms | 100 ms | 4x | 25% | 3% | 0% | 1% | 72% |
| 6 | crosshair | frame p95 1521 -> 33.4 ms | 16.7 ms | 2x | 19% | 14% | 0% | 1% | 66% |
| 7 | idle-countdown-off | frame p95 - -> 16.8 ms | 16.7 ms | 1x | 1% | 0% | 0% | 0% | 99% |
| 8 | pan | frame p95 1608 -> 16.8 ms | 16.7 ms | 1x | 19% | 15% | 0% | 0% | 66% |
| 9 | zoom | frame p95 1608 -> 16.8 ms | 16.7 ms | 1x | 20% | 13% | 0% | 0% | 67% |
| 10 | draw-trend-line | frame p95 1388 -> 16.8 ms | 16.7 ms | 1x | 18% | 12% | 0% | 1% | 69% |
| 11 | drag-drawing | frame p95 1305 -> 16.8 ms | 16.7 ms | 1x | 17% | 11% | 0% | 1% | 70% |
| 12 | idle | frame p95 1160 -> 16.7 ms | 16.7 ms | 1x | 10% | 5% | 0% | 0% | 84% |

`idle-countdown-off` has no old value: the row was added by fix 4. It stopped finishing later, when the default layout
moved Settings into the profile menu (#605): the step that turns the countdown off waited for a gear button that was no
longer rendered, up to the step's ten minute timeout. The Settings rebuild (#610) made the scenario open Settings from
the menu, and the row now finishes on every chart and CPU speed.

### What is still slow

- **Heavy chart, 1x:** panning, zooming, drawing and dragging are within one frame (p95 16.8 ms, from 1.3-1.6 s);
  the crosshair sweep reads two frames (33 ms). Switches settle in 0.7-1.0 s (from 5-31 s) and the Bars change in
  0.4 s. In the profiles of the switches, the browser's native work, garbage collection and the library are most of the
  busy time, and time-to-position is 0%. Fix 3 found the floor: single `setData` calls of 10-100 ms, one per series, each
  followed by a repaint.
- **Heavy chart, 4x:** gestures 83-100 ms p95 (from 4.6-7.5 s), switches 3.4-4.2 s (from 13-112 s), Bars 1.7 s.
  These were not profiled at 4x.
- **Light chart:** within budget at 1x except the Bars change (129 ms). At 4x see below.

### The light chart at 4x

Not met: 16.7 ms frames on the five gestures, 100 ms on every switch (only the idle rows are within budget). One more
run of the light chart at 4x alone, with every interaction CPU profiled (`raw/final-light4x-*`), says where the time of
the slowest run of each went. The frame and settle figures below are the medians of the three unprofiled runs; the
shares are of the busy time on the main thread.

| Interaction | Measured | Browser native work | Garbage collection | Chart library | Our JavaScript | React | Other native |
|---|---|---|---|---|---|---|---|
| pan | frame p95 33.4 ms | 62% | 3% | 25% | 5% | 1% | 5% |
| zoom | frame p95 33.2 ms | 68% | 1% | 24% | 6% | 1% | 1% |
| crosshair | frame p95 33.4 ms | 79% | 2% | 10% | 7% | 1% | 2% |
| draw-trend-line | frame p95 50 ms | 68% | 1% | 21% | 6% | 2% | 3% |
| drag-drawing | frame p95 50 ms | 61% | 0% | 21% | 8% | 4% | 5% |
| symbol-switch-away | settle 210 ms | 44% | 4% | 22% | 17% | 7% | 6% |
| symbol-switch-back | settle 186 ms | 54% | 7% | 13% | 13% | 9% | 4% |
| tf-1d-to-1h | settle 209 ms | 43% | 1% | 24% | 13% | 15% | 5% |
| tf-1h-to-1d | settle 220 ms | 57% | 0% | 21% | 14% | 5% | 4% |
| bars-1000-to-20000 | settle 494 ms | 45% | 7% | 28% | 11% | 2% | 6% |

"Browser native work" is the profile's `(program)`: time on the main thread outside JavaScript (drawing the canvases,
style and layout), which a JavaScript profile cannot split further. "Our JavaScript" is all of the app's own code, not
only the chart's.

**No code change follows from it.** Browser native work, garbage collection and the chart library are 68-93% of the busy
time of every row. The largest costs of our own
are reading the pane positions for the legends (`getBoundingClientRect` in `usePaneLegends.ts`, 10-15 ms in a switch)
and formatting prices and times (`fmtPrice` and `formatInZone`/`fmtTick`, up to about 25 ms of about a second of busy
time in a gesture). Removing all of it would not bring a switch under 100 ms, and at 5-8% of a gesture it is unlikely to
change a frame figure.

**Against the baseline app under the same conditions.** To separate the app from the way the runs were taken, the light
chart at 4x was also run on the baseline commit (`e4a04c7`) and on `194ecde`, back to back, one run of five each
(`raw/final-control-{e4a04c7,194ecde}-light4x-timings.txt`):

| Light chart, 4x | pan / zoom / crosshair / draw / drag, frame p95 ms | symbol away / back, settle ms | 1d to 1h / back, settle ms | bars, settle ms (longest task) |
|---|---|---|---|---|
| baseline app | 33 / 33 / 33 / 33 / 50 | 144 / 149 | 211 / 218 | 325 (446) |
| now | 33 / 50 / 33 / 50 / 41 | 167 / 192 | 212 / 200 | 537 (102) |

So the light chart at 4x is about where it was at the baseline: the fixes were for costs that grow with bars and
drawings, which it has few of. Two things read worse now:

- **The Bars change settles later** (325 -> 537 ms) and holds the page far less (longest task 446 -> 102 ms). Two
  alternating runs of the switches and the Bars change on `32d5329`, `b168a23` and `194ecde`
  (`raw/final-control-*-light4x-switches*`) read 333-366, 403-419 and 405-491 ms for it: part of the added time comes
  with fix 5 (`b168a23`), which gives the browser a repaint between the steps of a load.
- **Drawing a trend line is one frame slower at p95** (33 -> 50 ms, also in the three final runs). Its profile has 68%
  in browser native work and 6% in our JavaScript; this spike did not find which change since the baseline caused it.

The symbol switches also read higher (167-210 ms against 142-152), but the runs on those three commits spread over
110-208 ms, too wide to tell them apart.

## Raw files

Baseline: `raw/run{1,2,3}-timings.txt` and `-attribution.txt`; final: `raw/final{1,2,3}-*` and `raw/final-light4x-*`
(the attributions hold the commit, machine, byte-identity check and top functions of every profile). The last full run's
files are also in [`docs/evidence/chart-perf/`](../../evidence/chart-perf/),
with a [screenshot of the heavy chart](../../evidence/chart-perf/chart-perf-heavy-desktop.png). The `.cpuprofile`
files are large and not kept.
