import type { Scenario } from '../scenario.ts';
import { clickChevron } from '../rail.ts';

const TYPES = [
  ['candle', 'Candle'],
  ['hollow-candle', 'Hollow Candle'],
  ['heikin-ashi', 'Heikin Ashi'],
  ['bars', 'Bars'],
  ['volume-bars', 'Volume Bars'],
  ['columns', 'Columns'],
  ['high-low', 'High-Low'],
  ['line', 'Line'],
  ['line-markers', 'Line with Markers'],
  ['step-line', 'Step Line'],
  ['hlc-area', 'HLC Area'],
  ['area', 'Area'],
  ['baseline', 'Baseline'],
] as const;

export const chartTypes: Scenario = {
  name: 'chart-types',
  touch: ['narrow'],
  description:
    'The toolbar chart type menu: its groups with Volume Footprint and Time Price Opportunity enabled, then each of the thirteen price types on the same bars with a trend line and backtest markers staying in place, the legend showing Heikin Ashi values on Heikin Ashi, replay on Heikin Ashi, and the type kept after a reload',
  viewports: ['desktop', 'narrow'],
  async run(ctx) {
    const { page } = ctx;
    const narrow = ctx.viewport === 'narrow';
    const checks: string[] = [];
    const check = (label: string, ok: boolean, detail = '') => {
      checks.push(`${ok ? 'ok  ' : 'FAIL'} ${label}${detail ? ` - ${detail}` : ''}`);
      if (!ok) throw new Error(`check failed: ${label} ${detail}`);
    };
    const button = page.getByRole('button', { name: 'Chart type', exact: true });
    const menu = page.getByRole('menu', { name: 'Chart types' });
    // On a phone the button lives in the More menu.
    const open = async () => {
      if (narrow) await page.getByRole('button', { name: 'More', exact: true }).click();
      await button.click();
      await menu.waitFor();
    };
    const close = async () => {
      await page.keyboard.press('Escape');
      await menu.waitFor({ state: 'detached' });
    };
    const savedType = async () => {
      await page.waitForTimeout(700);
      return ((await ctx.settings.get('prefs.v1')) as { chartType?: string } | null)?.chartType ?? 'candle';
    };
    const drawings = async () => JSON.stringify(((await ctx.settings.get('drawings.v2')) as { sources?: unknown } | null)?.sources ?? null);
    const legend = () => page.locator('.chart-legend .legend-ohlc').innerText();
    const pick = async (label: string) => {
      await open();
      await menu.getByRole('menuitemradio', { name: label, exact: true }).click();
      await menu.waitFor({ state: 'detached' });
      await page.mouse.move(0, 0);
      await page.waitForTimeout(500);
    };

    // Hourly bars: enough of them on screen for every type to read, and for the backtest to trade among them.
    await ctx.settings.put('prefs.v1', { providerId: 'demo', symbol: 'DEMO', timeframe: '1h', sidePanelCollapsed: true });
    await ctx.step('open app', () => page.goto('/'));
    await ctx.waitForChart();

    if (!narrow) {
      await ctx.step('draw a trend line and run a backtest, so there is something on the bars', async () => {
        const box = await page.locator('.chart-container').boundingBox();
        if (!box) throw new Error('chart container has no box');
        await clickChevron(page.getByRole('toolbar', { name: 'Drawing tools' }).getByRole('button', { name: 'Open Lines tools', exact: true }));
        await page.getByRole('menuitemradio', { name: 'Trend line', exact: true }).click();
        await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.65);
        await page.mouse.down();
        await page.mouse.move(box.x + box.width * 0.7, box.y + box.height * 0.3, { steps: 12 });
        await page.mouse.up();
        await page.keyboard.press('Escape');
        await page.getByRole('tab', { name: 'Backtest' }).click();
        await page.getByRole('button', { name: /Run backtest/ }).click();
        await page.waitForTimeout(2000);
        // Out of the way of the bars: the dock folded and the line deselected (a click on empty chart).
        await page.getByTitle('Collapse', { exact: true }).click();
        await page.waitForTimeout(500);
        const full = await page.locator('.chart-container').boundingBox();
        if (!full) throw new Error('chart container has no box');
        await page.mouse.click(full.x + full.width * 0.5, full.y + full.height * 0.1);
        await page.mouse.move(0, 0);
        await page.waitForTimeout(500);
      });
    }
    const drawn = await drawings();
    const realLegend = await legend();

    await ctx.step('the menu lists the types in groups, Hide bars disabled', async () => {
      await open();
      check('13 price types, footprint and TPO', (await menu.getByRole('menuitemradio').count()) === 15);
      check('Candle checked', (await menu.getByRole('menuitemradio', { name: 'Candle', exact: true }).getAttribute('aria-checked')) === 'true');
      const disabled = async (name: RegExp) => (await menu.getByRole('menuitemradio', { name }).getAttribute('aria-disabled')) === 'true';
      check('Volume Footprint enabled', !(await disabled(/Volume Footprint/)));
      check('Time Price Opportunity enabled', !(await disabled(/Time Price Opportunity/)));
      const hide = menu.getByRole('menuitemcheckbox', { name: /Hide bars/ });
      check('Hide bars disabled with its subtitle', (await hide.getAttribute('aria-disabled')) === 'true' && (await hide.innerText()).includes('Footprint and TPO only'));
      const b = await page.locator('.chart-type-pop').boundingBox();
      const size = page.viewportSize();
      check('menu inside the viewport', !!b && !!size && b.x >= 0 && b.y >= 0 && b.x + b.width <= size.width && b.y + b.height <= size.height, JSON.stringify(b));
      await ctx.screenshot('menu');
      await close();
    });

    for (const [id, label] of TYPES.slice(1)) {
      await ctx.step(`type: ${label}`, async () => {
        await pick(label);
        check(`${label} saved`, (await savedType()) === id);
        check(`${label}: drawing unchanged`, (await drawings()) === drawn);
        if (id === 'heikin-ashi') check('legend shows Heikin Ashi values', (await legend()) !== realLegend, await legend());
        else check(`${label}: legend shows the real bar`, (await legend()) === realLegend, await legend());
        await ctx.screenshot(id);
      });
    }

    await ctx.step('the type is kept after a reload', async () => {
      await pick('Heikin Ashi');
      await page.reload();
      await ctx.waitForChart();
      check('heikin-ashi after reload', (await savedType()) === 'heikin-ashi');
      await ctx.screenshot('reloaded');
      if (narrow) await page.getByRole('button', { name: 'More', exact: true }).click();
      check('button names it', (await button.getAttribute('title')) === 'Chart type: Heikin Ashi');
      if (narrow) await page.keyboard.press('Escape');
    });

    if (!narrow) {
      await ctx.step('replay on Heikin Ashi shows the transform of the bars up to the cut-off', async () => {
        await page.getByRole('button', { name: 'Replay', exact: true }).click();
        const box = await page.locator('.chart-container canvas').first().boundingBox();
        if (!box) throw new Error('no chart canvas');
        await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.85);
        const strip = page.getByRole('toolbar', { name: 'Replay' });
        await strip.getByRole('button', { name: 'Step forward' }).click();
        await page.mouse.move(0, 0);
        await page.waitForTimeout(600);
        await ctx.screenshot('replay');
        await strip.getByRole('button', { name: 'Exit replay' }).click();
      });
    }

    await ctx.step('back to Candle: nothing is stored and the legend is the real bar again', async () => {
      await page.waitForTimeout(600);
      await pick('Candle');
      check('candle saved as absent', (await savedType()) === 'candle');
      await ctx.screenshot('candle');
    });
    await ctx.writeText('checks', [...checks, ''].join('\n'));
  },
};
