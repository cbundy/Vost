import { DEFAULT_TRADE_SETTINGS, type PaperOrder, type TradeSettings, type TradingSnapshot } from '../../../shared/trading.ts';
import type { Scenario } from '../scenario.ts';
import { showSideSection } from '../side-panel.ts';

const MARKET = { provider: 'binance', symbol: 'BTCUSDT' };
/** Some trades and book changes from the fake exchange, past its forced resync. */
const SESSION_MS = 6000;
const ROW = 14;

interface Marker {
  key: string;
  row: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export const tradingDom: Scenario = {
  name: 'trading-dom',
  description:
    'Trading from the DOM ladder against the real paper server and the fake Binance: Trade off, the order size menu, the tinted halves, an order clicked with its confirm, its marker, a cancel from the "x", one click without asking, a dragged marker and the position, with a mouse on desktop and a finger on narrow',
  viewports: ['desktop', 'narrow'],
  touch: ['narrow'],
  video: true,
  async run(ctx) {
    const { page, viewport } = ctx;
    const touch = viewport === 'narrow';
    const checks: string[] = [];
    const check = (label: string, ok: boolean, extra = ''): void => {
      checks.push(`${ok ? 'ok  ' : 'FAIL'} ${label}${extra ? ` (${extra})` : ''}`);
      if (!ok) throw new Error(`check failed: ${label} ${extra}`);
    };
    const api = <T>(method: string, path: string, body?: unknown): Promise<T> =>
      page.evaluate(
        async ([m, p, b]) => {
          const res = await fetch(`/api/trading${p}`, { method: m as string, headers: { 'content-type': 'application/json' }, body: b as string | undefined });
          if (!res.ok) throw new Error(`${m} ${p} answered ${res.status}: ${await res.text()}`);
          return res.json();
        },
        [method, path, body === undefined ? undefined : JSON.stringify(body)] as const,
      ) as Promise<T>;
    const state = () => api<TradingSnapshot>('GET', '');
    const openOrders = async () => (await state()).orders.filter((o) => o.status === 'open');
    const settings = (patch: Partial<TradeSettings>) => api('PUT', '/settings', patch);
    const until = async (label: string, ok: () => Promise<boolean>): Promise<void> => {
      const end = Date.now() + 10_000;
      while (!(await ok())) {
        if (Date.now() > end) return check(label, false);
        await page.waitForTimeout(100);
      }
      check(label, true);
    };
    const settle = () => page.waitForTimeout(500);

    const panel = page.locator('.dom-panel');
    const canvas = panel.locator('canvas');
    const trade = panel.getByRole('button', { name: 'Trade', exact: true });
    const confirm = page.getByTestId('trade-confirm');
    const closeToasts = async () => {
      for (const close of await page.locator('.toast-close').all()) await close.click();
    };

    /** The page point `across` (0 to 1) of the ladder, `below` rows under its middle row. */
    const at = async (across: number, below: number) => {
      const b = (await canvas.boundingBox())!;
      return { x: b.x + b.width * across, y: b.y + Math.round(b.height / 2) + below * ROW };
    };
    const press = async (p: { x: number; y: number }) => {
      if (touch) await page.touchscreen.tap(p.x, p.y);
      else await page.mouse.click(p.x, p.y);
    };
    const markers = async (): Promise<Marker[]> => JSON.parse((await canvas.getAttribute('data-markers')) ?? '[]') as Marker[];
    const markerOf = async (id: string): Promise<Marker> => {
      let found: Marker | undefined;
      await until('the order has a marker', async () => !!(found = (await markers()).find((m) => m.key.startsWith(id))));
      return found!;
    };
    const onPage = async (x: number, y: number) => {
      const b = (await canvas.boundingBox())!;
      return { x: b.x + x, y: b.y + y };
    };
    const drag = async (from: { x: number; y: number }, to: { x: number; y: number }) => {
      if (!touch) {
        await page.mouse.move(from.x, from.y);
        await page.mouse.down();
        await page.mouse.move(to.x, to.y, { steps: 6 });
        await page.mouse.up();
        return;
      }
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [from] });
      for (let i = 1; i <= 6; i++) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from.x + ((to.x - from.x) * i) / 6, y: from.y + ((to.y - from.y) * i) / 6 }] });
      }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await cdp.detach();
    };
    /** The panel's header and the tools row stay one row and nothing of the panel is wider than it. */
    const fits = async (where: string) => {
      const l = await page.locator('#sidebar').evaluate((side) => ({
        head: side.querySelector('.drawer-head')!.getBoundingClientRect().height,
        tools: side.querySelector('.dom-tools')!.getBoundingClientRect().height,
        wide: [...side.querySelectorAll('.drawer-head-main, .dom-panel, .dom-tools, .dom-chips, .dom-heads')].filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.className),
      }));
      // A touch screen's close button makes the sheet's header taller.
      check(`${where}: the header is one row and fits`, l.head <= (touch ? 56 : 46) && l.tools <= 40 && l.wide.length === 0, JSON.stringify(l));
    };
    const load = async (grouping = 1) => {
      // Leave the page before seeding: what it still has to save would overwrite the seed.
      await page.goto('about:blank');
      await ctx.settings.put('prefs.v1', { providerId: 'binance', symbol: 'BTCUSDT', timeframe: '1h', ...(touch ? {} : { sidePanel: 'orderbook', sidebarWidth: 576 }), domGrouping: { 'binance:BTCUSDT': grouping } });
      await page.goto('/');
      await page.locator('.chart-legend .legend-title', { hasText: 'BTC' }).waitFor();
      await page.locator('.chart-container[data-switching]').waitFor({ state: 'detached' });
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      if (touch) await showSideSection(page, 'Orderbook', true);
      await canvas.waitFor();
      await page.waitForTimeout(SESSION_MS);
      await panel.getByRole('button', { name: 'Recentre' }).click();
      await settle();
    };

    await ctx.step('Trade is off: the ladder is as before, and a press sends nothing', async () => {
      if (!touch) await page.setViewportSize({ width: 1600, height: 900 });
      await page.goto('/');
      await api('POST', '/reset', {});
      await settings({ ...DEFAULT_TRADE_SETTINGS, askCancels: false });
      await load();
      await fits('Trade off');
      check('Trade is off', (await trade.getAttribute('aria-pressed')) === 'false');
      await press(await at(0.25, 8));
      await settle();
      check('no question and no order with Trade off', (await confirm.count()) === 0 && (await openOrders()).length === 0);
    });
    await ctx.screenshot('off');

    await ctx.step('the order size menu', async () => {
      await panel.getByRole('button', { name: /^Order size/ }).click();
      await panel.getByRole('menu', { name: 'Order size' }).waitFor();
    });
    await ctx.screenshot('sizes');
    await ctx.step('a size is picked, and Escape closes the menu', async () => {
      await panel.getByRole('menuitemradio', { name: '$250' }).click();
      await panel.getByRole('button', { name: 'Order size $250' }).click();
      await page.keyboard.press('Escape');
      await panel.getByRole('menu', { name: 'Order size' }).waitFor({ state: 'detached' });
      check('the panel stays open', await canvas.isVisible());
    });

    await ctx.step('the gear opens Trade settings', async () => {
      await panel.getByRole('button', { name: 'Trade settings' }).click();
      await page.getByRole('heading', { name: 'Ask before sending' }).waitFor();
    });
    await ctx.screenshot('trade-settings');
    await ctx.step('Escape closes them', async () => {
      await page.keyboard.press('Escape');
      await page.getByRole('heading', { name: 'Ask before sending' }).waitFor({ state: 'detached' });
    });

    await ctx.step('Trade on: the row under the pointer says what each half sends', async () => {
      if (touch && !(await canvas.isVisible())) await showSideSection(page, 'Orderbook', true);
      await trade.click();
      check('Trade is pressed', (await trade.getAttribute('aria-pressed')) === 'true');
      check('the ladder says how to click it', (await canvas.getAttribute('aria-label'))!.includes('left half'));
      await fits('Trade on');
      if (!touch) {
        const p = await at(0.2, 9);
        await page.mouse.move(p.x, p.y);
        await page.locator('.dom-inspector').waitFor();
        await settle();
      }
    });
    if (!touch) await ctx.screenshot('armed');

    // The fake's order book sits still while the price the server reads swings by 0.4%: a step of 50 puts the rows
    // pressed from here on far enough from it that the orders rest instead of filling.
    await ctx.step('Trade stays on over a reload, at a wider price step', async () => {
      await load(50);
      check('Trade is still on', (await trade.getAttribute('aria-pressed')) === 'true');
      await panel.getByRole('button', { name: /^Order size/ }).click();
      await panel.getByRole('menuitemradio', { name: '$250' }).click();
    });
    let first: PaperOrder;
    await ctx.step('a click on the left half asks to buy', async () => {
      await press(await at(0.2, 13));
      await confirm.waitFor();
      const text = await page.locator('.modal', { has: confirm }).innerText();
      check('it is a limit buy', text.includes('Limit buy of'), text.replace(/\n/g, ' '));
    });
    await ctx.screenshot('confirm');
    await ctx.step('accepted: the order rests and has a marker', async () => {
      await confirm.click();
      await until('one open order', async () => (await openOrders()).length === 1);
      first = (await openOrders())[0];
      check('a buy limit of the chosen preset', first.side === 'buy' && first.type === 'limit' && Math.abs(first.quantity * first.price! - 250) < 1, JSON.stringify(first));
      await markerOf(first.id);
      await page.locator('.toast.success').first().waitFor();
      await closeToasts();
      await page.mouse.move(0, 0);
      await settle();
    });
    await ctx.screenshot('order');

    await ctx.step('the "x" on the marker cancels it, and sends nothing else', async () => {
      const m = await markerOf(first.id);
      await press(await onPage(m.x + m.width - 7, m.y + m.height / 2));
      await until('the order is cancelled', async () => (await openOrders()).length === 0);
      await until('its marker is gone', async () => (await markers()).length === 0);
      check('no question, as Cancels is off', (await confirm.count()) === 0);
      await page.mouse.move(0, 0);
      await settle();
    });
    await ctx.screenshot('cancelled');

    let resting: PaperOrder;
    await ctx.step('with New orders off one click places at once, a sell on the right half', async () => {
      await settings({ askNewOrders: false });
      await settle();
      await press(await at(0.7, -11));
      await until('one open order', async () => (await openOrders()).length === 1);
      check('no question', (await confirm.count()) === 0);
      resting = (await openOrders())[0];
      check('a sell limit above', resting.side === 'sell' && resting.type === 'limit', JSON.stringify(resting));
      await markerOf(resting.id);
      await page.locator('.toast.success').first().waitFor();
    });
    await ctx.screenshot('one-click');

    await ctx.step('dragging the marker to another row asks, then moves the order', async () => {
      await closeToasts();
      const m = await markerOf(resting.id);
      const from = await onPage(m.x + 12, m.y + m.height / 2);
      await drag(from, { x: from.x, y: from.y - 2 * ROW });
      await confirm.waitFor();
      check('it asks to move the order', (await page.locator('.modal', { has: confirm }).innerText()).includes('Move order?'));
      await ctx.screenshot('move-confirm');
      await confirm.click();
      await until('the server has the new price', async () => (await openOrders())[0].price !== resting.price);
      const moved = (await openOrders())[0];
      check('it moved up two rows', moved.price! > resting.price!, `${resting.price} to ${moved.price}`);
      await until('the marker is on its new row', async () => (await markerOf(resting.id)).row !== m.row);
    });
    await ctx.step('a position has its marker', async () => {
      const bought = await api<PaperOrder>('POST', '/orders', { ...MARKET, side: 'buy', type: 'market', quantity: 0.01 });
      check('bought', bought.status === 'filled', bought.rejectReason ?? '');
      await until('a position marker is on the ladder', async () => (await markers()).some((m) => m.key === 'position'));
      await page.mouse.move(0, 0);
      await page.waitForTimeout(4500);
      await closeToasts();
      await settle();
    });
    await ctx.screenshot('moved');

    await ctx.step('Trade off again: a press sends nothing', async () => {
      await trade.click();
      check('Trade is off', (await trade.getAttribute('aria-pressed')) === 'false');
      const before = (await state()).orders.length;
      await press(await at(0.25, 14));
      await settle();
      check('no order and no question', (await state()).orders.length === before && (await confirm.count()) === 0);
    });
    await ctx.writeText('checks', checks.join('\n') + '\n');
  },
};
