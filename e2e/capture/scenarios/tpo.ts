import type { Scenario } from '../scenario.ts';

export const tpo: Scenario = {
  name: 'tpo',
  touch: ['narrow'],
  description:
    'Time Price Opportunity on the demo 1h chart: chosen from the chart type menu (checked there), its daily letter profiles with the POC and value area, zoomed in to read the letters, zoomed out to filled blocks, kept after a reload, and on an exchange market whose 30m bars come from the server',
  viewports: ['desktop', 'narrow'],
  async run(ctx) {
    const { page, viewport } = ctx;
    const narrow = viewport === 'narrow';
    const checks: string[] = [];
    const check = (label: string, ok: boolean, detail = '') => {
      checks.push(`${ok ? 'ok  ' : 'FAIL'} ${label}${detail ? ` - ${detail}` : ''}`);
      if (!ok) throw new Error(`check failed: ${label} ${detail}`);
    };
    const button = page.getByRole('button', { name: 'Chart type', exact: true });
    const menu = page.getByRole('menu', { name: 'Chart types' });
    const item = menu.getByRole('menuitemradio', { name: 'Time Price Opportunity', exact: true });
    // On a phone the button lives in the More menu.
    const open = async () => {
      if (narrow) await page.getByRole('button', { name: 'More', exact: true }).click();
      await button.click();
      await menu.waitFor();
    };
    const row = page.locator('.legend-row[data-ind-id="tpo"]');
    const settle = async () => {
      await page.mouse.move(0, 0);
      await page.waitForTimeout(800);
    };
    /** Drags the time scale: the bar spacing is scaled by about `factor`. */
    const scaleBars = async (factor: number) => {
      const pane = (await page.locator('.chart-container table tr:first-child td:nth-child(2)').first().boundingBox())!;
      const axis = (await page.locator('.chart-container table tr:last-child td:nth-child(2)').first().boundingBox())!;
      const right = pane.x + pane.width;
      const from = Math.min(pane.width - 2, (pane.width - 2) / factor);
      await page.mouse.move(right - from, axis.y + axis.height / 2);
      await page.mouse.down();
      await page.mouse.move(right - from * factor, axis.y + axis.height / 2, { steps: 20 });
      await page.mouse.up();
      await settle();
    };

    await ctx.settings.put('prefs.v1', { providerId: 'demo', symbol: 'DEMO', timeframe: '1h', sidePanelCollapsed: true });
    await ctx.step('open app', () => page.goto('/'));
    await ctx.waitForChart();

    await ctx.step('choose Time Price Opportunity', async () => {
      await open();
      await item.click();
      await menu.waitFor({ state: 'detached' });
      await row.filter({ hasText: 'Time Price Opportunity' }).waitFor();
      await settle();
      await ctx.screenshot('profiles');
      await open();
      check('TPO checked in the menu', (await item.getAttribute('aria-checked')) === 'true');
      check('Hide bars stays disabled', (await menu.getByRole('menuitemcheckbox', { name: /Hide bars/ }).getAttribute('aria-disabled')) === 'true');
      await ctx.screenshot('menu');
      await page.keyboard.press('Escape');
      await menu.waitFor({ state: 'detached' });
    });

    await ctx.step('zoomed in, the letters read', async () => {
      await scaleBars(narrow ? 6 : 2.2);
      await ctx.screenshot('letters');
    });

    await ctx.step('zoomed out, the cells are filled blocks', async () => {
      await scaleBars(0.12);
      await ctx.screenshot('blocks');
    });

    await ctx.step('the type is kept after a reload', async () => {
      await page.waitForTimeout(1000);
      check('saved', ((await ctx.settings.get('prefs.v1')) as { chartType?: string }).chartType === 'tpo');
      await page.reload();
      await ctx.waitForChart();
      await row.waitFor();
      await settle();
      await ctx.screenshot('reloaded');
    });

    await ctx.step('an exchange market asks the server for its 30m bars', async () => {
      const asked = page.waitForResponse((r) => r.url().includes('/api/history?') && r.url().includes('timeframe=30m'));
      // On a phone the provider picker lives in the More menu.
      if (narrow) await page.getByRole('button', { name: 'More', exact: true }).click();
      await page.getByLabel('Provider', { exact: true }).selectOption('binance');
      if (narrow) await page.keyboard.press('Escape');
      check('30m history answered', (await asked).ok());
      await row.waitFor();
      await page.locator('.chart-container[data-switching]').waitFor({ state: 'detached' });
      await settle();
      check('no note once loaded', (await row.locator('.legend-row-note').count()) === 0);
      await ctx.screenshot('exchange');
    });
    await ctx.writeText('checks', [...checks, ''].join('\n'));
  },
};
