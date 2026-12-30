import type { Page } from 'playwright';
import type { Scenario, ScenarioContext } from '../scenario.ts';
import { showSideSection } from '../side-panel.ts';

const PREFS = { providerId: 'binance', symbol: 'BTCUSDT', timeframe: '1h' };
const PANEL = { sidePanel: 'orderbook', sidebarWidth: 576 };
/** Long enough for some twenty trades and book changes from the fake exchange, past its forced resync. */
const SESSION_MS = 10_000;

async function open(ctx: ScenarioContext, prefs: object): Promise<void> {
  const { page } = ctx;
  // Leave the page before seeding: what it still has to save would overwrite the seed.
  await page.goto('about:blank');
  await ctx.settings.put('prefs.v1', { ...PREFS, ...prefs });
  await page.goto('/');
  await page.locator('.chart-container canvas').first().waitFor({ state: 'visible' });
  await page.locator('.chart-legend .legend-title', { hasText: 'BTC' }).waitFor();
  await page.locator('.chart-container[data-switching]').waitFor({ state: 'detached' });
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
}

/** The header of the side panel stays one row, and nothing of the panel is wider than it (its title is cut short on purpose). */
async function fits(page: Page, where: string): Promise<void> {
  const l = await page.locator('#sidebar').evaluate((panel) => ({
    head: panel.querySelector('.drawer-head')!.getBoundingClientRect().height,
    wide: [...panel.querySelectorAll('.drawer-head-main, .dom-panel, .dom-chips, .dom-heads')].filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.className),
  }));
  if (l.head > 46 || l.wide.length > 0) throw new Error(`${where}: ${JSON.stringify(l)}`);
}

async function hover(page: Page, x: number, y: number): Promise<void> {
  const box = (await page.locator('.dom-ladder canvas').boundingBox())!;
  await page.mouse.move(box.x + box.width * x, box.y + box.height * y);
  await page.locator('.dom-inspector').waitFor();
}

