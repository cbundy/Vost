import type { Locator, Page } from 'playwright';
import type { Scenario, ScenarioContext } from '../scenario.ts';

const PREFS = { providerId: 'binance', symbol: 'BTCUSDT', timeframe: '1m', sidePanelCollapsed: true };
/** The bars the scripted trades fill. */
const FILLED_BARS = 16;

/**
 * Answers the order flow stream with trades spread over each of the chart's newest bars, as if the chart had been open
 * that long: the fake exchange's trades stay at one price and only start now, so they cannot show a footprint that
 * follows the candles. The book only tells the price step.
 */
async function scriptTrades(ctx: ScenarioContext): Promise<void> {
  const { page } = ctx;
  await page.unroute('**/api/orderflow?*');
  const res = await page.request.get('/api/history?provider=binance&symbol=BTCUSDT&timeframe=1m&bars=500');
  if (!res.ok()) throw new Error(`/api/history answered ${res.status()}`);
  const candles = (await res.json()) as { time: number; open: number; high: number; low: number; close: number }[];
  let seed = 7;
  const random = () => (seed = (seed * 48_271) % 2_147_483_647) / 2_147_483_647;
  const trades = candles.slice(-FILLED_BARS).flatMap((c) =>
    Array.from({ length: 500 }, (_, i) => ({
      time: c.time * 1000 + i * 100,
      // More trade near the middle of a bar than at its ends.
      price: Math.round(c.low + ((c.high - c.low) * (random() + random())) / 2),
      size: Number((0.01 + random() ** 3 * 0.6).toFixed(4)),
      side: random() < (c.close >= c.open ? 0.57 : 0.43) ? 'buy' : 'sell',
    })),
  );
  const last = Math.round(candles[candles.length - 1].close);
  const sub = 'binance:BTCUSDT';
  const event = (name: string, data: object) => `event: ${name}\ndata: ${JSON.stringify({ sub, ...data })}\n\n`;
  const body =
    'retry: 3600000\n\n' +
    event('status', { status: 'live' }) +
    event('book', { bids: [[last - 1, 1], [last - 2, 1]], asks: [[last + 1, 1], [last + 2, 1]], seq: 1 }) +
    event('trades', { trades });
  await page.route('**/api/orderflow?*', (route) => route.fulfill({ status: 200, contentType: 'text/event-stream', body }));
}

/** The price pane, without the price scale. */
const pricePane = async (page: Page) => (await page.locator('.chart-container table tr:first-child td:nth-child(2)').first().boundingBox())!;

/**
 * Drags the time scale to widen (`factor` above 1) or narrow the bars: a drag scales the bar spacing by how far from the
 * right edge it ends against where it began.
 */
async function scaleBars(page: Page, factor: number): Promise<void> {
  const pane = await pricePane(page);
  const axis = (await page.locator('.chart-container table tr:last-child td:nth-child(2)').first().boundingBox())!;
  const right = pane.x + pane.width;
  const from = Math.min(pane.width - 2, (pane.width - 2) / factor);
  await page.mouse.move(right - from, axis.y + axis.height / 2);
  await page.mouse.down();
  await page.mouse.move(right - from * factor, axis.y + axis.height / 2, { steps: 20 });
  await page.mouse.up();
  await page.mouse.move(0, 0);
  await page.waitForTimeout(800);
}

async function open(ctx: ScenarioContext): Promise<void> {
  const { page } = ctx;
  // Leave the page before seeding: what it still has to save would overwrite the seed.
  await page.goto('about:blank');
  await ctx.settings.put('prefs.v1', PREFS);
  await page.goto('/');
  await page.locator('.chart-container canvas').first().waitFor({ state: 'visible' });
  await page.locator('.chart-container[data-switching]').waitFor({ state: 'detached' });
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
}

/**
 * The settings dialog behind the gear of the legend row, from the zoomed-in chart: its General tab, lists and help, then
 * the chart in each mode, and the settings still there after a reload.
 */
