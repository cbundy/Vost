import type { Scenario } from '../scenario.ts';
import { EASTMONEY_FAILS } from '../../fake-upstream/cnhk.ts';

const CASES = [
  { slug: 'shanghai', symbol: 'SSE:600519', timeframe: '1d', mode: 'fwd adj', ccy: 'CNY' },
  { slug: 'hong-kong-15m', symbol: 'HKEX:00700', timeframe: '15m', mode: 'fwd adj', ccy: 'HKD' },
  { slug: 'back-adjusted', symbol: 'SSE:600519:back', timeframe: '1d', mode: 'back adj', ccy: 'CNY' },
  // Last: it rests Eastmoney, and every later chart would come from Tencent.
  { slug: 'tencent-fallback', symbol: `SSE:${EASTMONEY_FAILS}`, timeframe: '1d', mode: 'fwd adj', ccy: 'CNY' },
];

export const cnHk: Scenario = {
  name: 'cn-hk',
  description: 'The China and Hong Kong source: a Shanghai daily chart, a Hong Kong 15m chart, a back adjusted chart, the search list by code with Chinese names, and a chart that still loads while Eastmoney fails (bars from Tencent)',
  viewports: ['desktop', 'narrow'],
  async run(ctx) {
    const { page } = ctx;
    const notes: string[] = [];
    const open = async (symbol: string, timeframe: string) => {
      // Leave the page first, so what it saves on the way out cannot overwrite the seeded chart.
      await page.goto('about:blank');
      await ctx.settings.put('prefs.v1', { providerId: 'cn-hk', symbol, timeframe });
      await page.goto('/');
      await page.locator('.chart-legend .legend-title', { hasText: `China and Hong Kong · ${symbol} · ${timeframe} · ` }).waitFor();
      await page.locator('.chart-legend .legend-ohlc').waitFor();
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
    };

    for (const c of CASES) {
      const before = ctx.upstream.requests.length;
      await ctx.step(`open ${c.symbol} ${c.timeframe}`, async () => {
        await open(c.symbol, c.timeframe);
        const title = await page.locator('.chart-legend .legend-title').first().textContent();
        if (!title?.endsWith(`· ${c.mode}`)) throw new Error(`the legend title is "${title}", expected it to end with ${c.mode}`);
        await page.locator('.chart-legend .legend-ccy', { hasText: c.ccy }).waitFor();
        notes.push(`${c.symbol} ${c.timeframe}: ${title}; ${(await page.locator('.chart-legend .legend-ohlc').innerText()).replaceAll('\n', ' ')}`);
      });
      if (c.slug === 'tencent-fallback') {
        await ctx.step('the bars came from the Tencent host', async () => {
          // The second viewport finds Eastmoney already resting, so it is not asked again.
          const asked = ctx.upstream.requests.slice(before).filter((r) => r.path.includes(EASTMONEY_FAILS));
          const tencent = asked.filter((r) => r.host === 'web.ifzq.gtimg.cn');
          if (tencent.length === 0) throw new Error(`no Tencent request for ${c.symbol}: ${asked.map((r) => r.host).join(', ')}`);
          notes.push(`  upstream hosts asked for it: ${[...new Set(asked.map((r) => r.host))].join(', ')}`);
        });
      }
      await ctx.screenshot(c.slug);
    }

    await ctx.step('search by code shows the Chinese name', async () => {
      await open('SSE:600519', '1d');
      const input = page.locator('.symbol-search input');
      // The phone layout keeps the search box behind the top bar's menu.
      if (!(await input.isVisible())) await page.getByRole('button', { name: /more/i }).first().click();
      await input.click();
      await input.fill('600519');
      const hit = page.locator('.symbol-suggestion', { hasText: '贵州茅台' });
      await hit.waitFor();
      notes.push(`search 600519: ${(await hit.innerText()).replaceAll('\n', ' | ')}`);
    });
    await ctx.screenshot('search');
    await ctx.writeText('checks', [...notes, ''].join('\n'));
  },
};
