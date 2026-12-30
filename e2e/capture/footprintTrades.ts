/**
 * The Volume Footprint captures' chart: a 1-minute BTC chart on the fake Binance with scripted trades behind it, and the
 * gestures that zoom it.
 */
import type { Page } from 'playwright';
import type { ScenarioContext } from './scenario.ts';

export const PREFS = { providerId: 'binance', symbol: 'BTCUSDT', timeframe: '1m', sidePanelCollapsed: true };
/** The bars the scripted trades fill: the newest one live, those before it from the trade history. */
const FILLED_BARS = 40;
export const TRADES_ROUTE = '**/api/trades?*';
const HISTORY_ROUTE = '**/api/history?*';
/** The bar with the long wick has this many bars after it, and the wick ends this far below them. */
const BARS_AFTER_WICK = 4;
const WICK_PRICE = 550;
/** The heights, in price, of the selling at the end of the wick and of the run of buying above it. */
const SELL_PRICE = 60;
const RUN_PRICE = 260;
export const RATE_LIMITED = 'Binance is rate limiting trade history; retry in 30 s';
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
export async function scriptTrades(ctx: ScenarioContext, { failOlder = false, provider = 'binance', timeframe = '1m' } = {}): Promise<void> {
  const { page } = ctx;
  await page.unroute('**/api/orderflow?*');
  await page.unroute(TRADES_ROUTE);
  const res = await page.request.get(`/api/history?provider=${provider}&symbol=BTCUSDT&timeframe=${timeframe}&bars=500`);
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
export const pricePane = async (page: Page) => (await page.locator('.chart-container table tr:first-child td:nth-child(2)').first().boundingBox())!;

/**
 * Drags the time scale to widen (`factor` above 1) or narrow the bars: a drag scales the bar spacing by how far from the
 * right edge it ends against where it began.
 */
export async function scaleBars(page: Page, factor: number): Promise<void> {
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

export async function openFootprintChart(ctx: ScenarioContext, timeframe = PREFS.timeframe): Promise<void> {
  const { page } = ctx;
  // Leave the page before seeding: what it still has to save would overwrite the seed.
  await page.goto('about:blank');
  await ctx.settings.put('prefs.v1', { ...PREFS, timeframe });
  await page.goto('/');
  await page.locator('.chart-container canvas').first().waitFor({ state: 'visible' });
  await page.locator('.chart-container[data-switching]').waitFor({ state: 'detached' });
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
}
