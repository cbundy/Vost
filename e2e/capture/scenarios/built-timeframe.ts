import { waitLive, openChartData, closeChartData, currentTimeframe, openIntervals, pickTimeframe } from '../topbar.ts';
import type { Scenario } from '../scenario.ts';

export const builtTimeframe: Scenario = {
  name: 'built-timeframe',
  description: 'Coinbase on the fake upstream: the interval grid marks built intervals, 4h loads a chart built from 1h and streams live, and the Build setting builds every higher timeframe from the next lower one',
  viewports: ['desktop', 'narrow'],
  async run(ctx) {
    const { page } = ctx;
    const narrow = ctx.viewport === 'narrow';
    const more = page.getByRole('button', { name: 'More', exact: true });
    const providerSelect = narrow ? page.getByRole('dialog', { name: 'More' }).locator('select').first() : page.locator('.topbar select').first();
    const title = (name: string, symbol: string, tf: string) => page.locator('.chart-legend .legend-title', { hasText: `${name} · ${symbol} · ${tf}` });
    // The grid marks a built interval with * and names its base: read what the given cells show.
    const expectGrid = async (expected: string[]) => {
      const menu = await openIntervals(page);
      const labels: string[] = [];
      for (const iv of ['1m', '5m', '15m', '30m', '1h', '4h', '1d', '1w', '1M']) {
        const text = (await menu.locator(`[data-interval="${iv}"]`).first().textContent()) ?? '';
        labels.push(text.endsWith('*') ? `${iv} *` : iv);
      }
      if (JSON.stringify(labels) !== JSON.stringify(expected)) throw new Error(`the grid shows ${labels.join(', ')}, expected ${expected.join(', ')}`);
    };
    const expectBase = async (iv: string, base: string) => {
      const title = await (await openIntervals(page)).locator(`[data-interval="${iv}"]`).first().getAttribute('title');
      if (title !== `Built from ${base}`) throw new Error(`${iv} title is ${title}, expected Built from ${base}`);
    };
    const closeGrid = () => page.keyboard.press('Escape');
    await ctx.step('open app', () => page.goto('/'));
    await ctx.waitForChart();
    await ctx.step('switch to Coinbase', async () => {
      if (narrow) await more.click();
      await providerSelect.selectOption('coinbase');
      await title('Coinbase', 'COINBASE:BTC-USD', '1h').waitFor();
      if (narrow) await page.keyboard.press('Escape');
    });
    await ctx.step('the grid marks the built intervals', async () => {
      await expectGrid(['1m', '5m', '15m', '30m *', '1h', '4h *', '1d', '1w *', '1M *']);
      await expectBase('4h', '1h');
    });
    await ctx.screenshot('picker');
    await ctx.step('pick 4h and keep it', async () => {
      await pickTimeframe(page, '4h');
      await title('Coinbase', 'COINBASE:BTC-USD', '4h').waitFor();
      await page.locator('.chart-legend .legend-ohlc').waitFor();
      const value = await currentTimeframe(page);
      if (value !== '4h') throw new Error(`timeframe snapped back to ${value}`);
    });
    await ctx.screenshot('chart');
    const buildButton = async () => (await openChartData(page)).getByRole('button', { name: 'Build higher timeframes from lower ones' });
    if (narrow) {
      await ctx.step('the Build setting sits in the Chart data pop-up, off', async () => {
        const pressed = await (await buildButton()).getAttribute('aria-pressed');
        if (pressed !== 'false') throw new Error(`Build is aria-pressed=${pressed}, expected false`);
      });
      await ctx.screenshot('setting-off');
      await ctx.step('turn Build on: every interval above 1m is marked and 4h reloads', async () => {
        await (await buildButton()).click();
        await closeChartData(page);
        await title('Coinbase', 'COINBASE:BTC-USD', '4h').waitFor();
        await expectGrid(['1m', '5m *', '15m *', '30m *', '1h *', '4h *', '1d *', '1w *', '1M *']);
      });
      await ctx.screenshot('setting-on-grid');
      await closeGrid();
      await openChartData(page);
      await ctx.screenshot('setting-on');
      return;
    }
    await ctx.step('charts open live: LIVE and the last 4h bar updates from the 1h stream', async () => {
      const ohlc = page.locator('.chart-legend .legend-ohlc');
      const before = await ohlc.innerText();
      await waitLive(page, 'live');
      await page.waitForFunction(
        (text) => (document.querySelector('.chart-legend .legend-ohlc') as HTMLElement | null)?.innerText !== text,
        before,
        { timeout: 20_000 },
      );
    });
    await ctx.screenshot('live');
    await ctx.step('the Build setting is off', async () => {
      const pressed = await (await buildButton()).getAttribute('aria-pressed');
      await closeChartData(page);
      if (pressed !== 'false') throw new Error(`Build is aria-pressed=${pressed}, expected false`);
    });
    await ctx.step('turn Build on: every interval above 1m is marked, Live stays on, and 4h reloads', async () => {
      await (await buildButton()).click();
      await closeChartData(page);
      await expectGrid(['1m', '5m *', '15m *', '30m *', '1h *', '4h *', '1d *', '1w *', '1M *']);
      await expectBase('1h', '15m');
      await title('Coinbase', 'COINBASE:BTC-USD', '4h').waitFor();
      await waitLive(page, 'live');
    });
    await ctx.screenshot('setting-on-grid');
    await ctx.step('pick 1h: the chart loads built from 15m', async () => {
      await closeGrid();
      const before = ctx.requests.length;
      await pickTimeframe(page, '1h');
      await title('Coinbase', 'COINBASE:BTC-USD', '1h').waitFor();
      const asked = ctx.requests.slice(before).filter((u) => u.includes('/api/history') && u.includes('timeframe=1h'));
      if (!asked.some((u) => u.includes('source=built'))) throw new Error(`no source=built history request: ${asked.join(', ')}`);
    });
    await ctx.screenshot('setting-on');
  },
};
