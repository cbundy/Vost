import type { Scenario } from '../scenario.ts';

export const marketsSearch: Scenario = {
  name: 'markets-search',
  description: 'The cross-market search from a Binance chart: XETR:SAP opens on Yahoo with one history load and no search request, a name is grouped by market, and an unknown prefix says so',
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
