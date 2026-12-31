import type { Scenario } from '../scenario.ts';
import { clickChevron } from '../rail.ts';

export const marketsSearch: Scenario = {
  name: 'markets-search',
  description: 'The cross-market search from a Binance chart: XETR:SAP opens on Yahoo with one history load and no search request, a name is grouped by market, an unknown prefix says so, and typing on the chart opens the search',
  viewports: ['desktop', 'narrow'],
  async run(ctx) {
    const { page } = ctx;
    const input = page.locator('.topbar .symbol-search input');
    const rows = page.locator('.symbol-suggestion');
    const title = (text: string) => page.locator('.chart-legend .legend-title', { hasText: text });
    const asked = (path: string, from: number) => ctx.requests.slice(from).map((u) => new URL(u)).filter((u) => u.pathname === path);

    await ctx.step('open a Binance chart', async () => {
      await ctx.settings.put('prefs.v1', { providerId: 'binance', symbol: 'BTCUSDT', timeframe: '1h' });
      await page.goto('/');
      await title('Binance · BINANCE:BTCUSDT · 1h').waitFor();
      await page.locator('.chart-legend .legend-ohlc').waitFor();
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
    });

    const panel = page.locator('.topbar .symbol-panel');
    /** A click on an empty part of the plot: the keys are the page's, not a field's. */
    const clickChart = async () => {
      const plot = (await page.locator('.chart-main').first().boundingBox())!;
      await page.mouse.click(plot.x + plot.width / 2, plot.y + plot.height / 2);
    };
    const tab = (name: string) => panel.getByRole('tab', { name, exact: true });
    const venues = page.locator('.symbol-venue');
    const onScreen = async () => {
      const box = (await panel.boundingBox())!;
      const { width, height } = page.viewportSize()!;
      if (box.x < 0 || box.y < 0 || box.x + box.width > width || box.y + box.height > height) throw new Error(`the panel runs off the screen: ${JSON.stringify(box)} of ${width}x${height}`);
    };
    /** The quotes of the rows in view have come. */
    const quoted = async (list: string) => {
      await page.locator(`${list} .sparkline`).first().waitFor();
      await page.waitForTimeout(800);
    };

    await ctx.step('typing on the chart opens the search with what was typed', async () => {
      await clickChart();
      await page.keyboard.type('ETH');
      await panel.locator('.symbol-body').waitFor();
      const typed = await input.inputValue();
      if (typed !== 'ETH') throw new Error(`the box holds ${JSON.stringify(typed)}, not ETH`);
      const caret = await input.evaluate((el: HTMLInputElement) => [document.activeElement === el, el.selectionStart, el.selectionEnd]);
      if (JSON.stringify(caret) !== '[true,3,3]') throw new Error(`focus and caret: ${JSON.stringify(caret)}`);
      await rows.filter({ hasText: 'ETH' }).first().waitFor();
      await quoted('.symbol-suggestions');
      await onScreen();
    });
    await ctx.screenshot('typed');

    await ctx.step('Enter opens the pick, and "." still opens the layout list', async () => {
      await input.press('Enter');
      await panel.locator('.symbol-body').waitFor({ state: 'detached' });
      await page.locator('.chart-legend .legend-title', { hasText: 'ETH' }).waitFor();
      await clickChart();
      await page.keyboard.press('.');
      const layouts = page.locator('.modal', { has: page.getByRole('heading', { name: 'Open layout' }) });
      await layouts.waitFor();
      if ((await panel.locator('.symbol-body').count()) !== 0) throw new Error('"." opened the symbol search');
      // A letter on a button of the dialog, then on a menu's item: neither starts a search.
      const untouched = async (where: string) => {
        const at = await page.evaluate(() => `${document.activeElement?.tagName} ${document.activeElement?.closest('[role=menu], .modal-overlay') !== null}`);
        if (at !== 'BUTTON true') throw new Error(`${where}: the focus is not on its button: ${at}`);
        await page.keyboard.press('x');
        await page.waitForTimeout(100);
        if ((await panel.locator('.symbol-body').count()) !== 0) throw new Error(`a letter ${where} opened the symbol search`);
      };
      await layouts.getByRole('button', { name: '✕' }).focus();
      await untouched('in a dialog');
      await page.keyboard.press('Escape');
      await layouts.waitFor({ state: 'detached' });
      // The rail is hidden on a narrow screen.
      if (ctx.viewport === 'desktop') {
        await clickChevron(page.locator('.drawing-rail .rail-chevron').first());
        await page.locator('.drawing-flyout [role^=menuitem]').first().focus();
        await untouched('in a menu');
        await page.keyboard.press('Escape');
        await page.locator('.drawing-flyout').waitFor({ state: 'detached' });
      }
      // Back to where the next steps start.
      await input.fill('BINANCE:BTCUSDT');
      await input.press('Enter');
      await title('Binance · BINANCE:BTCUSDT · 1h').waitFor();
      await page.locator('.chart-legend .legend-ohlc').waitFor();
    });

    await ctx.step('opening the search shows the panel, with a tab per market it has', async () => {
      await input.click();
      await rows.filter({ hasText: 'BINANCE:BTCUSDT' }).first().waitFor();
      await rows.filter({ hasText: 'US:AAPL' }).or(rows.filter({ hasText: 'NASDAQ:AAPL' })).first().waitFor();
      await quoted('.symbol-suggestions');
      const tabs = await panel.getByRole('tab').allInnerTexts();
      const never = tabs.filter((t) => ['Memecoins', 'Predict', 'Economy', 'Options'].includes(t));
      if (never.length > 0 || !tabs.includes('All') || !tabs.includes('Crypto')) throw new Error(`tabs: ${tabs.join(', ')}`);
      if ((await input.getAttribute('placeholder')) !== 'Search markets. Try gold or BTC') throw new Error('no hint in the box');
      for (const url of asked('/api/quotes', 0)) {
        const items = url.searchParams.get('items')!.split(',');
        if (items.length > 40) throw new Error(`${items.length} quotes asked at once`);
      }
      await onScreen();
    });
    await ctx.screenshot('all');

    await ctx.step('a query lists its matches', async () => {
      await input.fill('BTCUSDT');
      await rows.filter({ hasText: 'BINANCE:BTCUSDT' }).first().waitFor();
      await quoted('.symbol-suggestions');
    });
    await ctx.screenshot('query');

    await ctx.step('the Commodities tab', async () => {
      await input.fill('');
      await tab('Commodities').click();
      await rows.filter({ hasText: 'COMEX:GC' }).waitFor();
      await quoted('.symbol-suggestions');
    });
    await ctx.screenshot('commodities');

    await ctx.step('a chosen coin lists its venues, and Enter opens one', async () => {
      await tab('Crypto').click();
      await panel.getByRole('button', { name: 'Show venues of BINANCE:BTCUSDT', exact: true }).click();
      await venues.filter({ hasText: 'PERP' }).first().waitFor();
      await venues.filter({ hasText: 'SPOT' }).first().waitFor();
      await quoted('.symbol-venue-list');
      await onScreen();
      await ctx.screenshot('venues');
      await input.press('ArrowDown');
      const chosen = page.locator('.symbol-venue.active');
      const name = `${await chosen.locator('.lbl').innerText()}:${await chosen.locator('.sym').innerText()}`;
      await input.press('Enter');
      await panel.locator('.symbol-body').waitFor({ state: 'detached' });
      const value = await input.inputValue();
      if (value !== name) throw new Error(`chose ${name}, opened ${value}`);
      // Back to where the next steps start.
      await input.fill('BINANCE:BTCUSDT');
      await input.press('Enter');
      await title('Binance · BINANCE:BTCUSDT · 1h').waitFor();
      await page.locator('.chart-legend .legend-ohlc').waitFor();
    });

    const before = ctx.requests.length;
    await ctx.step('a prefixed symbol is the first row', async () => {
      await input.fill('XETR:SAP');
      await rows.filter({ hasText: 'XETR:SAP' }).waitFor();
      if ((await rows.count()) !== 1) throw new Error(`expected one row, got ${await rows.count()}`);
      await page.waitForTimeout(600); // longer than the search delay
    });
    await ctx.screenshot('prefixed');

    await ctx.step('Enter opens it on Yahoo with one history load and no search', async () => {
      await input.press('Enter');
      await title('Yahoo Finance · XETR:SAP · 1h').waitFor();
      await page.locator('.chart-legend .legend-badge').waitFor();
      await page.waitForTimeout(600);
      const loads = asked('/api/history', before).filter((u) => u.searchParams.get('symbol') === 'SAP.DE' && u.searchParams.get('timeframe') === '1h');
      if (loads.length !== 1) throw new Error(`${loads.length} history loads for SAP.DE`);
      const searches = asked('/api/search', before);
      if (searches.length !== 0) throw new Error(`searched: ${searches.map((u) => u.search).join(', ')}`);
    });
    await ctx.screenshot('opened');

    await ctx.step('a name lists several markets, the chart provider first', async () => {
      await input.click();
      await input.fill('sap');
      await page.locator('.symbol-group', { hasText: 'Deutsche Börse XETRA' }).waitFor();
      await page.locator('.symbol-group', { hasText: 'NYSE' }).waitFor();
      await rows.filter({ hasText: 'NYSE:SAP' }).waitFor();
      await quoted('.symbol-suggestions');
      const list = (await page.locator('.symbol-suggestions').boundingBox())!;
      const width = page.viewportSize()!.width;
      if (list.x < 0 || list.x + list.width > width) throw new Error(`the list runs off the screen: ${list.x} + ${list.width} of ${width}`);
    });
    await ctx.screenshot('grouped');

    await ctx.step('a row of another provider can go on the watchlist as it is', async () => {
      await page.getByRole('button', { name: 'Add NYSE:SAP to watchlist' }).click();
      await page.locator('.toast', { hasText: 'Added US:SAP' }).waitFor();
      // The page saves a change shortly after making it.
      for (let i = 0; !JSON.stringify(await ctx.settings.get('watchlists.v1'))?.includes('"providerId":"yahoo","symbol":"SAP"'); i++) {
        if (i === 50) throw new Error('the watchlist did not store yahoo SAP');
        await page.waitForTimeout(100);
      }
    });

    await ctx.step('an unknown prefix says so', async () => {
      await input.fill('FOO:BAR');
      await page.locator('.symbol-note', { hasText: 'Unknown market FOO' }).waitFor();
      await rows.first().waitFor();
      await quoted('.symbol-suggestions');
    });
    await ctx.screenshot('unknown');

    if (ctx.viewport === 'desktop') {
      await ctx.step('the watchlist names symbols with their prefix', async () => {
        await input.press('Escape');
        await page.locator('.watchlist').getByTitle('Add current symbol').click();
        await page.locator('.watchlist .wl-sym', { hasText: 'XETR:SAP' }).waitFor();
        await page.waitForTimeout(1500); // the toasts and quotes settle
        const clipped = await page.locator('.watchlist .wl-sym').evaluateAll((els) => els.filter((e) => e.scrollWidth > e.clientWidth).map((e) => e.textContent));
        if (clipped.length > 0) throw new Error(`cut off in the watchlist: ${clipped.join(', ')}`);
      });
      await ctx.screenshot('watchlist', page);
    }
  },
};
