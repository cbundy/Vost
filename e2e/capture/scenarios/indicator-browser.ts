import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import type { Page } from 'playwright';
import type { Scenario, ScenarioContext } from '../scenario.ts';
import { indicatorBrowser, openIndicatorBrowser } from '../indicator-browser.ts';
import { showSideSection } from '../side-panel.ts';
import { OPEN_INDICATOR_ID } from '../../fake-upstream/pine-indicators.ts';
import { squeezePrices, zoomIn } from './order-flow-heatmap.ts';

const PREFS = { providerId: 'binance', symbol: 'BTCUSDT', timeframe: '1h' };
const PREVIEW_DIR = fileURLToPath(new URL('../../../client/public/indicator-previews/', import.meta.url));
const PREVIEW = { width: 400, height: 240 };

/** Each picture draws its indicator alone, with the params a new one starts with. */
const PREVIEWS: ReadonlyArray<{ kind: string; params: Record<string, number>; color: string }> = [
  { kind: 'sma', params: { length: 20 }, color: '#f59e0b' },
  { kind: 'ema', params: { length: 20 }, color: '#8b5cf6' },
  { kind: 'bb', params: { length: 20, mult: 2 }, color: '#06b6d4' },
  { kind: 'vwap', params: { rolling: 20 }, color: '#ec4899' },
  { kind: 'volume', params: {}, color: '#64748b' },
  { kind: 'rsi', params: { length: 14 }, color: '#eab308' },
  { kind: 'macd', params: { fast: 12, slow: 26, signal: 9 }, color: '#3b82f6' },
  { kind: 'order-book-heatmap', params: {}, color: '#f59e0b' },
];

/** Leaves the page before seeding: what it still has to save would overwrite the seed. */
async function open(ctx: ScenarioContext, prefs: object): Promise<void> {
  const { page } = ctx;
  await page.goto('about:blank');
  await ctx.settings.put('prefs.v1', { ...PREFS, ...prefs });
  await page.goto('/');
  await page.locator('.chart-container canvas').first().waitFor({ state: 'visible' });
  await page.locator('.chart-container[data-switching]').waitFor({ state: 'detached' });
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
}

/** The middle height, in page pixels, of what the chart draws in the heatmap's amber. */
const amberBox = (page: Page): Promise<{ y: number } | null> =>
  page.locator('.chart-container').first().evaluate((chart) => {
    const rows: number[] = [];
    for (const canvas of chart.querySelectorAll('canvas')) {
      if (canvas.width === 0 || canvas.height === 0) continue;
      const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
      const top = canvas.getBoundingClientRect().top;
      for (let i = 0; i < data.length; i += 4) {
        const [r, g, b, a] = [data[i], data[i + 1], data[i + 2], data[i + 3]];
        if (a > 40 && r - g > 10 && g - b > r - g) rows.push(top + Math.floor(i / 4 / canvas.width));
      }
    }
    if (rows.length < 200) return null;
    rows.sort((x, y) => x - y);
    return { y: rows[Math.floor(rows.length / 2)] };
  });

/** A screenshot once the buttons' colour transitions have ended: mid-fade, the picked tab and card look wrong. */
async function shot(ctx: ScenarioContext, name: string): Promise<void> {
  await ctx.page.waitForTimeout(300);
  await ctx.screenshot(name);
}

