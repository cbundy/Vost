import type { Page } from 'playwright';
import type { Scenario, ScenarioContext } from '../scenario.ts';
import { addIndicatorFromBrowser } from '../indicator-browser.ts';
import { showSideSection } from '../side-panel.ts';
import { pickTimeframe } from '../topbar.ts';

const PREFS = { providerId: 'binance', symbol: 'BTCUSDT', timeframe: '1m' };
/** A band of history some hundreds of pixels wide at the closest zoom, ending before the minute does. */
const HISTORY_MS = 28_000;

/** Pixels of the chart's canvases in the heatmap's amber, which neither the candles nor the grid use. */
const heatPixels = (page: Page): Promise<number> =>
  page.locator('.chart-container').evaluate((chart) => {
    let n = 0;
    for (const canvas of chart.querySelectorAll('canvas')) {
      if (canvas.width === 0 || canvas.height === 0) continue;
      const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
      for (let i = 0; i < data.length; i += 4) {
        // Amber however faint over the ground: green stands further above blue than red does above green.
        const [r, g, b, a] = [data[i], data[i + 1], data[i + 2], data[i + 3]];
        if (a > 40 && r - g > 10 && g - b > r - g) n++;
      }
    }
    return n;
  });

/** Wheels the time scale in to the last bar or two. */
export async function zoomIn(page: Page, steps: number): Promise<void> {
  const pane = (await page.locator('.chart-container table tr:first-child td:nth-child(2)').first().boundingBox())!;
  // The wheel zooms about the pointer: at the pane's right edge, the last bar and its offset stay where they are.
  await page.mouse.move(pane.x + pane.width - 1, pane.y + pane.height / 2);
  for (let i = 0; i < steps; i++) {
    await page.mouse.wheel(0, -400);
    await page.waitForTimeout(20);
  }
  await page.mouse.move(0, 0);
}

/** Drags the price scale so it spans more: the fake book's price stays put while the candles move on. */
export async function squeezePrices(page: Page, times: number): Promise<void> {
  const box = (await page.locator('.chart-container').first().boundingBox())!;
  for (let i = 0; i < times; i++) {
    await page.mouse.move(box.x + box.width - 30, box.y + box.height * 0.3);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width - 30, box.y + box.height * 0.75, { steps: 20 });
    await page.mouse.up();
  }
  await page.mouse.move(0, 0);
}

async function open(ctx: ScenarioContext, prefs: object): Promise<void> {
  const { page } = ctx;
  // Leave the page before seeding: what it still has to save would overwrite the seed.
  await page.goto('about:blank');
  await ctx.settings.put('prefs.v1', { ...PREFS, ...prefs });
  await page.goto('/');
  await page.locator('.chart-container canvas').first().waitFor({ state: 'visible' });
  await page.locator('.chart-container[data-switching]').waitFor({ state: 'detached' });
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
}

