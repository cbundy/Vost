import { toPrefixed } from '../../../shared/symbolPrefixes.ts';
import type { Page } from 'playwright';
import type { Scenario } from '../scenario.ts';

interface Case {
  slug: string;
  providerId: string;
  name: string;
  symbol: string;
  ccy: string | null;
  badge: string | null;
  /** A perpetual: the colour class of its funding in the fake upstream. */
  funding?: 'pos' | 'neg';
}

/** The fake upstream's Yahoo sessions are open around now, except NVDA's, which ended an hour ago. */
const CASES: Case[] = [
  { slug: 'delayed', providerId: 'yahoo', name: 'Yahoo Finance', symbol: 'SAP.DE', ccy: 'EUR', badge: 'Delayed 15m' },
  { slug: 'future', providerId: 'yahoo', name: 'Yahoo Finance', symbol: 'ES=F', ccy: 'USD', badge: 'Delayed 10m' },
  { slug: 'realtime', providerId: 'yahoo', name: 'Yahoo Finance', symbol: 'AAPL', ccy: 'USD', badge: 'Real-time' },
  { slug: 'closed', providerId: 'yahoo', name: 'Yahoo Finance', symbol: 'NVDA', ccy: 'USD', badge: 'Market closed' },
  { slug: 'live', providerId: 'binance', name: 'Binance', symbol: 'BTCUSDT', ccy: 'USDT', badge: 'Live' },
  { slug: 'perp-binance', providerId: 'binance-perps', name: 'Binance Perps', symbol: 'BTCUSDT', ccy: 'USDT', badge: 'Live', funding: 'pos' },
  { slug: 'perp-hyperliquid', providerId: 'hyperliquid-perps', name: 'Hyperliquid Perps', symbol: 'BTC', ccy: 'USDC', badge: 'Live', funding: 'neg' },
  { slug: 'demo', providerId: 'demo', name: 'Demo (offline)', symbol: 'DEMO', ccy: null, badge: null },
];

/** Where the title, currency and badge sit: the y of each one's text baseline and their right edge. */
async function measure(page: Page) {
  return page.evaluate(() => {
    const line = document.querySelector('.chart-legend .legend-line')!;
    const spans = [...line.querySelectorAll('.legend-title, .legend-ccy, .legend-badge')];
    const baselines = spans.map((span) => {
      // An empty inline box sits on the baseline.
      const probe = span.appendChild(document.createElement('span'));
      probe.style.cssText = 'display:inline-block;width:0;height:0';
      const y = probe.getBoundingClientRect().bottom;
      probe.remove();
      return y;
    });
    const legend = line.closest('.chart-legend')!.getBoundingClientRect();
    // Nothing (the chart buttons) lies over the badge or the title.
    const covered = spans.filter((span) => {
      if (span.matches('.legend-ccy, .legend-title')) span.setAttribute('style', 'pointer-events:auto');
      const box = span.getBoundingClientRect();
      const hit = [box.left + 2, box.right - 2].some((x) => !span.contains(document.elementFromPoint(x, box.top + box.height / 2)));
      span.removeAttribute('style');
      return hit;
    }).map((span) => span.className);
    return { baselines, covered, right: Math.max(...spans.map((s) => s.getBoundingClientRect().right)), legendRight: legend.right };
  });
}

/** The funding line's box against the legend's title line and the chart buttons, and whether it is one line. */
async function measureStrip(page: Page) {
  return page.evaluate(() => {
    const strip = document.querySelector('.chart-legend .legend-perp')!;
    const box = strip.getBoundingClientRect();
    const overlaps = (selector: string) =>
      [...document.querySelectorAll(selector)]
        .map((el) => el.getBoundingClientRect())
        .some((r) => r.width > 0 && box.left < r.right && r.left < box.right && box.top < r.bottom && r.top < box.bottom);
    // The countdown follows the wall clock, so the room is checked with its longest form, put back before React ticks.
    const countdown = strip.querySelector('b:last-of-type')!.firstChild!;
    const shown = countdown.nodeValue;
    const text = (strip as HTMLElement).innerText;
    countdown.nodeValue = '59m 59s';
    const truncated = strip.scrollWidth > strip.clientWidth;
    countdown.nodeValue = shown;
    return {
      text,
      // Under two text heights: one line.
      lines: box.height < 2 * parseFloat(getComputedStyle(strip).fontSize) ? 1 : 2,
      overlaps: ['.chart-legend .legend-line', '.chart-toolbar button', '.price-scale-buttons button'].filter(overlaps),
      truncated,
    };
  });
}