/** Regenerates client/public/indicator-previews (the next build serves them): the bottom of a small chart, legends off. */
async function capturePreviews(ctx: ScenarioContext): Promise<void> {
  const { page } = ctx;
  const full = page.viewportSize()!;
  await page.setViewportSize({ width: 640, height: 500 });
  for (const { kind, params, color } of PREVIEWS) {
    await ctx.step(`draw the preview of ${kind}`, async () => {
      const heatmap = kind === 'order-book-heatmap';
      await open(ctx, { ...(heatmap && { timeframe: '1m' }), indicators: [{ id: `preview_${kind}`, kind, params, color, visible: true }], barCountdown: false, highLowLabels: false });
      await page.addStyleTag({ content: '.chart-legend, .legend-rows, .pane-legend, .chart-toolbar, .drawing-rail { visibility: hidden !important; }' });
      // The heatmap's history starts now: a wait that fills a good part of a bar, at a zoom that keeps candles beside it,
      // and a price scale squeezed until the book's prices are on it.
      if (heatmap) {
        await zoomIn(page, 54);
        await squeezePrices(page, 1);
        await page.waitForTimeout(90_000);
      }
      await page.mouse.move(0, 0);
      await page.waitForTimeout(500);
      const box = (await page.locator('.chart-container').first().boundingBox())!;
      // Above the time axis, left of the price scale: candles (and the sub pane of an oscillator) only.
      const clip = { x: box.x + box.width - 76 - PREVIEW.width, y: box.y + box.height - 28 - PREVIEW.height, ...PREVIEW };
      if (heatmap) {
        const book = await amberBox(page);
        if (!book) throw new Error('the heatmap drew nothing');
        clip.y = Math.max(box.y, Math.min(clip.y, book.y - PREVIEW.height / 2));
      }
      const png = await page.screenshot({ clip });
      if (png.length > 60_000) throw new Error(`${kind}.png is ${png.length} bytes`);
      await writeFile(`${PREVIEW_DIR}${kind}.png`, png);
    });
  }
  await page.setViewportSize(full);
}

const focusedName = (page: Page): Promise<string> => page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.textContent ?? '');

