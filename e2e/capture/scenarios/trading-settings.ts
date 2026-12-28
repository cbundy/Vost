import { DEFAULT_TRADE_SETTINGS, type TradeSettings, type TradingSnapshot } from '../../../shared/trading.ts';
import type { Scenario } from '../scenario.ts';

export const tradingSettings: Scenario = {
  name: 'trading-settings',
  description:
    'The Trade button, the order ticket and the Trade settings dialog against the real server and the fake feed: every section, the search, Show on chart, a refused value, values kept over a reload, market and limit orders with their confirmations, a far-through limit (new and edited), a rejected order, the sound on a fill, the Demo notice and the unreachable server',
  viewports: ['desktop', 'narrow'],
  async run(ctx) {
    const { page } = ctx;
    const checks: string[] = [];
    const modal = page.locator('.modal');
    const confirm = page.getByTestId('trade-confirm');
    const confirmModal = page.locator('.modal', { has: confirm });
    const submit = page.getByTestId('ticket-submit');
    const scrollTo = (top: 'top' | 'bottom') => modal.locator('.modal-body').evaluate((el, to) => (el.scrollTop = to === 'top' ? 0 : el.scrollHeight), top);
    const heading = (name: string) => modal.getByRole('heading', { name, exact: true });
    const row = (label: string) => modal.getByTestId('trade-setting').filter({ has: page.locator('.trade-row-text > span:first-child', { hasText: label }) });
    const toggle = (name: string) => modal.getByRole('switch', { name, exact: true });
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
    const saved = async (what: string, ok: (s: TradeSettings) => boolean): Promise<void> => {
      const end = Date.now() + 10_000;
      for (;;) {
        const { settings } = await state();
        if (ok(settings)) return check(`saved: ${what}`, true);
        if (Date.now() > end) return check(`saved: ${what}`, false, JSON.stringify(settings));
        await page.waitForTimeout(100);
      }
    };
    /** Oscillators started by the page: how often a sound was played. */
    const notes = () => page.evaluate(() => (window as unknown as { notes: number }).notes);

    const openMenu = () => page.getByRole('button', { name: 'Trade menu' }).click();
    const openSettings = async () => {
      await openMenu();
      await page.getByRole('button', { name: 'Trade settings', exact: true }).click();
      await heading('Ask before sending').waitFor();
    };
    const openTicket = async () => {
      await page.getByRole('button', { name: 'Trade', exact: true }).click();
      await page.waitForFunction(() => /\d/.test(document.querySelector('[data-testid="ticket-last"]')?.textContent ?? ''));
    };
    const lastPrice = async () => Number((await page.getByTestId('ticket-last').innerText()).replace(/,/g, ''));
    const radio = (name: string) => modal.getByRole('radio', { name, exact: true });

    await page.addInitScript(() => {
      const w = window as unknown as { notes: number };
      w.notes = 0;
      const start = OscillatorNode.prototype.start;
      OscillatorNode.prototype.start = function (when?: number) {
        w.notes += 1;
        start.call(this, when);
      };
    });

    await ctx.step('Demo provider: the ticket says a server provider is needed', async () => {
      await page.goto('/');
      await ctx.waitForChart();
      // The server keeps the account and its settings between viewports: start from fresh ones.
      await api('POST', '/reset', {});
      await api('PUT', '/settings', DEFAULT_TRADE_SETTINGS);
      await page.getByRole('button', { name: 'Trade', exact: true }).click();
      await modal.getByText('Paper trading needs a server provider.').waitFor();
      check('Demo: submit is off', await submit.isDisabled());
    });
    await ctx.screenshot('ticket-demo');

    await ctx.step('Binance: the Trade menu', async () => {
      await ctx.settings.put('prefs.v1', { providerId: 'binance', symbol: 'BTCUSDT', timeframe: '1m' });
      await page.goto('/');
      await page.locator('.chart-legend .legend-title', { hasText: 'BINANCE:BTCUSDT' }).waitFor();
      await openMenu();
      const fits = await page.evaluate(() => {
        const r = document.querySelector('.trade-split')!.getBoundingClientRect();
        return r.left >= 0 && r.right <= innerWidth && document.documentElement.scrollWidth <= innerWidth;
      });
      check('the Trade button fits the screen', fits);
    });
    await ctx.screenshot('menu');
    await ctx.step('Open trading panel: Balances, expanded', async () => {
      await page.getByRole('button', { name: 'Open trading panel' }).click();
      await page.locator('#dock-panel').getByTestId('balance-row').waitFor();
      check('Balances is selected', (await page.locator('#dock-tab-balances').getAttribute('aria-selected')) === 'true');
    });

    await ctx.step('Trade settings: the top', openSettings);
    await ctx.screenshot('top');
    await ctx.step('the sound row', async () => {
      await heading('Sound').evaluate((e) => e.scrollIntoView({ block: 'start' }));
      const options = await modal.getByLabel('Fill sound').locator('option').allInnerTexts();
      check('six sounds', options.join(', ') === 'Pluck, Ping, Siren, Ringtone, Techno, Pop', options.join(', '));
    });
    await ctx.screenshot('sound');
    await ctx.step('preview plays with the toggle off', async () => {
      const before = await notes();
      await modal.getByRole('button', { name: 'Play the sound' }).click();
      await page.waitForFunction((n) => (window as unknown as { notes: number }).notes > n, before);
      check('preview played', true);
    });
    await ctx.step('the bottom', () => scrollTo('bottom'));
    await ctx.screenshot('bottom');

    await ctx.step('change one of each control', async () => {
      await scrollTo('top');
      await toggle('Cancels').click();
      await saved('Cancels on', (s) => s.askCancels);
      await modal.getByLabel('Max order value', { exact: true }).fill('5000');
      await page.keyboard.press('Enter');
      await saved('max order value 5000', (s) => s.maxOrderValue === 5000);
      await modal.getByLabel('Max order value', { exact: true }).fill('');
      await page.keyboard.press('Enter');
      await saved('no max order value', (s) => s.maxOrderValue === null);
      await modal.getByLabel('Size preset 1').fill('10');
      await modal.getByLabel('Size preset 2').click();
      await modal.getByLabel('Size preset 2').fill('20');
      await page.keyboard.press('Enter');
      await saved('two size presets', (s) => s.sizePresets.join() === '10,20,100,250');
      await modal.getByLabel('Futures size presets').fill('1, 3, 9');
      await page.keyboard.press('Enter');
      await saved('futures presets', (s) => s.futuresSizePresets.join() === '1,3,9');
      await modal.getByLabel('Fill sound').selectOption('ping');
      await saved('fill sound', (s) => s.fillSound === 'ping');
      await modal.getByLabel('Volume').fill('0.8');
      await modal.getByLabel('Volume').press('ArrowRight');
      await saved('volume', (s) => s.soundVolume === 0.85);
      await modal.getByLabel('Pause one-click after').selectOption('60');
      await saved('pause 60', (s) => s.pauseOneClickMinutes === 60);
      await toggle('Sound on fill').click();
      await saved('sound on fill', (s) => s.soundOnFill);
    });
    await ctx.step('a refused value shows the reason and keeps the saved one', async () => {
      await modal.getByLabel('Market slippage cap').fill('500');
      await page.keyboard.press('Enter');
      await row('Market slippage cap').getByRole('alert').waitFor();
      check('the saved value is shown again', (await modal.getByLabel('Market slippage cap').inputValue()) === '5');
      await row('Market slippage cap').evaluate((e) => e.scrollIntoView({ block: 'center' }));
    });
    await ctx.screenshot('refused-value');

    await ctx.step('search filters the rows', async () => {
      await modal.getByRole('button', { name: 'Search settings' }).click();
      await scrollTo('top');
      await modal.getByLabel('Search', { exact: true }).fill('ladder');
      check('two rows match', (await modal.getByTestId('trade-setting').count()) === 2);
    });
    await ctx.screenshot('search');
    await ctx.step('a search that matches nothing', async () => {
      await modal.getByLabel('Search', { exact: true }).fill('zebra');
      await modal.getByText('No settings match').waitFor();
    });
    await ctx.screenshot('search-none');

    await ctx.step('Show on chart, and back', async () => {
      await modal.getByLabel('Search', { exact: true }).fill('');
      await modal.getByRole('button', { name: 'Show on chart...' }).click();
      await toggle('Fills').click();
      await saved('fills hidden', (s) => !s.showFills);
    });
    await ctx.screenshot('show-on-chart');
    await ctx.step('the back arrow returns; Escape closes', async () => {
      await modal.getByRole('button', { name: 'Back' }).click();
      await heading('Ask before sending').waitFor();
      await page.keyboard.press('Escape');
      await modal.waitFor({ state: 'detached' });
    });
    await ctx.step('the saved values show after a reload', async () => {
      await page.reload();
      await page.locator('.chart-legend .legend-title', { hasText: 'BINANCE:BTCUSDT' }).waitFor();
      await openSettings();
      check('Cancels is still on', (await toggle('Cancels').getAttribute('aria-checked')) === 'true');
      check('preset 1 is still 10', (await modal.getByLabel('Size preset 1').inputValue()) === '10');
      await page.keyboard.press('Escape');
    });

    let last = 0;
    await ctx.step('the ticket: a market buy of a USD preset', async () => {
      await openTicket();
      await modal.getByRole('button', { name: '$100', exact: true }).click();
      last = await lastPrice();
    });
    await ctx.screenshot('ticket-market');
    await ctx.step('a new order asks first', async () => {
      await submit.click();
      await confirm.waitFor();
    });
    await ctx.screenshot('new-confirm');
    await ctx.step('confirmed: it fills, and one sound plays', async () => {
      const before = await notes();
      await confirm.click();
      await modal.waitFor({ state: 'detached' });
      await page.waitForFunction((n) => (window as unknown as { notes: number }).notes > n, before);
      // Ping is one note; a second would mean the fill was heard twice.
      await page.waitForTimeout(1500);
      check('one sound for one fill', (await notes()) === before + 1, `${(await notes()) - before} notes`);
      check('one fill', (await state()).fills.length === 1);
    });
    await ctx.step('a reload does not play the fills already there', async () => {
      await page.reload();
      await page.locator('#dock-tab-balances .badge').waitFor();
      // Input lets the page play audio at all, so silence means nothing was due.
      await page.keyboard.press('Shift');
      await page.waitForTimeout(1500);
      check('silent on load', (await notes()) === 0);
    });

    await ctx.step('a limit with exits', async () => {
      await openTicket();
      last = await lastPrice();
      await radio('Limit').click();
      await modal.getByLabel('Limit price').fill(String(Math.round(last * 0.95)));
      await radio('Quantity').click();
      await modal.getByLabel('Quantity', { exact: true }).last().fill('0.01');
      await modal.getByLabel('Take-profit').fill(String(Math.round(last * 1.05)));
      await modal.getByLabel('Stop-loss').fill(String(Math.round(last * 0.9)));
      // The chosen segment's border fades in.
      await page.waitForTimeout(300);
    });
    await ctx.screenshot('ticket-limit');
    await ctx.step('send it', async () => {
      await submit.click();
      await confirm.click();
      await modal.waitFor({ state: 'detached' });
      check('the limit rests with its exits', (await state()).orders.some((o) => o.status === 'open' && o.type === 'limit' && o.takeProfit !== undefined && o.stopLoss !== undefined));
    });

    await ctx.step('a far-through limit asks even with New orders off', async () => {
      await api('PUT', '/settings', { askNewOrders: false, askChanges: false });
      await openTicket();
      last = await lastPrice();
      await radio('Limit').click();
      await modal.getByLabel('Limit price').fill(String(Math.round(last * 1.06)));
      await radio('Quantity').click();
      await modal.getByLabel('Quantity', { exact: true }).last().fill('0.01');
      await submit.click();
      await confirm.waitFor();
      check('it names the reason', (await confirmModal.innerText()).includes('more than 3% through the market'));
      check('the declining button has the focus', await confirmModal.getByRole('button', { name: "Don't send" }).evaluate((e) => e === document.activeElement));
    });
    await ctx.screenshot('far-confirm');
    await ctx.step('confirmed: the server takes it', async () => {
      const before = (await state()).fills.length;
      await confirm.click();
      await modal.waitFor({ state: 'detached' });
      check('it filled', (await state()).fills.length === before + 1);
    });

    await ctx.step('a rejected order shows its reason in the ticket', async () => {
      await openTicket();
      await radio('Quantity').click();
      await modal.getByLabel('Quantity', { exact: true }).last().fill('1000');
      await submit.click();
      await modal.getByRole('alert').waitFor();
      checks.push(`rejected: ${await modal.getByRole('alert').innerText()}`);
      await submit.scrollIntoViewIfNeeded();
    });
    await ctx.screenshot('rejected');

    await ctx.step('a far-through price edit in the dock asks and succeeds with Changes off', async () => {
      await page.keyboard.press('Escape');
      await page.locator('#dock-tab-open-orders').click();
      const order = page.locator('#dock-panel').getByTestId('order-row').filter({ hasText: 'Limit' }).filter({ hasText: 'Buy' }).first();
      // Far through the market, and still under the take-profit of the order.
      const far = Math.round(last * 1.04);
      await order.getByRole('button', { name: /^Edit price/ }).click();
      await order.getByRole('spinbutton', { name: 'price' }).fill(String(far));
      await page.keyboard.press('Enter');
      await confirm.waitFor();
      await ctx.screenshot('far-edit-confirm');
      const before = (await state()).fills.length;
      await confirm.click();
      await page.waitForTimeout(500);
      check('the edited limit filled', (await state()).fills.length === before + 1);
      check('no refusal on a row', (await page.locator('.trade-error-row').count()) === 0);
    });

    await ctx.step('the stream cannot connect: the rows are off', async () => {
      await page.route('**/api/trading/events', (route) => route.abort());
      await page.reload();
      await page.locator('.chart-legend .legend-title', { hasText: 'BINANCE:BTCUSDT' }).waitFor();
      await openSettings();
      await modal.getByText('Trading is unavailable: could not reach the Vost server').waitFor();
      check('the toggles are off', await toggle('New orders').isDisabled());
      await page.unroute('**/api/trading/events');
    });
    await ctx.screenshot('unavailable');
    await ctx.writeText('checks', checks.join('\n') + '\n');
  },
};