export const marketInfo: Scenario = {
  name: 'market-info',
  description: "The legend's currency and badge (delayed, future, real-time, closed, live; none on demo), the badge's tooltip text, one title row at phone widths, and the funding line of perpetual charts",
  viewports: ['desktop', 'narrow'],
  async run(ctx) {
    const { page } = ctx;
    const notes: string[] = [];
    for (const c of CASES) {
      await ctx.step(`open ${c.providerId} ${c.symbol}`, async () => {
        // Leave the page first, so what it saves on the way out cannot overwrite the seeded chart.
        await page.goto('about:blank');
        await ctx.settings.put('prefs.v1', { providerId: c.providerId, symbol: c.symbol, timeframe: '1h' });
        await page.goto('/');
        await page.locator('.chart-legend .legend-title', { hasText: `${c.name} · ${toPrefixed(c.providerId, c.symbol)} · 1h` }).waitFor();
        await page.evaluate(() => document.fonts.ready.then(() => undefined));
      });
      await ctx.step(`${c.symbol}: currency and badge`, async () => {
        const badge = page.locator('.chart-legend .legend-badge');
        if (c.badge === null) {
          await page.waitForTimeout(1000);
          const count = await page.locator('.chart-legend :is(.legend-ccy, .legend-badge)').count();
          if (count !== 0) throw new Error(`demo shows ${count} market spans`);
          notes.push(`${c.symbol}: no currency and no badge`);
          return;
        }
        await badge.waitFor();
        const got = [await page.locator('.chart-legend .legend-ccy').innerText(), await badge.innerText()];
        if (got[0] !== c.ccy || got[1] !== c.badge) throw new Error(`shows ${got.join(', ')}, expected ${c.ccy}, ${c.badge}`);
        await badge.hover();
        notes.push(`${c.symbol}: ${got.join(', ')}; tooltip:\n  ${(await badge.getAttribute('title'))!.replaceAll('\n', '\n  ')}`);
      });
      if (c.badge !== null) {
        const widths = ctx.viewport === 'narrow' ? [390, 360] : [1440];
        for (const width of widths) {
          await ctx.step(`${c.symbol} at ${width}px: one row, one baseline`, async () => {
            await page.setViewportSize({ width, height: ctx.viewport === 'narrow' ? 844 : 900 });
            await page.waitForTimeout(300);
            const m = await measure(page);
            const spread = Math.max(...m.baselines) - Math.min(...m.baselines);
            notes.push(`  ${width}px: baselines differ by ${spread.toFixed(1)}px; title row ends at ${Math.round(m.right)} of ${Math.round(m.legendRight)}`);
            if (spread > 1 || m.right > m.legendRight + 0.5 || m.covered.length > 0) throw new Error(`the title row wraps, is off its baseline or is covered: ${JSON.stringify(m)}`);
          });
        }
        if (ctx.viewport === 'narrow') await page.setViewportSize({ width: 390, height: 844 });
      }
      if (c.funding) {
        for (const width of ctx.viewport === 'narrow' ? [390, 360] : [1440]) {
          await ctx.step(`${c.symbol} at ${width}px: one funding line, clear of the title and the buttons`, async () => {
            await page.setViewportSize({ width, height: ctx.viewport === 'narrow' ? 844 : 900 });
            await page.locator(`.chart-legend .legend-perp b.${c.funding}`).waitFor();
            await page.waitForTimeout(300);
            const m = await measureStrip(page);
            notes.push(`  ${width}px: "${m.text}" (${c.funding}); ${m.lines} line, overlaps: ${m.overlaps.join(', ') || 'nothing'}, truncated with the longest countdown: ${m.truncated}`);
            if (m.lines !== 1 || m.truncated || m.overlaps.length > 0 || !/^Mark [\d,.]+ · Funding -?\d+\.\d{4}% · (\d+h \d+m|\d+m \d+s|now)$/.test(m.text)) throw new Error(`the funding line is wrong: ${JSON.stringify(m)}`);
          });
        }
        if (ctx.viewport === 'narrow') await page.setViewportSize({ width: 390, height: 844 });
      } else if ((await page.locator('.chart-legend .legend-perp').count()) !== 0) {
        throw new Error(`${c.symbol} is not a perpetual and shows a funding line`);
      } else {
        notes.push('  no funding line');
      }
      if (c.slug === 'live') {
        await ctx.step('the hovered badge stays the same element while live ticks rewrite the legend', async () => {
          const badge = page.locator('.chart-legend .legend-badge');
          await badge.hover();
          const node = (await badge.elementHandle())!;
          const prices = page.locator('.chart-legend .legend-ohlc');
          const before = await prices.innerText();
          await page.waitForFunction((text) => document.querySelector<HTMLElement>('.chart-legend .legend-ohlc')?.innerText !== text, before);
          if (!(await node.evaluate((el) => el.isConnected && el.matches(':hover')))) throw new Error('the badge was replaced under the pointer');
          if ((await page.locator('.chart-legend :is(.legend-title, .legend-badge, .legend-ohlc)').count()) !== 3) throw new Error('the legend line is not title, badge and prices');
          notes.push('  the badge element stayed hovered across a live price update');
        });
      }
      await ctx.screenshot(c.slug);
    }
    await ctx.writeText('checks', [...notes, ''].join('\n'));
  },
};