async function settingsSteps(ctx: ScenarioContext, row: Locator): Promise<void> {
  const { page, viewport } = ctx;
  const dialog = page.locator('.fp-settings');
  const openSettings = async () => {
    await row.hover();
    await row.getByRole('button', { name: 'Volume Footprint - Settings' }).click();
    await dialog.waitFor();
  };
  const closeSettings = async () => {
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'detached' });
    await page.mouse.move(0, 0);
    await page.waitForTimeout(300);
  };
  const toggle = (name: string) => dialog.getByRole('switch', { name }).click();
  const pick = async (list: string, option: string) => {
    await dialog.getByRole('combobox', { name: list, exact: true }).click();
    await page.getByRole('listbox', { name: list }).getByRole('option', { name: option }).click();
  };
  const showTop = () => dialog.locator('.modal-body').evaluate((el) => el.scrollTo(0, 0));
  /** Opens a list, captures it and closes it again. */
  const captureList = async (list: string, name: string) => {
    await dialog.getByRole('combobox', { name: list, exact: true }).click();
    const listbox = page.getByRole('listbox', { name: list });
    await listbox.locator('[aria-selected="true"]').waitFor();
    await ctx.screenshot(name);
    await page.keyboard.press('Escape');
    await listbox.waitFor({ state: 'detached' });
  };
  const captureHelp = async (title: string, name: string) => {
    await dialog.getByRole('button', { name: `Help: ${title}`, exact: true }).click();
    const help = page.getByRole('dialog', { name: title, exact: true });
    await help.getByRole('link', { name: 'Learn more' }).waitFor();
    await ctx.screenshot(name);
    await page.keyboard.press('Escape');
    await help.waitFor({ state: 'detached' });
  };
  const chart = async (name: string, change: () => Promise<void>) => {
    await openSettings();
    await change();
    await closeSettings();
    await ctx.screenshot(name);
  };

  await ctx.step('the gear on the legend row opens the General tab', async () => {
    await openSettings();
    await dialog.getByRole('combobox', { name: 'Row size' }).getByText(/^Auto \(\d+ ticks?\)$/).waitFor();
    for (const tab of ['Profile', 'Imbalance', 'Filters', 'Colors']) {
      if (await dialog.getByRole('tab', { name: tab }).isEnabled()) throw new Error(`the ${tab} tab is enabled`);
    }
    await ctx.screenshot('settings');
    await captureList('Unit', 'unit-list');
    await toggle('Big trades only');
    await dialog.getByRole('spinbutton', { name: 'Min cell volume' }).waitFor();
    await ctx.screenshot('big-trades');
    await toggle('Big trades only');
    await dialog.getByRole('button', { name: 'Vol Above POC' }).scrollIntoViewIfNeeded();
    await ctx.screenshot('settings-stats');
    await captureHelp('Stats rows', 'help-stats');
    await showTop();
    await captureList('Display mode', 'display-list');
    await captureHelp('Display mode', 'help-display');
    await closeSettings();
  });

  await ctx.step('each display mode draws on the chart', async () => {
    await chart('delta', () => pick('Display mode', 'Delta'));
    await chart('total', () => pick('Display mode', 'Total'));
    await chart('cluster', () => pick('Display mode', 'Cluster'));
    await chart('time', async () => {
      await pick('Display mode', 'Split');
      await dialog.getByRole('radio', { name: 'Time' }).click();
    });
  });

  await ctx.step('a thin candle behind the rows, in USD', async () => {
    await chart('behind-usd', async () => {
      await dialog.getByRole('radio', { name: 'None' }).click();
      await pick('Unit', 'USD');
      await pick('Candle', 'Thin');
      await pick('Candle Position', 'Behind');
    });
  });

  await ctx.step('Classic Presets, then the Delta and Cum delta stats rows', async () => {
    await chart('stats', async () => {
      await dialog.getByRole('button', { name: 'Apply' }).click();
      await showTop();
      await pick('Unit', 'Coin');
      await dialog.getByRole('button', { name: 'Delta', exact: true }).click();
      await dialog.getByRole('button', { name: 'Cum delta', exact: true }).click();
    });
  });

  await ctx.step('the settings are still there after a reload', async () => {
    // The prefs are saved a moment after the last change.
    await page.waitForTimeout(1500);
    await page.reload();
    await row.waitFor();
    await openSettings();
    for (const name of ['Delta', 'Cum delta']) {
      await dialog.locator('.fp-chip[aria-pressed="true"]', { hasText: new RegExp(`^${name}$`) }).waitFor();
    }
    await dialog.getByRole('button', { name: 'Delta', exact: true }).click();
    await dialog.getByRole('button', { name: 'Cum delta', exact: true }).click();
    await closeSettings();
    // The reload left the chart zoomed out; the steps that follow go on from the zoom they had.
    await scaleBars(page, 18);
    await scaleBars(page, viewport === 'narrow' ? 7 : 6);
  });
}