export const orderFlowDom: Scenario = {
  name: 'order-flow-dom',
  description:
    'The Orderbook side panel on a BTC chart, fed by the fake Binance: the ladder, a hovered row and print, the price step menu, the DOM settings sheet, traded marks, two ladder themes, light mode, columns switched off and the empty state on the demo symbol, with checks of the header, scrolling, recentring and the saved step',
  viewports: ['desktop', 'narrow'],
  async run(ctx) {
    const { page, viewport } = ctx;
    const narrow = viewport === 'narrow';
    const panel = page.locator('.dom-panel');
    const canvas = panel.locator('canvas');
    const ready = async (wait = SESSION_MS) => {
      await canvas.waitFor();
      await page.waitForTimeout(wait);
    };

    await ctx.step('open the panel from the Panels menu at its default width', async () => {
      await open(ctx, {});
      await showSideSection(page, 'Orderbook', narrow);
      await canvas.waitFor();
      await fits(page, 'default width');
    });
    if (narrow) {
      await ctx.step('the ladder fills the sheet', () => ready());
      await ctx.screenshot('ladder');
      return;
    }

    await ctx.step('the ladder at the still’s width', async () => {
      await page.setViewportSize({ width: 1600, height: 900 });
      await open(ctx, PANEL);
      await ready();
      await fits(page, '576px');
      await panel.getByText('FULL SESSION').waitFor();
    });
    await ctx.screenshot('ladder');

    await ctx.step('hover a bid row', async () => {
      await hover(page, 0.25, 0.68);
    });
    await ctx.screenshot('row');

    await ctx.step('hover the newest prints', async () => {
      // Recentred, the last price is the middle row, and it has a print.
      await panel.getByRole('button', { name: 'Recentre' }).click();
      await hover(page, 0.93, 0.5);
    });
    await ctx.screenshot('prints-row');
    await page.mouse.move(0, 0);

    await ctx.step('the wheel scrolls and recentre brings the price back', async () => {
      const centre = () => canvas.getAttribute('data-center');
      const before = await centre();
      await canvas.hover();
      await page.mouse.wheel(0, -280);
      await page.waitForFunction((was) => document.querySelector('.dom-ladder canvas')!.getAttribute('data-center') !== was, before);
      const scrolled = Number(await centre());
      if (scrolled !== Number(before) + 20) throw new Error(`scrolled from ${before} to ${scrolled}`);
      await page.waitForTimeout(1500);
      if (Number(await centre()) !== scrolled) throw new Error('the ladder followed the price on its own');
      await panel.getByRole('button', { name: 'Recentre' }).click();
      await page.waitForFunction((was) => document.querySelector('.dom-ladder canvas')!.getAttribute('data-center') !== String(was), scrolled);
    });

    await ctx.step('the price step menu', async () => {
      await panel.getByRole('button', { name: /^Price step/ }).click();
      const menu = panel.getByRole('menu', { name: 'Price step' });
      await menu.waitFor();
      // The rows are plain menu rows, not the theme's filled buttons.
      const fill = await menu.getByRole('menuitemradio').nth(1).evaluate((e) => getComputedStyle(e).backgroundColor);
      if (fill !== 'rgba(0, 0, 0, 0)') throw new Error(`a menu row is filled: ${fill}`);
    });
    await ctx.screenshot('sizes');

    await ctx.step('a wider step is remembered for the market', async () => {
      const step = panel.getByRole('menuitemradio').nth(1);
      const label = await step.innerText();
      await step.click();
      await page.waitForTimeout(1000);
      await ctx.screenshot('grouped');
      await page.reload();
      await panel.getByRole('button', { name: `Price step ${label}` }).waitFor();
    });

    await ctx.step('the DOM settings sheet', async () => {
      await open(ctx, PANEL);
      await ready();
      await panel.getByRole('button', { name: 'DOM settings' }).click();
      await panel.getByRole('dialog', { name: 'DOM settings' }).waitFor();
    });
    await ctx.screenshot('settings');

    await ctx.step('the switches change the ladder, Escape closes and Reset restores', async () => {
      const sheet = panel.getByRole('dialog', { name: 'DOM settings' });
      for (const name of ['Imbalance marks', 'Big-volume boxes']) await sheet.getByRole('switch', { name }).click();
      await page.keyboard.press('Escape');
      await sheet.waitFor({ state: 'detached' });
      await page.waitForTimeout(500);
      await ctx.screenshot('marks');
      await panel.getByRole('button', { name: 'DOM settings' }).click();
      await sheet.getByRole('button', { name: 'Reset DOM settings' }).click();
      await sheet.getByRole('switch', { name: 'Imbalance marks', checked: false }).waitFor();
      await sheet.getByRole('button', { name: 'Close DOM settings' }).click();
    });

    for (const theme of ['ocean', 'storm']) {
      await ctx.step(`the ${theme} theme`, async () => {
        await open(ctx, { ...PANEL, domSettings: { theme } });
        await ready();
      });
      await ctx.screenshot(theme);
    }

    await ctx.step('light mode', async () => {
      await open(ctx, { ...PANEL, mode: 'light', palette: 'quartz' });
      await ready();
      await hover(page, 0.25, 0.25);
    });
    await ctx.screenshot('mode-light');
    await page.mouse.move(0, 0);

    await ctx.step('a column chip switches its column off', async () => {
      for (const name of ['DELTA', 'P/S']) await panel.getByRole('button', { name, exact: true }).click();
      await panel.getByRole('button', { name: 'P/S', exact: true, pressed: false }).waitFor();
      await page.mouse.move(0, 0);
      await page.waitForTimeout(500);
    });
    await ctx.screenshot('columns-off');

    await ctx.step('a market without order flow says so', async () => {
      await page.goto('about:blank');
      await ctx.settings.put('prefs.v1', { providerId: 'demo', symbol: 'DEMO', timeframe: '1d', ...PANEL });
      await page.goto('/');
      await ctx.waitForChart();
      await panel.getByText('No order flow for this market').waitFor();
    });
    await ctx.screenshot('unavailable');
  },
};