export const indicatorBrowserScenario: Scenario = {
  name: 'indicator-browser',
  description:
    'The indicator browser on a BTC chart of the fake Binance: first the preview pictures are redrawn (desktop); then Popular, a search, VWAP added (Added, Active in workspace, its settings), New, the Favorites empty state and a starred entry, Mine with a stored TradingView indicator and with the server away, Ask in your own words with and without an assistant, closing by Escape, an outside click and the button, the side panel\'s Add indicator, and a 360px phone',
  viewports: ['desktop', 'narrow'],
  video: true,
  async run(ctx) {
    const { page, viewport } = ctx;
    const narrow = viewport === 'narrow';
    const browser = indicatorBrowser(page);
    const detail = browser.getByRole('region', { name: 'Details' });
    const cards = browser.locator('.ib-card');
    const tab = (name: string) => browser.getByRole('tab', { name, exact: true });
    const card = (id: string) => browser.locator(`.ib-card[data-entry="${id}"]`);
    const notes: string[] = [];
    const check = (what: string, ok: boolean) => {
      notes.push(`${ok ? 'ok' : 'FAIL'} ${what}`);
      if (!ok) throw new Error(what);
    };
    const noSideScroll = async (label: string) => {
      const s = await page.evaluate(() => ({
        page: document.documentElement.scrollWidth - window.innerWidth,
        panes: [...document.querySelectorAll('.ib, .ib-pane')].map((e) => e.scrollWidth - e.clientWidth),
      }));
      check(`${label}: nothing scrolls sideways (${s.page}, ${s.panes.join(' ')})`, s.page <= 0 && s.panes.every((n) => n <= 0));
    };

    if (!narrow) await capturePreviews(ctx);

    const noAssistant = (route: import('playwright').Route) => route.fulfill({ json: { configured: false } });
    await page.route('**/api/assistant', noAssistant);
    await ctx.step('open app', () => open(ctx, {}));

    await ctx.step('Indicators opens the browser with the search focused and Popular listed', async () => {
      await openIndicatorBrowser(page);
      check('the search field has the focus', (await focusedName(page)) === 'Search indicators');
      check('the side panel stays as it was', (await page.locator('#sidebar .sidebar-title', { hasText: 'Indicators' }).count()) === 0);
      check('eight Official cards', (await cards.count()) === 8);
      check('the first entry is in the detail pane', (await detail.getByRole('heading', { level: 3 }).textContent()) === 'Simple moving average');
      check('no Ask in your own words with no assistant configured', (await browser.getByRole('region', { name: 'Ask in your own words' }).count()) === 0);
      await page.waitForFunction(() => [...document.querySelectorAll<HTMLImageElement>('img.ib-card-preview')].every((i) => i.complete && i.naturalWidth > 0));
      await noSideScroll('open');
    });
    await shot(ctx, 'popular');

    await ctx.step('search narrows as you type', async () => {
      await browser.getByRole('searchbox', { name: 'Search indicators' }).pressSequentially('rsi', { delay: 80 });
      check('only RSI is left', (await cards.count()) === 1 && (await card('rsi').count()) === 1);
      check('the detail pane follows', (await detail.getByRole('heading', { level: 3 }).textContent()) === 'RSI');
      await shot(ctx, 'search');
      await browser.getByRole('searchbox', { name: 'Search indicators' }).fill('order flow');
      check('the category is searched', (await cards.count()) === 1 && (await card('order-book-heatmap').count()) === 1);
      await browser.getByRole('searchbox', { name: 'Search indicators' }).fill('');
    });

    await ctx.step('VWAP is added once', async () => {
      await card('vwap').click();
      await detail.getByRole('button', { name: '+ Add to chart' }).click();
      const added = detail.getByRole('button', { name: '✓ Added' });
      await added.waitFor();
      const count = () => browser.getByRole('button', { name: /^Active in workspace/ }).getAttribute('aria-label');
      const before = await count();
      await added.click({ force: true });
      check(`Added adds and removes nothing (${before})`, (await count()) === before);
    });
    await shot(ctx, 'added');

    await ctx.step('Active in workspace lists it, with a settings button', async () => {
      await browser.getByRole('button', { name: /^Active in workspace/ }).click();
      const list = browser.getByRole('region', { name: 'Active in workspace' });
      await list.getByRole('button', { name: 'Settings VWAP' }).waitFor();
      await shot(ctx, 'active');
      await list.getByRole('button', { name: 'Settings VWAP' }).click();
      await browser.waitFor({ state: 'detached' });
      await page.locator('.ind-settings').waitFor();
    });
    await shot(ctx, 'settings');
    await page.keyboard.press('Escape');
    await page.locator('.ind-settings').waitFor({ state: 'detached' });

    await ctx.step('New lists the newest first', async () => {
      await openIndicatorBrowser(page);
      await tab('New').click();
      check('Order Book Heatmap is first', (await cards.first().getAttribute('data-entry')) === 'order-book-heatmap');
    });
    await shot(ctx, 'new');

    await ctx.step('Favorites: empty, then a starred entry', async () => {
      await tab('Favorites').click();
      await browser.getByText('Star an indicator to keep it here.').waitFor();
      await shot(ctx, 'favorites-empty');
      await tab('Popular').click();
      await card('bb').click();
      const star = detail.getByRole('button', { name: 'Favorite Bollinger Bands' });
      await star.click();
      check('the star is pressed', (await star.getAttribute('aria-pressed')) === 'true');
      await tab('Favorites').click();
      check('only the starred entry', (await cards.count()) === 1 && (await card('bb').count()) === 1);
    });
    await shot(ctx, 'favorites');
    await page.keyboard.press('Escape');
    await browser.waitFor({ state: 'detached' });

    await ctx.step('the server keeps a TradingView indicator', async () => {
      const status = await page.evaluate(async (scriptId) => (await fetch('/api/pine/indicators', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ scriptId }) })).status, OPEN_INDICATOR_ID);
      check(`stored (HTTP ${status})`, status < 300);
    });

    await ctx.step('Mine lists New Pine script and the stored indicator, which Add to chart puts on the chart', async () => {
      await openIndicatorBrowser(page);
      await tab('Mine').click();
      await card(`tv:${OPEN_INDICATOR_ID}`).click();
      check('its author is the maker', (await detail.locator('.ib-info dd').first().textContent()) === 'alice');
      await shot(ctx, 'mine');
      await detail.getByRole('button', { name: '+ Add to chart' }).click();
      await browser.waitFor({ state: 'detached' });
      await page.locator('.pine-pane .pine-editor .cm-content').getByText('ta.supertrend').waitFor();
    });
    await shot(ctx, 'mine-added');
    await page.getByRole('button', { name: 'Close Pine editor' }).click();
    // The server keeps the copy, so remove it: the next viewport (and a rerun) starts empty.
    await page.evaluate(async (id) => void (await fetch(`/api/pine/indicators/${encodeURIComponent(id)}`, { method: 'DELETE' })), OPEN_INDICATOR_ID);

    await ctx.step('New Pine script adds a script and opens the editor', async () => {
      await openIndicatorBrowser(page);
      await tab('Mine').click();
      await detail.getByRole('button', { name: '+ Add to chart' }).click();
      await browser.waitFor({ state: 'detached' });
      await page.locator('.pine-pane .pine-editor .cm-content').waitFor();
      await page.getByRole('button', { name: 'Close Pine editor' }).click();
    });

    await ctx.step('with the server away Mine says so in place', async () => {
      const away = (route: import('playwright').Route) => route.abort();
      await page.route('**/api/pine/indicators', away);
      await openIndicatorBrowser(page);
      await tab('Mine').click();
      await browser.getByRole('alert').filter({ hasText: 'Could not reach the Vost server' }).waitFor();
      check('New Pine script is still there', (await card('pine:new').count()) === 1);
      await shot(ctx, 'mine-unreachable');
      await page.unroute('**/api/pine/indicators', away);
    });

    await ctx.step('Escape, an outside click and the close button shut it, back to the button', async () => {
      const shut = async (how: string, act: () => Promise<void>) => {
        await act();
        await browser.waitFor({ state: 'detached' });
        check(`${how} closes it and focus is back on Indicators`, (await focusedName(page)) === 'Indicators');
      };
      await shut('Escape', () => page.keyboard.press('Escape'));
      // The sheet of a phone fills the screen: only the gaps beside the tabs are outside.
      await openIndicatorBrowser(page);
      await shut('an outside click', async () => {
        const row = (await browser.locator('.ib-tabs-row').boundingBox())!;
        await page.mouse.click(row.x + 2, row.y + row.height / 2);
      });
      await openIndicatorBrowser(page);
      await shut('the close button', () => browser.getByRole('button', { name: 'Close', exact: true }).click());
    });

    await ctx.step('the side panel\'s Add indicator opens it', async () => {
      await showSideSection(page, 'Indicators', narrow);
      await shot(ctx, 'panel');
      await page.locator('#sidebar').getByRole('button', { name: 'Add indicator', exact: true }).click();
      await browser.waitFor();
      if (narrow) check('the drawer closed first', (await page.getByRole('dialog', { name: 'Sidebar' }).count()) === 0);
      await page.keyboard.press('Escape');
      await browser.waitFor({ state: 'detached' });
      const back = await focusedName(page);
      check(`focus is back on what opened it (${back})`, back === (narrow ? 'Panels' : 'Add indicator'));
    });

    await ctx.step('with an assistant, a suggested question is sent to it', async () => {
      await page.unroute('**/api/assistant', noAssistant);
      await open(ctx, {});
      await openIndicatorBrowser(page);
      const ask = browser.getByRole('region', { name: 'Ask in your own words' });
      await ask.waitFor();
      await shot(ctx, 'ask');
      await ask.getByRole('button', { name: 'Hide suggestions' }).click();
      check('the close button hides the row', (await ask.count()) === 0);
      await page.keyboard.press('Escape');
      await openIndicatorBrowser(page);
      await ask.getByRole('button', { name: /^Where are the big resting orders\?/ }).click();
      await browser.waitFor({ state: 'detached' });
      await page.locator('#sidebar').getByText('Where are the big resting orders?').waitFor();
    });
    await shot(ctx, 'assistant');

    await ctx.step('at 360px the list and the detail stack and nothing scrolls sideways', async () => {
      await page.setViewportSize({ width: 360, height: 740 });
      await open(ctx, {});
      await openIndicatorBrowser(page);
      for (const name of ['Popular', 'Mine', 'Favorites', 'New']) {
        await tab(name).click();
        await noSideScroll(`360px ${name}`);
      }
      await tab('Popular').click();
      for (const [what, locator] of [['search', browser.getByRole('searchbox')], ['tabs', tab('Favorites')], ['Add', detail.locator('.ib-add')]] as const) {
        const b = (await locator.boundingBox())!;
        check(`360px: ${what} is within the screen`, b.x >= 0 && b.y >= 0 && b.x + b.width <= 360 && b.y + b.height <= 740);
      }
      await shot(ctx, '360');
      await page.keyboard.press('Escape');
    });
    await ctx.writeText('checks', `${notes.join('\n')}\n`);
  },
};
