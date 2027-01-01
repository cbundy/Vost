// Times chart interactions on a light and a heavy chart. It measures, it does not judge: it fails only when a step
// cannot run. See docs/spikes/chart-responsiveness/README.md.
//
// A switch (symbol, timeframe, bars) is SETTLED when the legend shows the new symbol and timeframe (for a Bars change
// the chart data button shows the new bar count), no loading overlay is up, no series data is still queued for a later
// task, and then two animation frames have passed with no long task in between. The clock starts at the input event that asks for the switch (for Bars,
// the press of Load after the new count is picked). Pine results computed after that are not counted.
//
// Mouse moves and wheel turns are sent at the pace of a real mouse without waiting for the page, so a slow page
// coalesces them as it would for a person, and a gesture takes the same time however slow the chart is.
//
// The bar countdown's one second timer runs only while the countdown is on (the default) and repaints the whole chart
// when its label changes, so an untouched chart is measured on its own with it on (`idle`) and off
// (`idle-countdown-off`), and the timer is held for every other row: otherwise each number would hold a share of that
// repaint, and a chart whose repaint takes more than a second would never settle.
//
// CHART_PERF_ONLY=<profiles>:<throttles>:<interactions> limits a run (comma lists; a part left out or empty means all),
// for example CHART_PERF_ONLY=heavy:1:pan,zoom. The names are in ../perf.ts. The two directions of a symbol or
// timeframe switch need each other: asking for one also performs the other, unmeasured.
//
// CHART_PERF_PATH=<path> measures that page instead of `/`, for example /webgl3 for its chart engine.
//
// CHART_PERF_PROFILE=<profiles>:<throttles> (for example light:4) also CPU profiles every interaction of those charts and
// CPU speeds. Profiling costs time, so numbers to compare with other runs are taken without it.
import { openSettings, settingsDialog } from '../settings-dialog.ts';
import { execFile, execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { readdir, rm } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';
import type { CDPSession } from 'playwright';
import { generateDemoCandles } from '../../../client/src/lib/providers/demo.ts';
import { FRAME_BUDGET_MS, SLOW_FRAME_MS, countOver, max, median, parsePerfFilter, parsePerfPath, parsePerfProfiling, percentile, toTsv } from '../perf.ts';
import type { PerfFilter, PerfInteraction, PerfProfile, PerfProfiling } from '../perf.ts';
import type { Scenario, ScenarioContext } from '../scenario.ts';
import { storedDrawings } from '../saved.ts';
import { paintedTimeAxis, TIME_AXIS_HEIGHT } from '../timeAxis.ts';
import { pickTimeframe } from '../topbar.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const PROBE = path.join(ROOT, 'docs', 'spikes', 'chart-responsiveness', 'probes', 'map-profile.ts');
const REPS = 5;
/** A mouse that reports 60 times a second. */
const MOUSE_STEP_MS = 16;
/** A heavy chart at 4x throttling needs many seconds for one repaint; a step that outlasts this cannot run. */
const STEP_TIMEOUT_MS = 600_000;

const HEAVY_BARS = 20_000;
const HEAVY_DRAWINGS = 200;

const PINE = `//@version=6
indicator("Heavy pine", overlay=true, max_lines_count=500, max_labels_count=500, max_boxes_count=100)
fast = ta.ema(close, 34)
slow = ta.ema(close, 89)
plot(fast, "Fast", color.orange)
plot(slow, "Slow", color.blue)
plot(ta.highest(high, 55), "High", color.teal)
plot(ta.lowest(low, 55), "Low", color.maroon)
if ta.crossover(fast, slow) or ta.crossunder(fast, slow)
    label.new(bar_index, high, "x", color=color.purple, textcolor=color.white)
if bar_index % 20 == 0
    line.new(bar_index, low, bar_index + 15, high, color=color.gray)
if bar_index % 100 == 0
    box.new(bar_index, high, bar_index + 30, low, border_color=color.blue, bgcolor=color.new(color.blue, 90))
`;

const builtin = (kind: string, color: string, params: Record<string, number> = {}) => ({ id: `ind_perf_${kind}`, kind, params, color, visible: true });
const LIGHT_INDICATORS = [builtin('volume', '#64748b'), builtin('sma', '#f59e0b', { length: 20 })];
const HEAVY_INDICATORS = [
  ...LIGHT_INDICATORS,
  builtin('ema', '#8b5cf6', { length: 200 }),
  builtin('bb', '#06b6d4', { length: 20, mult: 2 }),
  builtin('vwap', '#ec4899', { rolling: 20 }),
  builtin('rsi', '#eab308', { length: 14 }),
  builtin('macd', '#3b82f6', { fast: 12, slow: 26, signal: 9 }),
  { id: 'ind_perf_pine', kind: 'pine', params: {}, color: '#22d3ee', visible: true, source: PINE, inputs: {} },
];

/** 200 drawings of five tools: half in the last 365 daily bars (the measured view), half over the older history. */
function heavyDrawings() {
  const bars = generateDemoCandles({ bars: HEAVY_BARS, timeframe: '1d', seed: 1337 });
  const tools = ['trendLine', 'fibRetracement', 'rectangle', 'text', 'longPosition'];
  const half = HEAVY_DRAWINGS / 2;
  return Array.from({ length: HEAVY_DRAWINGS }, (_, n) => {
    const recent = n < half;
    const i = recent ? HEAVY_BARS - 360 + Math.floor((n * 340) / half) : Math.floor(((n - half) * (HEAVY_BARS - 500)) / half);
    const a = bars[i];
    const b = bars[i + 15];
    const tool = tools[n % tools.length];
    const id = `perf${n}`;
    if (tool === 'text') return { id, tool, anchors: [{ time: a.time, price: a.high * 1.03 }], text: `Note ${n}` };
    if (tool === 'longPosition') {
      return { id, tool, anchors: [{ time: a.time, price: a.close }, { time: b.time, price: a.close * 1.06 }, { time: b.time, price: a.close * 0.97 }] };
    }
    return { id, tool, anchors: [{ time: a.time, price: a.low }, { time: b.time, price: b.high }] };
  });
}

interface Profile {
  name: PerfProfile;
  bars: number;
  indicators: unknown[];
  drawings: unknown[];
}

interface Recording {
  frames: number[];
  longtask: number;
  loaf: number;
  inputDelay: number;
  event: number;
}

/** Runs in the page before the app: frame times, long tasks, long animation frames and input events, on demand. */
function installProbe(): void {
  type Entry = PerformanceEntry & { processingStart?: number };
  let recording = false;
  let since = 0;
  let stamps: number[] = [];
  let entries: Entry[] = [];
  let lastLongEnd = 0;
  const take = (list: PerformanceEntry[]) => {
    for (const e of list as Entry[]) {
      if (e.entryType !== 'event') lastLongEnd = Math.max(lastLongEnd, e.startTime + e.duration);
      if (recording && e.startTime + e.duration >= since) entries.push(e);
    }
  };
  const observers = ['longtask', 'long-animation-frame', 'event'].map((type) => {
    const o = new PerformanceObserver((l) => take(l.getEntries()));
    o.observe({ type, buffered: false, ...(type === 'event' && { durationThreshold: 16 }) } as PerformanceObserverInit);
    return o;
  });
  const flush = () => observers.forEach((o) => take(o.takeRecords()));
  // One second timers (the bar countdown's) can be held; every other timer runs as it would.
  let held = false;
  const every = window.setInterval.bind(window);
  window.setInterval = ((fn: (...args: unknown[]) => void, ms?: number, ...args: unknown[]) =>
    every(ms === 1000 ? (...a: unknown[]) => void (held || fn(...a)) : fn, ms, ...args)) as typeof window.setInterval;
  const hold = (on: boolean) => {
    held = on;
  };
  const loop = (at: number) => {
    if (recording) stamps.push(at);
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);

  const start = () => {
    flush();
    stamps = [];
    entries = [];
    since = performance.now();
    recording = true;
  };
  const longest = (type: string) => entries.filter((e) => e.entryType === type).reduce((m, e) => Math.max(m, e.duration), 0);
  const stop = () => {
    flush();
    recording = false;
    const events = entries.filter((e) => e.entryType === 'event');
    return {
      frames: stamps.slice(1).map((t, i) => t - stamps[i]),
      longtask: longest('longtask'),
      loaf: longest('long-animation-frame'),
      inputDelay: events.reduce((m, e) => Math.max(m, (e.processingStart ?? e.startTime) - e.startTime), 0),
      event: longest('event'),
    };
  };

  let settledMs: number | null = null;
  /** Waits for the next `type` event (a `key` press, for keydown), then times the switch to `legend` and `data`. */
  const arm = (o: { type: string; key?: string; legend: string; data: string | null }) => {
    settledMs = null;
    const listener = (ev: Event) => {
      if (o.key && (ev as KeyboardEvent).key !== o.key) return;
      window.removeEventListener(o.type, listener, true);
      start();
      const t0 = performance.now();
      let prev = t0;
      let quiet = -1;
      const tick = () => {
        flush();
        const shown = document.querySelector('.chart-legend .legend-title')?.textContent?.endsWith(o.legend) === true
          && (o.data === null || document.querySelector('button[aria-label="Chart data"]')?.getAttribute('title')?.includes(o.data) === true)
          && !document.querySelector('.chart-empty')
          // Data still queued for a later task: the chart is not whole yet, however quiet the gap between tasks is.
          && !document.querySelector('.chart-container[data-switching]');
        quiet = !shown ? -1 : quiet >= 0 && lastLongEnd > prev ? 0 : quiet + 1;
        prev = performance.now();
        if (quiet >= 2) settledMs = prev - t0;
        else requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    };
    window.addEventListener(o.type, listener, true);
  };
  const settled = () => settledMs;
  /** True once the page has had no long task for a second, so earlier work cannot leak into a measurement. */
  const calm = () => {
    flush();
    return performance.now() - lastLongEnd >= 1000;
  };
  Object.assign(window, { __perf: { start, stop, arm, settled, calm, hold } });
}

type PerfWindow = { __perf: { start(): void; stop(): Recording; arm(o: object): void; settled(): number | null; calm(): boolean; hold(on: boolean): void } };

interface Row {
  profile: string;
  throttle: string;
  interaction: string;
  runs: number;
  frames?: number | null;
  frame_median_ms?: number | null;
  frame_p95_ms?: number | null;
  frame_max_ms?: number | null;
  over_16_7?: number | null;
  over_50?: number | null;
  longtask_max_ms?: number | null;
  loaf_max_ms?: number | null;
  input_delay_max_ms?: number | null;
  event_max_ms?: number | null;
  settle_median_ms?: number | null;
  settle_max_ms?: number | null;
}

const COLUMNS = [
  'profile', 'throttle', 'interaction', 'runs', 'frames', 'frame_median_ms', 'frame_p95_ms', 'frame_max_ms', 'over_16_7', 'over_50',
  'longtask_max_ms', 'loaf_max_ms', 'input_delay_max_ms', 'event_max_ms', 'settle_median_ms', 'settle_max_ms',
] as const;

async function measureChart(ctx: ScenarioContext, pagePath: string, cdp: CDPSession, only: PerfFilter, extra: PerfProfiling | null): Promise<{ rows: Row[]; profiles: Map<string, string> }> {
  const { page } = ctx;
  const rows: Row[] = [];
  /**
   * The CPU profiles: of the slowest run of each interaction on the heavy chart without throttling, and of the slowest
   * Bars change on every chart and throttle measured, and of every interaction CHART_PERF_PROFILE asks for (named
   * `<interaction>-<chart>-<throttle>x` for all but the heavy chart without throttling).
   */
  const profiles = new Map<string, string>();
  const wanted = (name: PerfInteraction) => only.interactions.includes(name);
  const sleep = (ms: number) => page.waitForTimeout(ms);
  const container = page.locator('.chart-container');
  const box = async () => {
    const b = await container.boundingBox();
    if (!b) throw new Error('chart container has no box');
    return b;
  };
  const at = async (x: number, y: number) => {
    const b = await box();
    return { x: b.x + b.width * x, y: b.y + b.height * y };
  };
  const calm = () => page.waitForFunction(() => (window as unknown as PerfWindow).__perf.calm(), undefined, { polling: 100 });
  const hold = (on: boolean) => page.evaluate((v) => (window as unknown as PerfWindow).__perf.hold(v), on);
  /** A mouse path through `points`, `steps` moves to each, at the pace of a real mouse. */
  const glide = async (points: Array<{ x: number; y: number }>, steps: number) => {
    const sent: Array<Promise<void>> = [];
    for (let p = 1; p < points.length; p++) {
      for (let i = 1; i <= steps; i++) {
        const k = i / steps;
        sent.push(page.mouse.move(points[p - 1].x + (points[p].x - points[p - 1].x) * k, points[p - 1].y + (points[p].y - points[p - 1].y) * k));
        await delay(MOUSE_STEP_MS);
      }
    }
    await Promise.all(sent);
  };
  const view = async () => {
    // Clicked in the page: Playwright's click waits for stable frames first, seconds each on the heavy chart.
    await page.getByRole('toolbar', { name: 'Quick ranges' }).getByRole('button', { name: '1Y', exact: true }).evaluate((b: HTMLElement) => b.click());
    await page.mouse.move(2, 2);
  };
  /** The time axis as painted (dates and the crosshair label): cheap to read, and any pan, zoom or sweep changes it. */
  const timeAxis = async () => {
    const painted = await page.evaluate(paintedTimeAxis, TIME_AXIS_HEIGHT);
    if (!painted) throw new Error('no time axis canvas');
    return painted;
  };
  type Drawn = { id: string; anchors: unknown[] };
  /** The saved drawings once they satisfy `ok` (the app saves them a moment after a change). */
  const drawingsWhen = async (ok: (list: Drawn[]) => boolean, what: string): Promise<Drawn[]> => {
    const deadline = Date.now() + STEP_TIMEOUT_MS;
    let list: Drawn[] = [];
    while (Date.now() < deadline) {
      list = (await storedDrawings(ctx)) as Drawn[];
      if (ok(list)) return list;
      await delay(200);
    }
    throw new Error(`${what}: ${list.length} drawings saved`);
  };

  let profile: Profile;
  let throttle = 1;
  const mainChart = () => profile.name === 'heavy' && throttle === 1;
  const asked = () => extra !== null && extra.profiles.includes(profile.name) && extra.throttles.includes(throttle);
  const profiling = (name: PerfInteraction) => mainChart() || name === 'bars-1000-to-20000' || asked();
  const profileName = (name: PerfInteraction) => (mainChart() ? name : `${name}-${profile.name}-${throttle}x`);
  /** The run takes many minutes on the heavy chart: say where it is. */
  const progress = (what: string) => process.stderr.write(`chart-perf ${new Date().toISOString().slice(11, 19)} ${profile.name} ${throttle}x ${what}\n`);
  const slow = (rate: number) => cdp.send('Emulation.setCPUThrottlingRate', { rate });
  /**
   * Runs one measured repetition: throttled (preparing and checking are not, which changes no number and saves many
   * minutes on the heavy chart) and under the CPU profiler where one is wanted.
   */
  const profiled = async <T>(name: PerfInteraction, measured: () => Promise<T>): Promise<{ result: T; cpu: string | null }> => {
    const fn = async () => {
      await slow(throttle);
      try {
        return await measured();
      } finally {
        await slow(1);
      }
    };
    if (!profiling(name)) return { result: await fn(), cpu: null };
    await cdp.send('Profiler.start');
    const result = await fn();
    const { profile: cpu } = await cdp.send('Profiler.stop');
    return { result, cpu: JSON.stringify(cpu) };
  };
  const row = (interaction: string, records: Recording[], extra: Partial<Row> = {}) => {
    const frames = records.flatMap((r) => r.frames);
    rows.push({
      profile: profile.name,
      throttle: `${throttle}x`,
      interaction,
      runs: records.length,
      frames: frames.length,
      frame_median_ms: median(frames),
      frame_p95_ms: percentile(frames, 95),
      frame_max_ms: max(frames),
      over_16_7: countOver(frames, FRAME_BUDGET_MS),
      over_50: countOver(frames, SLOW_FRAME_MS),
      longtask_max_ms: max(records.map((r) => r.longtask)),
      loaf_max_ms: max(records.map((r) => r.loaf)),
      // Event Timing has no entry for moves and wheel turns, nor for anything faster than 16 ms.
      input_delay_max_ms: max(records.filter((r) => r.event > 0).map((r) => r.inputDelay)),
      event_max_ms: max(records.filter((r) => r.event > 0).map((r) => r.event)),
      ...extra,
    });
  };

  /** A continuous interaction: `prepare` and `verify` stay outside the measured time. */
  const continuous = async (name: PerfInteraction, rep: { busy?: boolean; prepare?: () => Promise<void>; act: () => Promise<void>; verify?: () => Promise<void> }) => {
    if (!wanted(name)) return;
    await ctx.step(`${profile.name} ${throttle}x ${name}`, async () => {
      progress(name);
      const records: Recording[] = [];
      let worst = -1;
      for (let i = 0; i < REPS; i++) {
        await view();
        await rep.prepare?.();
        if (!rep.busy) await calm();
        const { result, cpu } = await profiled(name, async () => {
          await page.evaluate(() => (window as unknown as PerfWindow).__perf.start());
          await rep.act();
          await sleep(200);
          return page.evaluate(() => (window as unknown as PerfWindow).__perf.stop());
        });
        records.push(result);
        const slowness = percentile(result.frames, 95) ?? 0;
        if (cpu && slowness > worst) {
          worst = slowness;
          profiles.set(profileName(name), cpu);
        }
        await rep.verify?.();
      }
      row(name, records);
    });
  };

  /** The switches of one repetition, measured one after the other. */
  const switches = async (
    parts: Array<{ name: PerfInteraction; event: { type: string; key?: string }; legend: string; data: string | null; prepare?: () => Promise<void>; act: () => Promise<void> }>,
    after?: () => Promise<void>,
  ) => {
    if (!parts.some((p) => wanted(p.name))) return;
    await ctx.step(`${profile.name} ${throttle}x ${parts.map((p) => p.name).join(' and ')}`, async () => {
      progress(parts.map((p) => p.name).join(', '));
      const results = parts.map(() => ({ records: [] as Recording[], settled: [] as number[], worst: -1 }));
      for (let i = 0; i < REPS; i++) {
        for (const [n, part] of parts.entries()) {
          await part.prepare?.();
          await calm();
          const measure = async () => {
            await page.evaluate((o) => (window as unknown as PerfWindow).__perf.arm(o), { ...part.event, legend: part.legend, data: part.data });
            await part.act();
            const handle = await page.waitForFunction(() => (window as unknown as PerfWindow).__perf.settled(), undefined, { polling: 100 });
            const settled = (await handle.jsonValue()) as number;
            return { settled, record: await page.evaluate(() => (window as unknown as PerfWindow).__perf.stop()) };
          };
          if (!wanted(part.name)) {
            await measure(); // only to get back to where the next measured switch starts
            continue;
          }
          const { result, cpu } = await profiled(part.name, measure);
          const got = results[n];
          got.records.push(result.record);
          got.settled.push(result.settled);
          if (cpu && result.settled > got.worst) {
            got.worst = result.settled;
            profiles.set(profileName(part.name), cpu);
          }
        }
        await after?.();
      }
      for (const [n, part] of parts.entries()) {
        if (!wanted(part.name)) continue;
        const got = results[n];
        row(part.name, got.records, { settle_median_ms: median(got.settled), settle_max_ms: max(got.settled) });
      }
    });
  };

  const changed = async (before: string, what: string) => {
    if (before === (await timeAxis())) throw new Error(`${what} did not change the time axis`);
  };
  const pickTrendLine = async () => {
    await page.getByRole('toolbar', { name: 'Drawing tools' }).getByRole('button', { name: 'Trend Line', exact: true }).click();
  };
  const drawLine = async (from: [number, number], to: [number, number], steps: number) => {
    const a = await at(...from);
    const b = await at(...to);
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await glide([a, b], steps);
    await page.mouse.up();
  };
  const undoTo = async (count: number) => {
    // At most two steps: the move, then the drawing itself.
    for (let i = 0; i < 2; i++) {
      const before = JSON.stringify(await drawingsWhen(() => true, 'before undo'));
      if ((JSON.parse(before) as Drawn[]).length === count) return;
      await page.keyboard.press('Control+z');
      await drawingsWhen((list) => JSON.stringify(list) !== before, 'undo changed nothing');
    }
    await drawingsWhen((list) => list.length === count, `undo did not get back to ${count} drawings`);
  };

  const load = async (p: Profile) => {
    await page.goto('about:blank');
    await sleep(1000); // the old page's last saves
    await ctx.settings.put('layout.v1', null);
    await ctx.settings.put('drawings.v2', { version: 2, sources: { 'demo:DEMO': p.drawings } });
    await ctx.settings.put('prefs.v1', { providerId: 'demo', symbol: 'DEMO', timeframe: '1d', bars: p.bars, indicators: p.indicators, historyLoading: 'all', intervalFavorites: ['1h', '1d'] }); // both timeframes a toolbar button: the switch is one click
    await page.goto(pagePath);
    await ctx.waitForChart();
    // TapeDelta arrives after the chart is made: the overlay's canvases are there before it draws.
    if (pagePath === '/webgl6') await page.locator('[data-tapedelta="ready"]').first().waitFor();
    await page.locator(`button[aria-label="Chart data"][title*="${p.bars.toLocaleString('en-US')} bars"]`).waitFor();
    const titles = p.name === 'heavy' ? ['Heavy pine', 'RSI', 'MACD', 'BB 20', 'VWAP', 'EMA 200'] : ['SMA 20'];
    // /webgl6 draws no sub panes, so the legends of RSI and MACD are on the page but hidden there.
    const legend = { state: pagePath === '/webgl6' ? ('attached' as const) : ('visible' as const) };
    for (const title of titles) await page.locator('.chart-main').getByText(title).first().waitFor(legend);
    await sleep(2000); // Pine results and fonts
    await hold(true);
    await calm();
  };

  const setCountdown = async (on: boolean) => {
    await openSettings(page, 'Charts');
    const dialog = settingsDialog(page);
    await dialog.getByLabel(/Countdown to bar close/).setChecked(on);
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'detached' });
  };

  const interactions = async () => {
    const baseline = profile.drawings.length;
    let before: string;
    await continuous('pan', {
      prepare: async () => {
        before = await timeAxis();
      },
      act: async () => {
        const from = await at(0.3, 0.3);
        const to = await at(0.75, 0.3);
        await page.mouse.move(from.x, from.y);
        await page.mouse.down();
        await glide([from, to, { x: from.x + 60, y: from.y }], 20);
        await page.mouse.up();
      },
      verify: () => changed(before, 'the pan'),
    });
    await continuous('zoom', {
      prepare: async () => {
        const c = await at(0.5, 0.3);
        await page.mouse.move(c.x, c.y);
        before = await timeAxis();
      },
      act: async () => {
        const sent: Array<Promise<void>> = [];
        for (const [direction, turns] of [[-1, 4], [1, 8], [-1, 2]]) {
          for (let i = 0; i < turns; i++) {
            sent.push(page.mouse.wheel(0, direction * 100));
            await delay(40);
          }
        }
        await Promise.all(sent);
      },
      verify: () => changed(before, 'the zoom'),
    });
    await continuous('crosshair', {
      prepare: async () => {
        before = await timeAxis();
      },
      act: async () => glide([await at(0.05, 0.1), await at(0.9, 0.5), await at(0.1, 0.55), await at(0.85, 0.08)], 15),
      verify: () => changed(before, 'the crosshair sweep'),
    });
    await continuous('draw-trend-line', {
      prepare: pickTrendLine,
      act: () => drawLine([0.25, 0.4], [0.65, 0.2], 24),
      verify: async () => {
        await drawingsWhen((list) => list.length === baseline + 1, 'the trend line was not drawn');
        await undoTo(baseline);
      },
    });
    let line: Drawn;
    await continuous('drag-drawing', {
      prepare: async () => {
        await pickTrendLine();
        await drawLine([0.3, 0.3], [0.6, 0.3], 5);
        const list = await drawingsWhen((l) => l.length === baseline + 1, 'the line to drag was not drawn');
        line = list[list.length - 1];
      },
      act: async () => {
        const mid = await at(0.45, 0.3);
        await page.mouse.move(mid.x, mid.y);
        await page.mouse.down();
        await glide([mid, await at(0.55, 0.5), await at(0.35, 0.15), await at(0.5, 0.4)], 10);
        await page.mouse.up();
      },
      verify: async () => {
        await drawingsWhen((list) => list.some((d) => d.id === line.id && JSON.stringify(d.anchors) !== JSON.stringify(line.anchors)), 'the drag did not move the line');
        await undoTo(baseline);
      },
    });

    const bars = (n: number) => `${n.toLocaleString('en-US')} bars`;
    const search = page.locator('.topbar .symbol-search input');
    const symbol = async (name: string) => {
      await search.fill(name);
      await search.press('Escape');
      await search.press('Enter');
    };
    await switches([
      { name: 'symbol-switch-away', event: { type: 'keydown', key: 'Enter' }, legend: '· DEMO:DEMO-BEAR · 1d', data: null, act: () => symbol('DEMO-BEAR') },
      { name: 'symbol-switch-back', event: { type: 'keydown', key: 'Enter' }, legend: '· DEMO:DEMO · 1d', data: null, act: () => symbol('DEMO') },
    ]);
    await switches([
      { name: 'tf-1d-to-1h', event: { type: 'click' }, legend: '· DEMO:DEMO · 1h', data: null, act: () => pickTimeframe(page, '1h') },
      { name: 'tf-1h-to-1d', event: { type: 'click' }, legend: '· DEMO:DEMO · 1d', data: null, act: () => pickTimeframe(page, '1d') },
    ]);

    const data = page.getByRole('button', { name: 'Chart data', exact: true });
    const select = page.getByRole('combobox', { name: 'Number of bars' });
    const loadButton = page.getByRole('button', { name: 'Load', exact: true });
    const loaded = (n: number) => page.locator(`button[aria-label="Chart data"][title*="${bars(n)}"]`).waitFor({ timeout: 60_000 });
    // Picking a bar count loads nothing: the user then presses Load, so the clock starts at that click.
    await switches(
      [
        {
          name: 'bars-1000-to-20000',
          event: { type: 'click' },
          legend: '· DEMO:DEMO · 1d',
          data: bars(HEAVY_BARS),
          prepare: async () => {
            await data.click();
            await select.selectOption('1000');
            await loadButton.click();
            await loaded(1000);
            await sleep(1000);
            await select.selectOption(String(HEAVY_BARS));
          },
          act: () => loadButton.click(),
        },
      ],
      () => page.keyboard.press('Escape'),
    );
  };

  const list: Profile[] = [
    { name: 'light', bars: 1000, indicators: LIGHT_INDICATORS, drawings: [] },
    { name: 'heavy', bars: HEAVY_BARS, indicators: HEAVY_INDICATORS, drawings: heavyDrawings() },
  ];
  page.setDefaultTimeout(STEP_TIMEOUT_MS);
  await page.addInitScript(installProbe);
  await cdp.send('Profiler.enable');
  await cdp.send('Profiler.setSamplingInterval', { interval: 500 });
  for (const one of list.filter((p) => only.profiles.includes(p.name))) {
    profile = one;
    for (const rate of only.throttles) {
      throttle = rate;
      await ctx.step(`load the ${one.name} chart`, () => load(one));
      await hold(!wanted('idle'));
      await continuous('idle', { busy: true, act: () => sleep(3000) });
      await hold(true);
      if (wanted('idle-countdown-off')) {
        await ctx.step('turn the countdown off', () => setCountdown(false));
        // The timers are released only once the chart is calm, so a repaint they still asked for would be in the row
        // rather than keep the chart from ever calming.
        await continuous('idle-countdown-off', {
          act: async () => {
            await hold(false);
            await sleep(3000);
          },
          verify: () => hold(true),
        });
        await ctx.step('turn the countdown back on', () => setCountdown(true));
      }
      if (one.name === 'heavy' && rate === 1) {
        await view();
        await calm();
        await ctx.screenshot('heavy');
      }
      await interactions();
    }
  }
  return { rows, profiles };
}

