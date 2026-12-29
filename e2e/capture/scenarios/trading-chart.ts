import { DEFAULT_TRADE_SETTINGS, type PaperOrder, type TradeSettings, type TradingSnapshot } from '../../../shared/trading.ts';
import type { Scenario } from '../scenario.ts';

export const tradingChart: Scenario = {
  name: 'trading-chart',
  description:
    'Paper trading on the chart against the real server and the fake feed: order and position lines with fill marks, each Show on chart toggle, the right-click Trade items, dragging an order line with its confirm, Escape, the cancel "x", the quick trade pill and drag turned off',
  viewports: ['desktop', 'narrow'],
  video: true,
  async run(ctx) {
    const { page } = ctx;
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
    const open = async () => (await state()).orders.filter((o) => o.status === 'open');
    const byId = async (id: string) => (await state()).orders.find((o) => o.id === id)!;
    const settings = (patch: Partial<TradeSettings>) => api('PUT', '/settings', patch);
    /** Waits for the server to reach a state, then records it as a check. */
    const until = async (label: string, ok: () => Promise<boolean>): Promise<void> => {
      const end = Date.now() + 10_000;
      while (!(await ok())) {
        if (Date.now() > end) return check(label, false);
        await page.waitForTimeout(100);
      }
      check(label, true);
    };
    /** Time for a repaint after a change the page was told of. */
    const settle = () => page.waitForTimeout(500);

    const confirm = page.getByTestId('trade-confirm');
    const confirmModal = page.locator('.modal', { has: confirm });
    const menu = page.locator('.chart-context-menu');
    const box = async () => (await page.locator('.chart-container').boundingBox())!;
    /** A point of the plot right of the line labels (also those moved aside) and left of the price scale. */
    const plotX = async () => {
      const b = await box();
      return b.x + b.width * (ctx.viewport === 'narrow' ? 0.72 : 0.55);
    };

    const rightClick = async (y: number) => {
      await page.mouse.click(await plotX(), y, { button: 'right' });
      await menu.waitFor();
    };
    const priceAtY = async (y: number): Promise<number> => {
      await rightClick(y);
      const text = await menu.getByRole('menuitem', { name: /^Add alert at / }).innerText();
      await page.keyboard.press('Escape');
      await menu.waitFor({ state: 'detached' });
      return Number(text.replace('Add alert at ', ''));
    };
    /** The chart's linear price scale, read off the right-click menu, as both directions. */
    const scale = async () => {
      const b = await box();
      const [y1, y2] = [b.y + b.height * 0.2, b.y + b.height * 0.7];
      const [p1, p2] = [await priceAtY(y1), await priceAtY(y2)];
      return {
        price: (y: number) => Number((p1 + ((y - y1) * (p2 - p1)) / (y2 - y1)).toFixed(2)),
        y: (price: number) => y1 + ((price - p1) * (y2 - y1)) / (p2 - p1),
      };
    };
    const lineY = async (price: number) => (await scale()).y(price);
    const cursor = () => page.locator('.chart-container').evaluate((e) => (e as HTMLElement).style.cursor);
    /** Presses on a line and drags it `dy` pixels, without releasing. */
    const grab = async (price: number, dy: number) => {
      const y = await lineY(price);
      const x = await plotX();
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x, y + dy / 2, { steps: 4 });
      await page.mouse.move(x, y + dy, { steps: 4 });
      await settle();
    };

    const load = async () => {
      await page.goto('/');
      await page.locator('.chart-legend .legend-title', { hasText: 'BINANCE:BTCUSDT' }).waitFor();
      await page.locator('.chart-container canvas').first().waitFor();
      await page.locator('.chart-container[data-switching]').waitFor({ state: 'detached' });
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      await settle();
    };

    const ids = { limit: '', stop: '', stopLimit: '' };
    await ctx.step('a long position with fills, a limit, a stop and a stop-limit', async () => {
      await ctx.settings.put('prefs.v1', { providerId: 'binance', symbol: 'BTCUSDT', timeframe: '1m' });
      await load();
      await api('POST', '/reset', {});
      await settings({ ...DEFAULT_TRADE_SETTINGS, askNewOrders: false });
      const market = { provider: 'binance', symbol: 'BTCUSDT' };
      const bought = await api<PaperOrder>('POST', '/orders', { ...market, side: 'buy', type: 'market', quantity: 0.02 });
      await api('POST', '/orders', { ...market, side: 'sell', type: 'market', quantity: 0.005 });
      check('the position was bought', bought.status === 'filled', bought.rejectReason ?? '');
      await settle();
      const s = await scale();
      const last = bought.fillPrice!;
      // Offsets in pixels from the market, so that every line is on the screen whatever the range.
      const away = (px: number) => s.price(s.y(last) + px);
      const place = async (body: object) => {
        const o = await api<PaperOrder>('POST', '/orders', { ...market, quantity: 0.01, ...body });
        check(`resting ${o.type} ${o.side}`, o.status === 'open', o.rejectReason ?? o.status);
        return o.id;
      };
      ids.limit = await place({ side: 'buy', type: 'limit', price: away(70) });
      ids.stop = await place({ side: 'sell', type: 'stop', stopPrice: away(120) });
      ids.stopLimit = await place({ side: 'buy', type: 'stop-limit', stopPrice: away(-70), price: away(-110) });
      await load();
    });
    await ctx.screenshot('lines');

    const toggles: Array<[keyof TradeSettings, string]> = [
      ['showOrders', 'no-orders'],
      ['showPositions', 'no-positions'],
      ['showFills', 'no-fills'],
      ['showPnl', 'no-pnl'],
    ];
    for (const [key, name] of toggles) {
      await ctx.step(`Show on chart: ${key} off takes effect at once`, async () => {
        await settings({ [key]: false });
        await settle();
        await ctx.screenshot(name);
        await settings({ [key]: true });
      });
    }

    await ctx.step('the right-click menu below the market', async () => {
      const b = await box();
      await rightClick(b.y + b.height * 0.82);
      const items = await menu.getByRole('menuitem', { name: / at / }).allInnerTexts();
      check('buy limit and sell stop below', items.some((t) => t.startsWith('Buy limit at')) && items.some((t) => t.startsWith('Sell stop at')) && !items.some((t) => /^(Sell limit|Buy stop)/.test(t)), items.join(', '));
    });
    await ctx.screenshot('menu-below');
    await ctx.step('the right-click menu above the market', async () => {
      await page.keyboard.press('Escape');
      const b = await box();
      await rightClick(b.y + b.height * 0.15);
      const items = await menu.getByRole('menuitem', { name: / at / }).allInnerTexts();
      check('sell limit and buy stop above', items.some((t) => t.startsWith('Sell limit at')) && items.some((t) => t.startsWith('Buy stop at')) && !items.some((t) => /^(Buy limit|Sell stop)/.test(t)), items.join(', '));
    });
    await ctx.screenshot('menu-above');
    await ctx.step('an order from the menu asks first, then rests', async () => {
      await settings({ askNewOrders: true });
      await settle();
      await menu.getByRole('menuitem', { name: /^Sell limit at/ }).click();
      await confirm.waitFor();
      const before = (await open()).length;
      await ctx.screenshot('menu-confirm');
      await confirmModal.getByRole('button', { name: "Don't send" }).click();
      await settle();
      check('declined: nothing was sent', (await open()).length === before);
      const b = await box();
      await rightClick(b.y + b.height * 0.15);
      await menu.getByRole('menuitem', { name: /^Sell limit at/ }).click();
      await confirm.click();
      await until('accepted: one more open order', async () => (await open()).length === before + 1);
      await page.locator('.toast.success').first().waitFor();
      // It is not part of what follows.
      await api('DELETE', `/orders/${(await open()).find((o) => o.side === 'sell' && o.type === 'limit')!.id}`);
      for (const close of await page.locator('.toast-close').all()) await close.click();
    });

    const original = async () => (await byId(ids.limit)).price!;
    await ctx.step('an order line shows the drag cursor', async () => {
      await page.mouse.move(await plotX(), await lineY(await original()));
      check('ns-resize over a draggable line', (await cursor()) === 'ns-resize', await cursor());
      await page.mouse.move(await plotX(), (await lineY(await original())) + 20);
      check('the base cursor beside it', (await cursor()) !== 'ns-resize', await cursor());
    });

    await ctx.step('mid-drag: the line follows the pointer', async () => {
      await grab(await original(), 40);
    });
    await ctx.screenshot('dragging');
    await ctx.step('Escape puts it back and sends nothing', async () => {
      const before = await byId(ids.limit);
      await page.keyboard.press('Escape');
      await page.mouse.up();
      await settle();
      check('no question after Escape', (await confirm.count()) === 0);
      const after = await byId(ids.limit);
      check('no order change after Escape', after.price === before.price && after.updatedAt === before.updatedAt);
    });
    await ctx.screenshot('escaped');

    await ctx.step('released: the move asks, and declining puts the line back', async () => {
      const before = await original();
      await grab(before, 40);
      await page.mouse.up();
      await confirm.waitFor();
      check('it asks to move the order', (await confirmModal.innerText()).includes('Move order?'));
      await ctx.screenshot('move-confirm');
      await confirmModal.getByRole('button', { name: 'Keep as is' }).click();
      await settle();
      check('declined: the price is unchanged', (await original()) === before);
    });
    await ctx.step('accepted: the line is at its new price', async () => {
      const before = await original();
      const expected = (await scale()).price((await lineY(before)) + 40);
      await grab(before, 40);
      await page.mouse.up();
      await confirm.click();
      await until('the server has the new price', async () => (await original()) !== before);
      const after = await original();
      check('it is the price under the pointer', Math.abs(after - expected) / expected < 0.0005, `${after} for ${expected}`);
      await settle();
    });
    await ctx.screenshot('moved');

    await ctx.step('with a drawing tool picked, a drag on a line draws nothing', async () => {
      await page.keyboard.press('Alt+h');
      const before = await original();
      await grab(before, -20);
      await page.mouse.up();
      await confirm.click();
      await until('the order moved', async () => (await original()) !== before);
      await page.keyboard.press('Escape');
      const b = await box();
      await rightClick(b.y + b.height * 0.5);
      check('no drawing was made', await menu.getByRole('menuitem', { name: 'Remove drawings' }).isDisabled());
      await page.keyboard.press('Escape');
    });

    await ctx.step('the "x" on a line cancels its order', async () => {
      const y = await lineY((await byId(ids.stop)).stopPrice!);
      const b = await box();
      let found = false;
      // The "x" is the right end of the label: the pointer says where it is.
      for (let x = b.x + 9; x < b.x + 320 && !found; x += 4) {
        await page.mouse.move(x, y);
        found = (await cursor()) === 'pointer';
      }
      check('the "x" shows a pointer', found);
      await page.mouse.down();
      await page.mouse.up();
      await until('the stop order is cancelled', async () => (await byId(ids.stop)).status === 'cancelled');
      await settle();
    });
    await ctx.screenshot('cancelled');

    await ctx.step('the quick trade pill', async () => {
      await settings({ quickTradePill: true });
      await page.getByRole('group', { name: 'Quick trade' }).waitFor();
      await settle();
      const fits = await page.evaluate(() => {
        const rect = (s: string) => document.querySelector(s)!.getBoundingClientRect();
        const pill = rect('.quick-trade');
        const tops = [...document.querySelector('.quick-trade')!.children].map((c) => c.getBoundingClientRect().top);
        return {
          oneRow: Math.max(...tops) - Math.min(...tops) < 2,
          underLegend: pill.top >= rect('.chart-legend .legend-head').bottom,
          // The price scale is the right-hand column of the chart's table.
          clearOfScale: pill.right <= rect('.chart-container tr td:last-child').left,
        };
      });
      check('one row, under the legend, clear of the price scale', fits.oneRow && fits.underLegend && fits.clearOfScale, JSON.stringify(fits));
    });
    await ctx.screenshot('pill');
    await ctx.step('a market buy from the pill asks, then fills', async () => {
      await page.getByLabel('Order size in USD').selectOption('2');
      const before = (await state()).fills.length;
      await page.getByTestId('quick-buy').click();
      await confirm.waitFor();
      await ctx.screenshot('pill-confirm');
      await confirm.click();
      await until('one more fill', async () => (await state()).fills.length === before + 1);
      const fill = (await state()).fills.at(-1)!;
      check('it is a buy of the picked preset', fill.side === 'buy' && Math.abs(fill.value - DEFAULT_TRADE_SETTINGS.sizePresets[2]) < 1, `${fill.value}`);
      await page.locator('.toast.success').first().waitFor();
    });
    await ctx.screenshot('pill-filled');

    await ctx.step('drag off: the chart pans and the line stays', async () => {
      for (const close of await page.locator('.toast-close').all()) await close.click();
      await settings({ dragOrderLine: false, quickTradePill: false });
      await page.getByRole('group', { name: 'Quick trade' }).waitFor({ state: 'detached' });
      await settle();
      const before = await byId(ids.limit);
      const y = await lineY(before.price!);
      const x = await plotX();
      await page.mouse.move(x, y);
      check('the base cursor over the line', (await cursor()) !== 'ns-resize', await cursor());
      const axis = () => page.locator('.chart-container tr:last-child td:nth-child(2)').screenshot();
      const times = await axis();
      await page.mouse.down();
      await page.mouse.move(x + 150, y + 30, { steps: 8 });
      await page.mouse.up();
      await settle();
      check('the chart panned', !times.equals(await axis()));
      check('no question', (await confirm.count()) === 0);
      const after = await byId(ids.limit);
      check('no order change with drag off', after.price === before.price && after.updatedAt === before.updatedAt);
    });
    await ctx.screenshot('drag-off');

    await ctx.step('the Demo provider draws nothing and offers no Trade items', async () => {
      await settings({ ...DEFAULT_TRADE_SETTINGS, quickTradePill: true });
      await ctx.settings.put('prefs.v1', { providerId: 'demo', symbol: 'DEMO', timeframe: '1d' });
      await page.goto('/');
      await ctx.waitForChart();
      const b = await box();
      await rightClick(b.y + b.height * 0.5);
      check('no Trade items', (await menu.getByRole('menuitem', { name: /^(Buy|Sell) / }).count()) === 0);
      check('no pill', (await page.getByRole('group', { name: 'Quick trade' }).count()) === 0);
      await page.keyboard.press('Escape');
    });
    await ctx.writeText('checks', checks.join('\n') + '\n');
  },
};
