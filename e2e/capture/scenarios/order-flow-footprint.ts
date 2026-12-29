import type { Locator, Page } from 'playwright';
import type { Scenario, ScenarioContext } from '../scenario.ts';
import { pickTimeframe } from '../topbar.ts';

const PREFS = { providerId: 'binance', symbol: 'BTCUSDT', timeframe: '1m', sidePanelCollapsed: true };
/** The bars the scripted trades fill: the newest one live, those before it from the trade history. */
const FILLED_BARS = 40;
const TRADES_ROUTE = '**/api/trades?*';
const HISTORY_ROUTE = '**/api/history?*';
/** The bar with the long wick has this many bars after it, and the wick ends this far below them. */
const BARS_AFTER_WICK = 4;
const WICK_PRICE = 550;
/** The heights, in price, of the selling at the end of the wick and of the run of buying above it. */
const SELL_PRICE = 60;
const RUN_PRICE = 260;
const RATE_LIMITED = 'Binance is rate limiting trade history; retry in 30 s';
/** The liquidations scripted on the perpetual: how many bars before the newest, where in the bar's range (0 low, 1 high), the value in USD and the side. */
const LIQUIDATIONS: ReadonlyArray<readonly [back: number, at: number, usd: number, side: 'buy' | 'sell']> = [
  [0, 0.15, 90_000, 'sell'],
  [1, 0.85, 400_000, 'buy'],
  [1, 0.4, 25_000, 'buy'],
  [2, 0.1, 1_200_000, 'sell'],
  [2, 0.35, 300_000, 'sell'],
  [3, 0.7, 8_000, 'buy'],
  [4, 0.05, 650_000, 'sell'],
  [5, 0.9, 150_000, 'buy'],
  [7, 0.2, 60_000, 'sell'],
  [8, 0.75, 500_000, 'buy'],
];

/**
 * Answers the order flow stream with trades in the chart's newest bar, and the trade history with two pages over the bars
 * before it: the fake exchange's trades stay at one price, so they cannot show a footprint that follows the candles. The
 * history ends `FILLED_BARS` bars back, as an exchange's depth does, so that older bars are inside the loaded range. With
 * `failOlder` the second page is rate limited. The book only tells the price step. On the perpetual (`binance-perps`)
 * the stream also carries `LIQUIDATIONS`.
 */