export const orderFlowFootprint: Scenario = {
  name: 'order-flow-footprint',
  description:
    'Volume Footprint on a 1-minute BTC chart, fed by the fake Binance: chosen from the chart type menu while the feed is held back (Waiting on network, its popover), Retry bringing the trades, then (with trades scripted over the newest bars) price rows with numbers when zoomed in, the hover inspector, the settings dialog with its lists and help and the chart in each display mode and with stats rows, plain candles when zoomed out, Switch to Candle from the popover, and the note on the demo symbol',
  viewports: ['desktop', 'narrow'],
  video: true,
  async run(ctx) {
    const { page, viewport } = ctx;
    const narrow = viewport === 'narrow';
    const row = page.locator('.legend-row', { hasText: 'Volume Footprint' });
    const popover = page.getByRole('dialog', { name: 'Volume Footprint' });
    const chooseFootprint = async () => {
      if (narrow) await page.getByRole('button', { name: 'More', exact: true }).click();
      await page.getByRole('button', { name: 'Chart type', exact: true }).click();
      const menu = page.getByRole('menu', { name: 'Chart types' });
      await menu.getByRole('menuitemradio', { name: 'Volume Footprint', exact: true }).click();
      await menu.waitFor({ state: 'detached' });
      if (narrow && (await page.getByRole('dialog', { name: 'More' }).count()) > 0) await page.keyboard.press('Escape');
    };
    let pointed: { x: number; y: number } | undefined;
    // Only the first request is never answered: that stream stays connecting until Retry or a new one.
    let hold = true;
    await page.route('**/api/orderflow?*', (route) => {
      if (!hold) return route.fallback();
      hold = false;
    });

    await ctx.step('choose Volume Footprint while the feed does not answer', async () => {
      if (!narrow) await page.setViewportSize({ width: 1600, height: 900 });
      await open(ctx);
      await chooseFootprint();
      await row.getByRole('button', { name: /^Waiting on network [3-9]s$/ }).click();
      await popover.getByRole('button', { name: 'Retry' }).waitFor();
      await popover.getByRole('button', { name: 'Switch to Candle' }).waitFor();
      const box = (await popover.boundingBox())!;
      const size = page.viewportSize()!;
      if (box.x < 0 || box.y < 0 || box.x + box.width > size.width || box.y + box.height > size.height) throw new Error('the popover is off screen');
    });
    await ctx.screenshot('waiting');

    await ctx.step('Retry opens the stream again, and the trades arrive', async () => {
      await popover.getByRole('button', { name: 'Retry' }).click();
      await popover.waitFor({ state: 'detached' });
      if ((await row.locator('.legend-row-note').count()) > 0) throw new Error('still waiting after Retry');
    });

    await ctx.step('zoomed in, each filled bar shows rows of sells and buys with numbers', async () => {
      await scriptTrades(ctx);
      await open(ctx);
      await chooseFootprint();
      // The chart opens on a day of minutes, about a pixel a bar.
      await scaleBars(page, 18);
      await scaleBars(page, narrow ? 7 : 6);
      await ctx.screenshot('rows');
    });

    await ctx.step('pointing at a row shows its figures', async () => {
      const pane = await pricePane(page);
      const card = page.locator('.footprint-inspector');
      // Down the bars from the right until a row with trades is under the pointer.
      search: for (let dx = 60; dx < pane.width - 10; dx += 40) {
        for (let dy = 0.25; dy < 0.85; dy += 0.04) {
          pointed = { x: pane.x + pane.width - dx, y: pane.y + pane.height * dy };
          await page.mouse.move(pointed.x, pointed.y);
          // The card is drawn after the crosshair's own frame.
          await page.waitForTimeout(40);
          if ((await card.count()) > 0) break search;
        }
      }
      await card.waitFor();
      for (const label of ['Buy', 'Sell', 'Delta', 'Trades']) await card.getByText(label, { exact: true }).waitFor();
    });
    await ctx.screenshot('inspector');

    await settingsSteps(ctx, row);

    await ctx.step('zoomed out, the bars are plain candles with no rows to point at', async () => {
      await page.mouse.move(0, 0);
      await scaleBars(page, narrow ? 1 / 7 : 1 / 6);
      await scaleBars(page, 1 / 4);
      await ctx.screenshot('candles');
      await page.mouse.move(pointed!.x, pointed!.y);
      await page.waitForTimeout(300);
      if ((await page.locator('.footprint-inspector').count()) > 0) throw new Error('a row is still pointed at');
    });

    await ctx.step('Switch to Candle from the popover', async () => {
      await page.unroute('**/api/orderflow?*');
      // A stream that never answers.
      await page.route('**/api/orderflow?*', () => undefined);
      await open(ctx);
      await chooseFootprint();
      await row.getByRole('button', { name: /^Waiting on network/ }).click();
      await popover.getByRole('button', { name: 'Switch to Candle' }).click();
      await row.waitFor({ state: 'detached' });
    });

    await ctx.step('a market without order flow says so, on plain candles', async () => {
      await chooseFootprint();
      if (narrow) await page.getByRole('button', { name: 'More', exact: true }).click();
      const select = narrow ? page.getByRole('dialog', { name: 'More' }).locator('select').first() : page.getByLabel('Provider', { exact: true });
      await select.selectOption('demo');
      if (narrow) await page.keyboard.press('Escape');
      await page.locator('.chart-container[data-switching]').waitFor({ state: 'detached' });
      await row.locator('.legend-row-note', { hasText: 'No order flow for this market' }).waitFor();
    });
    await ctx.screenshot('unavailable');
  },
};
