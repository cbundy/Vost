import type { Page } from 'playwright';
import { MODE_IDS } from '../../../shared/themes.ts';
import type { Scenario, ScenarioContext } from '../scenario.ts';
import { showSideSection } from '../side-panel.ts';

const PREFS = { providerId: 'binance', symbol: 'BTCUSDT', timeframe: '1h' };

/** What must hold of the panel at any width: no sideways scroll, and each study's line cut to one line. */
async function fits(page: Page, where: string): Promise<void> {
  const l = await page.locator('.options-panel').evaluate((panel) => ({
    scroll: panel.scrollWidth - panel.clientWidth,
    wide: [...panel.querySelectorAll('.options-cell, .options-tab, .options-study')].filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent),
    lines: [...panel.querySelectorAll('.options-study-desc')].filter((e) => e.getBoundingClientRect().height > 20).length,
  }));
  if (l.scroll > 0 || l.wide.length > 0 || l.lines > 0) throw new Error(`${where}: ${JSON.stringify(l)}`);
}

async function open(ctx: ScenarioContext, prefs: object): Promise<void> {
  const { page } = ctx;
  await ctx.settings.put('prefs.v1', { ...PREFS, ...prefs });
  await page.goto('/');
  await page.locator('.chart-container canvas').first().waitFor({ state: 'visible' });
  await page.locator('.chart-legend .legend-title', { hasText: 'BTC' }).waitFor();
  await page.locator('.chart-container[data-switching]').waitFor({ state: 'detached' });
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
}

export const options: Scenario = {
  name: 'options',
  description:
    'The Options side panel on a BTC chart, fed by the fake Deribit: the toolbar opener, the header figures and Levels tab at the default width and at the width of the 14:20 still, each of the four modes, another tab, the empty state on the demo symbol, a server error with Retry, and the narrow-screen sheet',
  viewports: ['desktop', 'narrow'],
  async run(ctx) {
    const { page, viewport } = ctx;
    const narrow = viewport === 'narrow';
    const panel = page.locator('.options-panel');
    const figures = panel.locator('.options-move-value', { hasText: '±' });
    const show = async () => {
      await showSideSection(page, 'Options', narrow);
      await figures.waitFor();
    };

    await ctx.step('open the panel on a BTC chart', async () => {
      await open(ctx, {});
      if (narrow) await show();
      else await page.locator('.topbar-toolbar').getByRole('button', { name: 'Options', exact: true }).click();
      await figures.waitFor();
      await fits(page, 'default width');
      // Six section buttons still sit beside the title: the header stays one 44px row.
      if (!narrow) {
        const height = await page.locator('#sidebar .drawer-head').evaluate((e) => e.getBoundingClientRect().height);
        if (Math.abs(height - 44) > 1) throw new Error(`the panel header is ${height}px tall`);
      }
    });
    await ctx.screenshot('levels');

    if (narrow) return;

    await ctx.step('the opener is pressed', async () => {
      const pressed = await page.locator('.tb-opener-options').getAttribute('aria-pressed');
      if (pressed !== 'true') throw new Error(`aria-pressed is ${pressed}`);
    });

    await ctx.step('the still’s width', async () => {
      await page.setViewportSize({ width: 1600, height: 900 });
      await open(ctx, { sidePanel: 'options', sidebarWidth: 478 });
      await figures.waitFor();
      await fits(page, '478px');
    });
    await ctx.screenshot('still');

    for (const mode of MODE_IDS) {
      await ctx.step(`${mode} mode`, async () => {
        await open(ctx, { sidePanel: 'options', mode });
        await page.waitForFunction((m) => document.documentElement.getAttribute('data-mode') === m, mode);
        await figures.waitFor();
      });
      await ctx.screenshot(`mode-${mode}`);
    }

    await ctx.step('the arrow keys move to the next tab', async () => {
      await open(ctx, { sidePanel: 'options' });
      await panel.getByRole('tab', { name: 'Levels' }).focus();
      await page.keyboard.press('ArrowRight');
      await panel.getByText('Flow is coming soon.').waitFor();
    });
    await ctx.screenshot('flow');

    await ctx.step('a failed fetch offers Retry, which loads the figures', async () => {
      await page.route('**/api/options?*', (route) => route.fulfill({ status: 502, json: { error: 'Deribit answered 503' } }));
      await open(ctx, { sidePanel: 'options' });
      await panel.getByText('Deribit answered 503').waitFor();
      await ctx.screenshot('error');
      await page.unroute('**/api/options?*');
      await panel.getByRole('button', { name: 'Retry' }).click();
      await figures.waitFor();
    });

    await ctx.step('a symbol without options', async () => {
      await ctx.settings.put('prefs.v1', { providerId: 'demo', symbol: 'DEMO', timeframe: '1d', sidePanel: 'options' });
      await page.goto('/');
      await ctx.waitForChart();
      await panel.getByText('Options data is not available for DEMO.').waitFor();
    });
    await ctx.screenshot('unavailable');
  },
};
