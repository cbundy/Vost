import { generateDemoCandles } from '../../../client/src/lib/providers/demo.ts';
import { blankCanvases } from '../canvasCheck.ts';
import type { Scenario } from '../scenario.ts';

/** One of the app's bar counts: the demo walk, and so the drawings' prices, depend on it. */
const BARS = 1000;

const PINE = `//@version=6
indicator("Engine check", overlay=true, max_lines_count=50, max_labels_count=50, max_boxes_count=20)
fast = ta.ema(close, 9)
slow = ta.ema(close, 30)
f = plot(fast, "Fast", color.orange)
s = plot(slow, "Slow", color.blue)
fill(f, s, color=color.new(color.blue, 85))
plotshape(ta.crossover(fast, slow), "Up", shape.triangleup, location.belowbar, color.green, size=size.small)
plotshape(ta.crossunder(fast, slow), "Down", shape.triangledown, location.abovebar, color.red, size=size.small)
if bar_index == last_bar_index - 24
    box.new(bar_index, high * 1.03, bar_index + 12, low * 0.98, border_color=color.purple, bgcolor=color.new(color.purple, 88))
    line.new(bar_index, low * 0.93, bar_index + 22, high * 0.96, color=color.gray, style=line.style_dashed)
    label.new(bar_index + 4, high * 1.05, "Pine label", color=color.purple, textcolor=color.white)
if barstate.islast
    t = table.new(position.middle_left, 1, 2, border_width=1)
    table.cell(t, 0, 0, "Pine table", bgcolor=color.new(color.gray, 80))
    table.cell(t, 0, 1, str.tostring(close, "#.##"))
`;

const builtin = (kind: string, color: string, params: Record<string, number> = {}) => ({ id: `ind_webgl_${kind}`, kind, params, color, visible: true });

const INDICATORS = [
  builtin('volume', '#64748b'),
  builtin('sma', '#f59e0b', { length: 20 }),
  builtin('rsi', '#eab308', { length: 14 }),
  { id: 'ind_webgl_pine', kind: 'pine', params: {}, color: '#22d3ee', visible: true, source: PINE, inputs: {} },
];

/** One drawing of each of several kinds, over the daily bars the chart opens on. */
function drawings() {
  const bars = generateDemoCandles({ bars: BARS, timeframe: '1d', seed: 1337 });
  const back = (n: number) => bars[bars.length - 1 - n];
  const point = (n: number, price: number) => ({ time: back(n).time, price });
  // All within the last four weeks, which the chart opens on.
  return [
    { id: 'w-trend', tool: 'trendLine', anchors: [point(27, back(27).low * 0.97), point(17, back(17).high)] },
    { id: 'w-fib', tool: 'fibRetracement', anchors: [point(16, back(16).high), point(10, back(10).low)] },
    { id: 'w-rect', tool: 'rectangle', anchors: [point(26, back(26).high * 1.08), point(19, back(19).high * 1.02)] },
    { id: 'w-text', tool: 'text', anchors: [point(14, back(14).high * 1.1)], text: 'Same saved drawings' },
    { id: 'w-long', tool: 'longPosition', anchors: [point(7, back(7).close), point(1, back(7).close * 1.1), point(1, back(7).close * 0.95)] },
  ];
}

export const webgl: Scenario = {
  name: 'webgl',
  description:
    'The same saved chart (volume, SMA 20, RSI in its own pane, drawings, a Pine indicator with plots and drawings, the crosshair over a bar) on / and on /webgl, one desktop screenshot of each; fails on a console or page error, and on a blank chart canvas on /webgl; then /webgl without WebGL, which offers the main page',
  viewports: ['desktop'],
  async run(ctx) {
    const { page } = ctx;
    const errors: string[] = [];
    // The browser logs every 404, and a settings document nobody has saved yet answers one.
    const unsaved = (url: string, text: string) => url.includes('/api/settings/') && text.includes('status of 404');
    page.on('console', (m) => m.type() === 'error' && !unsaved(m.location().url, m.text()) && errors.push(m.text()));
    page.on('pageerror', (e) => errors.push(String(e)));

    // One instant for both pages. The price axis is as wide as its widest text, which can be the countdown's even while it
    // is off, and digits differ in width: by the real clock the two axes would differ by when each page was opened. Noon
    // of today, so that the daily bars are the ones `drawings()` reads. Timers still run.
    await page.clock.setFixedTime(new Date(new Date().setUTCHours(12, 0, 0, 0)));

    // The library keeps the text sizes it first measured (docs/spikes/webgl-engine/), so here the app's script is held
    // back until the fonts are in: else the two shots would differ by how soon each page's font arrived.
    await page.route('**/assets/index-*.js', async (route) => {
      await page.evaluate(async () => {
        for (;;) {
          const faces = await Promise.all([400, 500, 600, 700].map((weight) => document.fonts.load(`${weight} 11px "Vost Inter"`)));
          if (faces.every((found) => found.length > 0)) return;
          await new Promise((resolve) => setTimeout(resolve, 20)); // the style sheet is not in yet
        }
      });
      await route.fallback();
    });

    for (const [name, path] of [['main', '/'], ['webgl', '/webgl']]) {
      await ctx.step(`open the saved chart on ${path}`, async () => {
        // Seeded again for each page, once the one before has made its last saves.
        await page.goto('about:blank');
        await page.waitForTimeout(1000);
        await ctx.settings.put('layout.v1', null);
        await ctx.settings.put('drawings.v2', { version: 2, sources: { 'demo:DEMO': drawings() } });
        // Without the bar countdown: its ticking label would differ between the two shots.
        await ctx.settings.put('prefs.v1', { providerId: 'demo', symbol: 'DEMO', timeframe: '1d', bars: BARS, indicators: INDICATORS, barCountdown: false });
        await page.goto(path);
        await ctx.waitForChart();
        await page.locator(`button[aria-label="Chart data"][title*="${BARS.toLocaleString('en-US')} bars"]`).waitFor();
        for (const title of ['SMA 20', 'RSI', 'Engine check']) await page.locator('.chart-main').getByText(title).first().waitFor();
        await page.waitForTimeout(2000); // Pine results and fonts
        const box = await page.locator('.chart-container').boundingBox();
        if (!box) throw new Error('chart container has no box');
        await page.mouse.move(box.x + box.width * 0.55, box.y + box.height * 0.3);
        await page.waitForTimeout(500);
      });
      await ctx.screenshot(name);
      if (path === '/webgl') {
        await ctx.step('every chart canvas on /webgl has something drawn', async () => {
          const { count, blank } = await blankCanvases(page, '.chart-container canvas');
          if (count === 0) throw new Error('no chart canvas');
          if (blank.length) throw new Error(`blank canvas ${blank.join(', ')} of ${count}`);
        });
      }
      await ctx.step(`no errors on ${path}`, async () => {
        if (errors.length) throw new Error(errors.join(' | '));
      });
    }

    await ctx.step('a browser without WebGL is told so, with a way to the main page', async () => {
      const bare = await page.context().newPage();
      await bare.addInitScript(() => {
        const real = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, options?: unknown) {
          return kind.startsWith('webgl') ? null : real.call(this, kind, options);
        } as typeof real;
      });
      await bare.goto('/webgl');
      await bare.getByRole('heading', { name: 'This page needs WebGL' }).waitFor();
      await ctx.screenshot('unavailable', bare);
      await bare.getByRole('link', { name: 'Open the main page' }).click();
      await bare.locator('.chart-container canvas').first().waitFor({ state: 'visible' });
      await bare.close();
    });
  },
};
