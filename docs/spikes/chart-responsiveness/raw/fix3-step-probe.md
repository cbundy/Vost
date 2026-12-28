# Per-step probe behind fix3-step-timings.txt

Temporary edits, never committed to app code, for one filtered `chart-perf` run:

- `switchScheduler.ts`, around each step: log `ST <start ms> <duration ms> <step source>` when it takes over 8 ms.
- `chart-perf.ts`: log `LT <start ms> <duration ms>` for each `longtask` entry over 50 ms, and forward the page's
  `LT` and `ST` console lines to standard output.

In the step sources (minified): `series.setData([])` empties one series, `ds(...)` sets the candles and the view,
`Q2(...)` computes one indicator, `...setData(st.data.map(...))` fills one indicator series. A long task with no step
inside it, or much longer than its steps, is the chart's repaint.
