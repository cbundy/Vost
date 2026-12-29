import { CAPTURE_MCP_TOKEN, type Scenario } from '../scenario.ts';

interface Snapshot {
  account: { cash: number; startingBalance: number };
  orders: Array<{ id: string; type: string; side: string; status: string; price?: number; symbol: string }>;
  positions: Array<{ symbol: string; quantity: number }>;
}

export const tradingDock: Scenario = {
  name: 'trading-dock',
  description:
    "The Paper account tabs of the bottom dock against the real server and the fake feed: the Demo notice, every tab with real paper orders (one filled by the feed's price, one rejected, one placed by an AI app through MCP and tagged Agent), the Show tabs and Paper menus, an in-place edit with its confirmation and a refused one, cancel, cancel all, reverse, close, flatten all, reset and the unreachable server",
  viewports: ['desktop', 'narrow'],
  async run(ctx) {
    const { page } = ctx;
    const checks: string[] = [];
    const panel = page.locator('#dock-panel');
    const tab = (name: string) => page.locator(`#dock-tab-${name}`);
    const modal = page.locator('.modal');
    const confirm = page.getByTestId('trade-confirm');
    const rows = (id: string) => panel.getByTestId(id);

    const api = <T>(method: string, path: string, body?: unknown): Promise<T> =>
      page.evaluate(
        async ([m, p, b]) => {
          const res = await fetch(`/api/trading${p}`, { method: m as string, headers: { 'content-type': 'application/json' }, body: b as string | undefined });
          if (!res.ok) throw new Error(`${m} ${p} answered ${res.status}: ${await res.text()}`);
          return res.json();
        },
        [method, path, body === undefined ? undefined : JSON.stringify(body)] as const,
      ) as Promise<T>;
    const state = () => api<Snapshot>('GET', '');
    const until = async (what: string, ok: (s: Snapshot) => boolean): Promise<Snapshot> => {
      const end = Date.now() + 40_000;
      for (;;) {
        const s = await state();
        if (ok(s)) return s;
        if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
        await page.waitForTimeout(250);
      }
    };
    const expectRows = async (id: string, count: number) => {
      await page.waitForFunction(([i, n]) => document.querySelectorAll(`#dock-panel [data-testid="${i}"]`).length === n, [id, count] as const);
    };
    const place = async (body: Record<string, unknown>): Promise<{ status: string; rejectReason?: string; fillPrice?: number }> =>
      api('POST', '/orders', { provider: 'binance', symbol: 'BTCUSDT', ...body });

    await ctx.step('Demo provider: the trading tabs say a server provider is needed', async () => {
      await page.goto('/');
      await ctx.waitForChart();
      // The server keeps the account between viewports: start from a fresh one.
      await api('POST', '/reset', {});
      await tab('balances').click();
      await panel.getByText('Paper trading needs a server provider.').waitFor();
      await rows('balance-row').waitFor();
    });
    await ctx.screenshot('demo');

    let open = 0;
    await ctx.step('open Binance BTCUSDT and place paper orders; the feed fills the resting one', async () => {
      await ctx.settings.put('prefs.v1', { providerId: 'binance', symbol: 'BTCUSDT', timeframe: '1m', dockHeight: 330 });
      await page.goto('/');
      await page.locator('.chart-legend .legend-title', { hasText: 'BINANCE:BTCUSDT' }).waitFor();
      const text = await page.locator('.chart-legend .legend-ohlc').innerText();
      open = Number(/O\s*([\d,]+\.?\d*)/.exec(text)?.[1]?.replace(/,/g, ''));
      if (!Number.isFinite(open)) throw new Error(`no open price in the legend: ${text}`);
      const bought = await place({ side: 'buy', type: 'market', quantity: 0.2 });
      if (bought.status !== 'filled') throw new Error(`market buy: ${bought.status} ${bought.rejectReason ?? ''}`);
      // The fake close swings 0.4% around the bar's open, so a buy 0.2% under it fills from the feed.
      const resting = await place({ side: 'buy', type: 'limit', quantity: 0.1, price: Math.round(open * 0.998), confirmed: true });
      checks.push(`bought at ${bought.fillPrice}; resting buy at ${Math.round(open * 0.998)} was ${resting.status} when placed`);
      await until('the resting buy to fill', (s) => s.positions.some((p) => p.symbol === 'BTCUSDT' && Math.abs(p.quantity - 0.3) < 1e-9));
      await place({ side: 'sell', type: 'market', quantity: 0.05 });
      await api('POST', '/orders', { provider: 'binance', symbol: 'ETHUSDT', side: 'sell', type: 'market', quantity: 1.5 });
      const refused = await place({ side: 'buy', type: 'market', quantity: 40 });
      checks.push(`oversized buy: ${refused.status} (${refused.rejectReason})`);
      await place({ side: 'buy', type: 'limit', quantity: 0.1, price: Math.round(open * 0.9) });
      await place({ side: 'sell', type: 'limit', quantity: 0.1, price: Math.round(open * 1.1), reduceOnly: true });
      await place({ side: 'sell', type: 'stop', quantity: 0.25, stopPrice: Math.round(open * 0.9), reduceOnly: true });
      await place({ side: 'buy', type: 'stop-limit', quantity: 0.05, stopPrice: Math.round(open * 1.1), price: Math.round(open * 1.11) });
    });

    const tabs: Array<[string, string | null, number]> = [
      ['balances', 'balance-row', 1],
      ['positions', 'position-row', 2],
      ['open-orders', 'order-row', 4],
      ['algos', null, 0],
      ['trade-history', 'fill-row', 4],
      ['order-history', 'past-order-row', 5],
      ['portfolio', null, 0],
    ];
    for (const [name, row, count] of tabs) {
      await ctx.step(`the ${name} tab`, async () => {
        await tab(name).click();
        if (row) await expectRows(row, count);
        else if (name === 'algos') await panel.getByText('Paper has no algo orders yet.').waitFor();
        else await panel.getByTestId('equity-line').locator('canvas').first().waitFor();
        await page.waitForTimeout(400);
      });
      await ctx.screenshot(name);
    }

    await ctx.step('the strip order and the badges', async () => {
      const labels = await page.locator('.dock-tab').allInnerTexts();
      checks.push(`strip: ${labels.map((l) => l.replace(/\s+/g, ' ').trim()).join(' | ')}`);
      if ((await tab('funding-history').count()) !== 0) throw new Error('Funding history is shown by default');
      if ((await tab('positions').locator('.badge').innerText()) !== '2') throw new Error('positions badge');
      if ((await tab('open-orders').locator('.badge').innerText()) !== '4') throw new Error('open orders badge');
    });

    await ctx.step('an order an AI app places through MCP is tagged Agent', async () => {
      const res = await page.request.post('/api/mcp', {
        headers: { authorization: `Bearer ${CAPTURE_MCP_TOKEN}` },
        data: {
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/call',
          params: { name: 'place_paper_order', arguments: { provider: 'binance', symbol: 'BTCUSDT', side: 'buy', type: 'limit', quantity: 0.01, price: Math.round(open * 0.85) } },
        },
      });
      const reply = (await res.json()) as { result?: { isError: boolean; content: Array<{ text: string }> } };
      if (!reply.result || reply.result.isError) throw new Error(`place_paper_order failed: ${JSON.stringify(reply)}`);
      const placed = (JSON.parse(reply.result.content[0]!.text) as { order: { status: string; placedBy?: string } }).order;
      if (placed.status !== 'open' || placed.placedBy !== 'agent') throw new Error(`agent order: ${JSON.stringify(placed)}`);
      await tab('open-orders').click();
      await expectRows('order-row', 5);
      await rows('order-row').filter({ hasText: 'Agent' }).waitFor();
      checks.push(`agent order through MCP: ${placed.status}, tagged on ${await rows('order-row').filter({ hasText: 'Agent' }).count()} of 5 open orders`);
      await page.waitForTimeout(400);
    });
    await ctx.screenshot('agent-order');

    await ctx.step('Show tabs: turn Funding history on', async () => {
      await page.getByRole('button', { name: 'Show tabs' }).click();
      await page.getByRole('checkbox', { name: 'Funding history' }).check();
      await tab('funding-history').waitFor();
    });
    await ctx.screenshot('show-tabs');
    await ctx.step('the Funding history tab', async () => {
      await page.keyboard.press('Escape');
      await tab('funding-history').click();
      await panel.getByText('Paper has no funding payments.').waitFor();
    });
    await ctx.screenshot('funding-history');

    await ctx.step('the Paper menu', async () => {
      await page.getByRole('button', { name: 'Paper account' }).click();
      await page.getByRole('button', { name: 'Reset paper account...' }).waitFor();
    });
    await ctx.screenshot('paper-menu');
    await ctx.step('the reset question, declined', async () => {
      await page.getByRole('button', { name: 'Reset paper account...' }).click();
      await confirm.waitFor();
    });
    await ctx.screenshot('reset-confirm');

    const row = () => rows('order-row').filter({ hasText: 'Limit' }).filter({ hasText: 'Buy' }).filter({ hasNotText: 'Stop' }).first();
    const next = () => Math.round(open * 0.92);
    await ctx.step('edit a price in place', async () => {
      await modal.getByRole('button', { name: 'Keep as is' }).click();
      await tab('open-orders').click();
      await row().getByRole('button', { name: /^Edit price/ }).click();
      await row().getByRole('spinbutton', { name: 'price' }).fill(String(next()));
    });
    await ctx.screenshot('edit');
    await ctx.step('the change asks first', async () => {
      await page.keyboard.press('Enter');
      await confirm.waitFor();
    });
    await ctx.screenshot('edit-confirm');
    await ctx.step('confirm it: the server has the new price', async () => {
      await confirm.click();
      await until('the new price', (s) => s.orders.some((o) => o.status === 'open' && o.price === next()));
    });
    await ctx.step('a refused change shows its reason on the row', async () => {
      await row().getByRole('button', { name: /^Edit price/ }).click();
      await row().getByRole('spinbutton', { name: 'price' }).fill('-1');
      await page.keyboard.press('Enter');
      await confirm.click();
      await panel.locator('.trade-error-row').waitFor();
      checks.push(`refused edit: ${await panel.locator('.trade-error-row').innerText()}`);
    });
    await ctx.screenshot('edit-refused');

    await ctx.step('cancel one order (cancels do not ask by default), then all', async () => {
      await rows('order-row').first().getByRole('button', { name: 'Cancel' }).click();
      await expectRows('order-row', 4);
      await panel.getByRole('button', { name: 'Cancel all' }).click();
      await page.getByText('4 orders cancelled').waitFor();
      await panel.getByText('No open orders.').waitFor();
    });
    await ctx.screenshot('cancel-all');

    await ctx.step('reverse the ETH short', async () => {
      await tab('positions').click();
      await rows('position-row').filter({ hasText: 'ETHUSDT' }).getByRole('button', { name: 'Reverse' }).click();
      await confirm.click();
      await until('the reversed position', (s) => s.positions.some((p) => p.symbol === 'ETHUSDT' && p.quantity > 0));
      await rows('position-row').filter({ hasText: 'ETHUSDT' }).getByText('Long').waitFor();
    });
    await ctx.screenshot('reversed');
    await ctx.step('close the ETH position', async () => {
      await rows('position-row').filter({ hasText: 'ETHUSDT' }).getByRole('button', { name: 'Close' }).click();
      await confirm.click();
      await expectRows('position-row', 1);
    });
    await ctx.step('flatten all', async () => {
      await panel.getByRole('button', { name: 'Flatten all' }).click();
      await confirm.click();
      await panel.getByText('No open positions.').waitFor();
    });
    await ctx.step('hide the selected tab: Balances is selected', async () => {
      await tab('portfolio').click();
      await page.getByRole('button', { name: 'Show tabs' }).click();
      await page.getByRole('checkbox', { name: 'Portfolio' }).uncheck();
      await page.keyboard.press('Escape');
      await rows('balance-row').waitFor();
      if ((await tab('balances').getAttribute('aria-selected')) !== 'true') throw new Error('Balances is not selected');
    });
    await ctx.step('reset the account', async () => {
      await page.getByRole('button', { name: 'Paper account' }).click();
      await page.getByRole('button', { name: 'Reset paper account...' }).click();
      await confirm.click();
      const s = await until('the fresh account', (x) => x.orders.length === 0 && x.account.cash === 100000);
      checks.push(`after reset: cash ${s.account.cash}, orders ${s.orders.length}, positions ${s.positions.length}`);
      await rows('balance-row').getByText('100,000.00').first().waitFor();
    });
    await ctx.screenshot('after-reset');

    await ctx.step('the stream cannot connect: trading is unavailable', async () => {
      await page.route('**/api/trading/events', (route) => route.abort());
      await page.reload();
      await tab('balances').click();
      await panel.getByText('Trading is unavailable: could not reach the Vost server').waitFor();
      await page.unroute('**/api/trading/events');
    });
    await ctx.screenshot('unavailable');
    await ctx.step('it keeps retrying and recovers', async () => {
      await rows('balance-row').waitFor({ timeout: 40_000 });
    });
    await ctx.writeText('checks', checks.join('\n') + '\n');
  },
};