export const orderFlowHeatmap: Scenario = {
  name: 'order-flow-heatmap',
  description:
    'The Order Book Heatmap on a 1-minute BTC chart, fed by the fake Binance: added from the indicator browser while the feed is held back (Still loading and Retry), Retry bringing the book, the bands behind the candles after some seconds, the Heat row of the Style tab, the history kept across a change of timeframe, and the note on the demo symbol',
  viewports: ['desktop', 'narrow'],
  video: true,
  async run(ctx) {
    const { page, viewport } = ctx;
    const narrow = viewport === 'narrow';
    const row = page.locator('.legend-row', { hasText: 'Order Book Heatmap' });

    await ctx.step('add the heatmap from the indicator browser while the feed does not answer', async () => {
      if (!narrow) await page.setViewportSize({ width: 1600, height: 900 });
      // The first request is never answered, so that stream stays connecting; only a new one (Retry) gets through.
      let held = false;
      await page.route('**/api/orderflow?*', (route) => {
        if (held) return route.fallback();
        held = true;
      });
      await open(ctx, {});
      // Without the moving average, whose line is near the heatmap's colour.
      const sma = page.locator('.legend-row', { hasText: 'SMA' });
      await sma.hover();
      await sma.getByRole('button', { name: /- Remove$/ }).click();
      await addIndicatorFromBrowser(page, 'order-book-heatmap', narrow);
      if (narrow) await page.keyboard.press('Escape');
      else await showSideSection(page, 'Watchlist', narrow);
      await row.locator('.legend-row-note', { hasText: /^Still loading [3-9]s$/ }).waitFor();
      await row.getByRole('button', { name: 'Retry' }).waitFor();
    });
    await ctx.screenshot('loading');

    await ctx.step('Retry opens the stream again, and the book arrives', async () => {
      // History that starts some 20 seconds into a minute draws to the right of that bar's body, not behind it.
      await page.waitForFunction(() => new Date().getSeconds() >= 20 && new Date().getSeconds() < 24, null, { timeout: 65_000 });
      await row.getByRole('button', { name: 'Retry' }).click();
      await row.locator('.legend-row-note').waitFor({ state: 'detached' });
    });

    await ctx.step('the bands build up behind the candles', async () => {
      await zoomIn(page, narrow ? 48 : 60);
      await squeezePrices(page, 1);
      await page.waitForTimeout(HISTORY_MS);
      await ctx.screenshot('bands');
      const n = await heatPixels(page);
      if (n < 200) throw new Error(`only ${n} heatmap pixels`);
    });

    await ctx.step('the eye hides it and brings it back with the history sampled meanwhile', async () => {
      const before = await heatPixels(page);
      await row.hover();
      await row.getByRole('button', { name: 'Order Book Heatmap - Hide' }).click();
      await page.waitForTimeout(2000);
      const hidden = await heatPixels(page);
      if (hidden > before / 20) throw new Error(`hidden, it still draws ${hidden} of ${before} pixels`);
      await row.hover();
      await row.getByRole('button', { name: 'Order Book Heatmap - Show' }).click();
      await page.waitForTimeout(500);
      const shown = await heatPixels(page);
      // A new minute may have rescaled the chart meanwhile, so only that it is back.
      if (shown < before / 5) throw new Error(`shown again it draws ${shown} pixels, ${before} before`);
    });

    await ctx.step('the Heat row of the Style tab', async () => {
      await row.hover();
      await row.getByRole('button', { name: 'Order Book Heatmap - Settings' }).click();
      const dialog = page.getByRole('dialog');
      await dialog.getByRole('tab', { name: 'Style' }).click();
      await dialog.getByRole('checkbox', { name: 'Heat' }).waitFor();
      await page.waitForTimeout(500);
    });
    await ctx.screenshot('style');
    await page.keyboard.press('Escape');
    if (narrow) return;

    await ctx.step('a change of timeframe keeps the history', async () => {
      await page.mouse.move(0, 0);
      await pickTimeframe(page, '5m');
      await page.locator('.chart-container[data-switching]').waitFor({ state: 'detached' });
      await zoomIn(page, 42);
      // The fake book's price stays put while the candles move on: squeeze the price scale to take both in.
      await squeezePrices(page, 2);
      await page.waitForTimeout(1000);
      await ctx.screenshot('timeframe');
      if ((await row.locator('.legend-row-note').count()) > 0) throw new Error('loading again after a timeframe change');
      const n = await heatPixels(page);
      if (n < 20) throw new Error(`only ${n} heatmap pixels at 5m`);
    });

    await ctx.step('a market without order flow says so', async () => {
      // Back to auto-scale: a double click on the price scale.
      const box = (await page.locator('.chart-container').first().boundingBox())!;
      await page.mouse.dblclick(box.x + box.width - 30, box.y + box.height / 2);
      await page.getByLabel('Provider', { exact: true }).selectOption('demo');
      await page.locator('.chart-container[data-switching]').waitFor({ state: 'detached' });
      await row.locator('.legend-row-note', { hasText: 'No order flow for this market' }).waitFor();
      if ((await row.getByRole('button', { name: 'Retry' }).count()) > 0) throw new Error('Retry on a market without order flow');
    });
    await ctx.screenshot('unavailable');
  },
};