const git = (...args: string[]) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trim();

/** A container may be allowed less CPU time than its cores: say so, as it bounds what the numbers mean. */
function cpuQuota(): string {
  try {
    const [quota, period] = readFileSync('/sys/fs/cgroup/cpu.max', 'utf8').split(' ').map(Number);
    return quota ? ` (container quota ${quota / period} CPUs)` : '';
  } catch {
    return ''; // no cgroup v2 here
  }
}

export const chartPerf: Scenario = {
  name: 'chart-perf',
  description: 'Measures, does not capture: frame times, long tasks and settle times of pan, zoom, crosshair, drawing, symbol, timeframe and Bars changes on a light and a heavy chart at 1x and 4x CPU throttling, with CPU time split by source; takes about an hour while the heavy chart needs over a second per repaint',
  viewports: ['desktop'],
  async run(ctx) {
    const pagePath = parsePerfPath(process.env.CHART_PERF_PATH);
    const filter = process.env.CHART_PERF_ONLY;
    const only = parsePerfFilter(filter);
    const asked = process.env.CHART_PERF_PROFILE;
    const extra = parsePerfProfiling(asked);
    const cdp = await ctx.page.context().newCDPSession(ctx.page);
    const started = Date.now();
    const { rows, profiles } = await measureChart(ctx, pagePath, cdp, only, extra);
    await ctx.writeText('timings', toTsv(COLUMNS, rows));
    const written: string[] = [];
    for (const [name, cpu] of profiles) written.push(await ctx.writeFile(name, 'cpuprofile', cpu));
    // A run filtered to interactions that are not profiled has nothing to attribute.
    if (written.length === 0) return;
    const dir = path.dirname(written[0]);
    // The attribution reads every profile there: drop the ones an earlier run left, which this run did not replace.
    const stale = (await readdir(dir)).filter((f) => f.endsWith('.cpuprofile') && !written.some((w) => path.basename(w) === f));
    for (const f of stale) await rm(path.join(dir, f));
    await ctx.step('attribute the CPU profiles', async () => {
      const { stdout } = await promisify(execFile)(process.execPath, [PROBE, dir], { cwd: ROOT, timeout: 300_000 });
      const header = [
        `commit ${git('rev-parse', 'HEAD')}${git('status', '--porcelain', '--', 'client', 'server', 'shared', 'e2e') ? ' with uncommitted changes' : ''}`,
        `cores ${availableParallelism()}${cpuQuota()}`,
        `user agent ${await ctx.page.evaluate(() => navigator.userAgent)}`,
        `run took ${Math.round((Date.now() - started) / 1000)} s`,
        ...(pagePath !== '/' ? [`page: CHART_PERF_PATH=${pagePath}`] : []),
        ...(filter ? [`filtered: CHART_PERF_ONLY=${filter}`] : []),
        ...(asked ? [`also profiled: CHART_PERF_PROFILE=${asked}`] : []),
        'CPU profiles of the slowest run of each interaction on the heavy chart at 1x, and of the Bars change on every chart (main thread only)',
      ];
      await ctx.writeText('attribution', `${header.join('\n')}\n\n${stdout}`);
    });
  },
};