async function scriptTrades(ctx: ScenarioContext, { failOlder = false, provider = 'binance' } = {}): Promise<void> {
  const { page } = ctx;
  await page.unroute('**/api/orderflow?*');
  await page.unroute(TRADES_ROUTE);
  const res = await page.request.get(`/api/history?provider=${provider}&symbol=BTCUSDT&timeframe=1m&bars=500`);
  if (!res.ok()) throw new Error(`/api/history answered ${res.status()}`);
  const candles = (await res.json()) as { time: number; open: number; high: number; low: number; close: number }[];
  // One closed bar gets a long lower wick, below anything the bars after it reach, in the chart's history as in the trades.
  const wicked = candles[candles.length - 1 - BARS_AFTER_WICK];
  wicked.low = Math.floor(Math.min(...candles.slice(-BARS_AFTER_WICK).map((c) => c.low))) - WICK_PRICE;
  await page.unroute(HISTORY_ROUTE);
  await page.route(HISTORY_ROUTE, async (route) => {
    const answer = await route.fetch();
    const served: unknown = await answer.json();
    // An error answer is not a list of candles.
    if (!Array.isArray(served)) return route.fulfill({ response: answer });
    for (const c of served as { time: number; low: number }[]) if (c.time === wicked.time) c.low = wicked.low;
    await route.fulfill({ response: answer, json: served });
  });
  let seed = 7;
  const random = () => (seed = (seed * 48_271) % 2_147_483_647) / 2_147_483_647;
  const bars = candles.slice(-FILLED_BARS).map((c) =>
    Array.from({ length: 500 }, (_, i) => ({
      time: c.time * 1000 + i * 100,
      // More trade near the middle of a bar than at its ends.
      price: Math.round(c.low + ((c.high - c.low) * (random() + random())) / 2),
      size: Number((0.01 + random() ** 3 * 0.6).toFixed(4)),
      side: random() < (c.close >= c.open ? 0.57 : 0.43) ? 'buy' : 'sell',
    })),
  );
  // Heavy buying at every price near the bottom of that wick, over a little selling at its very end (diagonal compares
  // with the row below): a stacked buy zone that no later bar returns to.
  const start = wicked.time * 1000 + 55_000;
  for (let above = 0; above < SELL_PRICE + RUN_PRICE; above++) {
    const [size, side] = above < SELL_PRICE ? [0.05, 'sell'] : [4, 'buy'];
    bars[bars.length - 1 - BARS_AFTER_WICK].push({ time: start + above, price: wicked.low + above, size, side });
  }
  const last = Math.round(candles[candles.length - 1].close);
  const sub = `${provider}:BTCUSDT`;
  const event = (name: string, data: object) => `event: ${name}\ndata: ${JSON.stringify({ sub, ...data })}\n\n`;
  const body =
    'retry: 3600000\n\n' +
    event('status', { status: 'live' }) +
    event('book', { bids: [[last - 1, 1], [last - 2, 1]], asks: [[last + 1, 1], [last + 2, 1]], seq: 1 }) +
    event('trades', { trades: bars[bars.length - 1] }) +
    (provider === 'binance-perps'
      ? event('liquidations', {
          liquidations: LIQUIDATIONS.map(([back, at, usd, side]) => {
            const c = candles[candles.length - 1 - back];
            const price = c.low + (c.high - c.low) * at;
            return { time: c.time * 1000 + 30_000, price, size: usd / price, side };
          }),
        })
      : '');
  await page.route('**/api/orderflow?*', (route) => route.fulfill({ status: 200, contentType: 'text/event-stream', body }));

  const past = bars.slice(0, -1);
  const half = Math.floor(past.length / 2);
  const pageOf = (trades: (typeof bars)[number], next: string | null) => ({
    t: trades.map((t) => t.time),
    p: trades.map((t) => t.price),
    q: trades.map((t) => t.size),
    s: trades.map((t) => (t.side === 'buy' ? 'b' : 's')).join(''),
    next,
    depthMs: Date.now() - bars[0][0].time,
  });
  await page.route(TRADES_ROUTE, (route) => {
    const older = new URL(route.request().url()).searchParams.has('cursor');
    if (older && failOlder) return route.fulfill({ status: 502, json: { error: RATE_LIMITED } });
    return route.fulfill({ json: older ? pageOf(past.slice(0, half).flat(), null) : pageOf(past.slice(half).flat(), 'older') });
  });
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
 * the chart in each mode, the settings still there after a reload, and the Imbalance tab with its marks on the chart.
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
    for (const tab of ['Filters', 'Colors']) {
      if (!(await dialog.getByRole('tab', { name: tab }).isEnabled())) throw new Error(`the ${tab} tab is disabled`);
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

  await ctx.step('the Profile tab turns on naked extensions, the total profile and price-scale labels', async () => {
    await openSettings();
    await dialog.getByRole('tab', { name: 'Profile' }).click();
    await dialog.getByRole('switch', { name: 'Show Value' }).waitFor();
    // The tab's underline fades in.
    await page.waitForTimeout(300);
    await ctx.screenshot('profile');
    await captureHelp('Outline', 'help-profile');
    for (const name of ['Show total profile', 'Show levels on price scale', 'POC naked extension', 'VAH naked extension', 'VAL naked extension']) await toggle(name);
    await dialog.getByRole('switch', { name: 'VAL naked extension' }).scrollIntoViewIfNeeded();
    await ctx.screenshot('profile-levels');
    await dialog.getByRole('combobox', { name: 'Highlight', exact: true }).scrollIntoViewIfNeeded();
    await ctx.screenshot('profile-auctions');
    const liquidations = dialog.getByRole('switch', { name: 'Liquidation markers' });
    await liquidations.scrollIntoViewIfNeeded();
    await dialog.getByText('Not available for this market').waitFor();
    if ((await liquidations.isEnabled()) || (await liquidations.isChecked())) throw new Error('liquidation markers are offered on a spot market');
    await ctx.screenshot('liquidations-unavailable');
    await closeSettings();
    await ctx.screenshot('levels');
    const highlight = async (option: string) => {
      await openSettings();
      await dialog.getByRole('tab', { name: 'Profile' }).click();
      await pick('Highlight', option);
      await closeSettings();
    };
    await highlight('Both');
    await ctx.screenshot('auctions');
    await highlight('Off');
    await openSettings();
    await dialog.getByRole('tab', { name: 'Profile' }).click();
    for (const name of ['Show Value', 'Outline']) await toggle(name);
    await toggle('Background');
    await dialog.getByRole('spinbutton', { name: 'Thickness' }).fill('2');
    await closeSettings();
    await ctx.screenshot('background');
    await openSettings();
    await dialog.getByRole('tab', { name: 'Profile' }).click();
    for (const name of ['Show Value', 'Outline']) await toggle(name);
    await toggle('Background');
    await dialog.getByRole('spinbutton', { name: 'Thickness' }).fill('1');
    await closeSettings();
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
    await dialog.getByRole('tab', { name: 'Profile' }).click();
    const kept = ['Show total profile', 'Show levels on price scale', 'POC naked extension', 'VAH naked extension', 'VAL naked extension'];
    for (const name of kept) {
      await dialog.getByRole('switch', { name, checked: true }).waitFor();
      await toggle(name);
    }
    await closeSettings();
    // The reload left the chart zoomed out; the steps that follow go on from the zoom they had.
    await scaleBars(page, 18);
    await scaleBars(page, viewport === 'narrow' ? 7 : 6);
  });

  await ctx.step('the Imbalance tab marks imbalances, stacks them into zones and extends them', async () => {
    const openImbalance = async () => {
      await openSettings();
      await dialog.getByRole('tab', { name: 'Imbalance' }).click();
      await dialog.getByRole('switch', { name: 'Imbalance', exact: true }).waitFor();
    };
    await openImbalance();
    if (await dialog.getByRole('button', { name: 'Open scanner' }).isEnabled()) throw new Error('Cluster search is enabled');
    const ratio = dialog.getByRole('spinbutton', { name: 'Ratio' });
    await ratio.fill('1');
    await dialog.getByRole('alert').getByText('Enter a number above 1, up to 100.').waitFor();
    await ratio.fill('3');
    await dialog.getByRole('alert').waitFor({ state: 'detached' });
    await ratio.blur();
    // The tab's underline fades in.
    await page.waitForTimeout(300);
    await ctx.screenshot('imbalance-tab');
    await dialog.getByRole('spinbutton', { name: 'Stacked imbalances' }).fill('3');
    await closeSettings();
    await ctx.screenshot('imbalance');
    await openImbalance();
    await toggle('Color text');
    await closeSettings();
    await ctx.screenshot('imbalance-text');
    await openImbalance();
    await toggle('Color text');
    await toggle('Imbalance naked extension');
    await closeSettings();
    await ctx.screenshot('imbalance-naked');
    await openImbalance();
    await toggle('Imbalance naked extension');
    await dialog.getByRole('spinbutton', { name: 'Stacked imbalances' }).fill('0');
    await closeSettings();
  });

  const openTab = async (tab: string) => {
    await openSettings();
    await dialog.getByRole('tab', { name: tab }).click();
    // The tab's underline fades in.
    await page.waitForTimeout(300);
  };

  await ctx.step('the Filters tab hides small cells and small numbers', async () => {
    await openTab('Filters');
    const cells = dialog.getByRole('spinbutton', { name: 'Hide cells below' });
    const values = dialog.getByRole('spinbutton', { name: 'Hide values below' });
    await cells.fill('-1');
    await dialog.getByRole('alert').waitFor();
    // In the coin unit, against the scripted trades' sizes.
    await cells.fill('1');
    await dialog.getByRole('alert').waitFor({ state: 'detached' });
    await values.fill('3');
    await values.blur();
    await ctx.screenshot('filters-tab');
    await closeSettings();
    await ctx.screenshot('filters');
    await openTab('Filters');
    await cells.fill('0');
    await values.fill('0');
    await closeSettings();
  });

  await ctx.step('the Colors tab changes the buy, sell and POC colours, and Reset colors puts them back', async () => {
    const color = (name: string) => dialog.getByLabel(name, { exact: true });
    await openTab('Colors');
    const themeBuy = await color('Buy color').inputValue();
    await color('Buy color').fill('#2f81f7');
    // An imbalance colour that is not set shows the one it follows.
    if ((await color('Imbalance buy color').inputValue()) !== '#2f81f7') throw new Error('Imbalance buy does not follow Buy');
    await ctx.screenshot('colors-tab');
    await color('Sell color').fill('#d29922');
    await color('POC color').fill('#e040fb');
    await closeSettings();
    await ctx.screenshot('colors');
    await openTab('Colors');
    await dialog.getByRole('button', { name: 'Reset colors' }).click();
    if ((await color('Buy color').inputValue()) !== themeBuy) throw new Error('Reset colors did not bring the theme back');
    await closeSettings();
    await ctx.screenshot('colors-reset');
  });
}

export const orderFlowFootprint: Scenario = {
  name: 'order-flow-footprint',
  description:
    'Volume Footprint on a 1-minute BTC chart, fed by the fake Binance: chosen from the chart type menu while the feed is held back (Waiting on network, its popover), Retry bringing the trades, then (with a live bar and a trade history before it scripted) the back-filled price rows with numbers when zoomed in, the History popover, the hover inspector, the settings dialog with its lists and help and the chart in each display mode and with stats rows, the Profile tab with its levels, unfinished auctions and highlighted rows on the chart and its liquidation switch unavailable on spot, the Imbalance tab with imbalances and stacked zones on the chart, plain candles when zoomed out with the bars older than the history shaded, History incomplete with Retry, Switch to Candle from the popover, liquidation markers turned on and drawn on the perpetual, and the note on the demo symbol',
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
    const chooseProvider = async (id: string) => {
      if (narrow) await page.getByRole('button', { name: 'More', exact: true }).click();
      const select = narrow ? page.getByRole('dialog', { name: 'More' }).locator('select').first() : page.getByLabel('Provider', { exact: true });
      await select.selectOption(id);
      if (narrow) await page.keyboard.press('Escape');
      await page.locator('.chart-container[data-switching]').waitFor({ state: 'detached' });
    };
    let pointed: { x: number; y: number } | undefined;
    const chip = row.locator('.footprint-chip');
    const zoomIn = async () => {
      // The chart opens on a day of minutes, about a pixel a bar.
      await scaleBars(page, 18);
      await scaleBars(page, narrow ? 7 : 6);
    };
    /** Opens the chip's popover, whole on screen. */
    const openPopover = async (name: RegExp) => {
      await row.getByRole('button', { name }).click();
      await popover.waitFor();
      const box = (await popover.boundingBox())!;
      const size = page.viewportSize()!;
      if (box.x < 0 || box.y < 0 || box.x + box.width > size.width || box.y + box.height > size.height) throw new Error('the popover is off screen');
    };
    // The history is never answered while waiting, so that it stays loading.
    await page.route(TRADES_ROUTE, () => undefined);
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
      await openPopover(/^Waiting on network [3-9]s$/);
      await popover.getByRole('button', { name: 'Retry' }).waitFor();
      await popover.getByRole('button', { name: 'Switch to Candle' }).waitFor();
      await popover.getByText("Filling earlier bars from the exchange's recent trades.").waitFor();
    });
    await ctx.screenshot('waiting');

    await ctx.step('Retry opens the stream again, and the trades arrive', async () => {
      await popover.getByRole('button', { name: 'Retry' }).click();
      await popover.getByText('Waiting for trades').waitFor({ state: 'detached' });
      await chip.filter({ hasText: 'Loading history' }).waitFor();
      await page.keyboard.press('Escape');
      await popover.waitFor({ state: 'detached' });
    });

    await ctx.step('the bars from before the chart was opened are filled from the history, with numbers zoomed in', async () => {
      await scriptTrades(ctx);
      await open(ctx);
      await chooseFootprint();
      await chip.filter({ hasText: /^Since / }).waitFor();
      await zoomIn();
      await ctx.screenshot('rows');
    });

    await ctx.step('the legend says how far back the footprint goes', async () => {
      await openPopover(/^Since /);
      await popover.getByText(/Binance serves its last (\d+ hours|hour) of trades; older bars are shaded\./).waitFor();
      await ctx.screenshot('history');
      await page.keyboard.press('Escape');
      await popover.waitFor({ state: 'detached' });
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

    await ctx.step('zoomed out, the bars are plain candles with no rows to point at, the older ones shaded', async () => {
      await page.mouse.move(0, 0);
      await scaleBars(page, narrow ? 1 / 7 : 1 / 6);
      await scaleBars(page, 1 / 4);
      await ctx.screenshot('candles');
      await page.mouse.move(pointed!.x, pointed!.y);
      await page.waitForTimeout(300);
      if ((await page.locator('.footprint-inspector').count()) > 0) throw new Error('a row is still pointed at');
      await page.mouse.move(0, 0);
    });

    await ctx.step('a history page that fails leaves the live bars and offers Retry', async () => {
      await scriptTrades(ctx, { failOlder: true });
      await open(ctx);
      await chooseFootprint();
      await chip.filter({ hasText: 'History incomplete' }).waitFor();
      await scaleBars(page, narrow ? 7 : 6);
      await openPopover(/^History incomplete$/);
      await popover.getByText(`${RATE_LIMITED}.`).waitFor();
      await popover.getByRole('button', { name: 'Retry' }).waitFor();
      await ctx.screenshot('history-incomplete');
      await scriptTrades(ctx);
      await popover.getByRole('button', { name: 'Retry' }).click();
      await chip.filter({ hasText: /^Since / }).waitFor();
      await page.keyboard.press('Escape');
    });

    await ctx.step('Switch to Candle from the popover', async () => {
      await page.unroute('**/api/orderflow?*');
      await page.unroute(TRADES_ROUTE);
      // A stream that never answers.
      await page.route('**/api/orderflow?*', () => undefined);
      await open(ctx);
      await chooseFootprint();
      await row.getByRole('button', { name: /^Waiting on network/ }).click();
      await popover.getByRole('button', { name: 'Switch to Candle' }).click();
      await row.waitFor({ state: 'detached' });
    });

    await ctx.step('on the perpetual, the Profile tab turns on liquidation markers and the chart marks them', async () => {
      await scriptTrades(ctx, { provider: 'binance-perps' });
      await open(ctx);
      await chooseProvider('binance-perps');
      // The new provider opens on its own default timeframe.
      await pickTimeframe(page, PREFS.timeframe);
      await page.locator('.chart-container[data-switching]').waitFor({ state: 'detached' });
      await chooseFootprint();
      // The prefs are saved a moment after the last change; reloaded, the chart opens at the view `zoomIn` expects.
      await page.waitForTimeout(1500);
      await page.reload();
      await chip.filter({ hasText: /^Since / }).waitFor();
      await zoomIn();
      await row.hover();
      await row.getByRole('button', { name: 'Volume Footprint - Settings' }).click();
      const dialog = page.locator('.fp-settings');
      await dialog.getByRole('tab', { name: 'Profile' }).click();
      const liquidations = dialog.getByRole('switch', { name: 'Liquidation markers' });
      await liquidations.click();
      await dialog.getByRole('switch', { name: 'Liquidation markers', checked: true }).waitFor();
      await liquidations.scrollIntoViewIfNeeded();
      // The tab's underline fades in.
      await page.waitForTimeout(300);
      await ctx.screenshot('profile-liquidations');
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'detached' });
      await page.mouse.move(0, 0);
      await page.waitForTimeout(300);
      await ctx.screenshot('liquidations');
    });

    await ctx.step('a market without order flow says so, on plain candles', async () => {
      await open(ctx);
      await chooseFootprint();
      await chip.filter({ hasText: /^Since / }).waitFor();
      await chooseProvider('demo');
      await row.locator('.legend-row-note', { hasText: 'No order flow for this market' }).waitFor();
    });
    await ctx.screenshot('unavailable');
  },
};
