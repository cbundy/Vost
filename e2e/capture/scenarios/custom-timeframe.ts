import { currentTimeframe, intervalBar, intervalMenu, openIntervals, waitLive } from '../topbar.ts';
import type { Scenario } from '../scenario.ts';

export const customTimeframe: Scenario = {
  name: 'custom-timeframe',
  description: 'Coinbase on the fake upstream: the type-to-set form refuses 2000 minutes, sets and saves 7 hours (built from 1h), charts it live, keeps it across a reload and removes it',
  keepPrefs: true, // the reload step needs the saved preferences kept
  viewports: ['desktop', 'narrow'],
  async run(ctx) {
    const { page } = ctx;
    const narrow = ctx.viewport === 'narrow';
    const more = page.getByRole('button', { name: 'More', exact: true });
    const providerSelect = narrow ? page.getByRole('dialog', { name: 'More' }).locator('select').first() : page.locator('.topbar select').first();
    const title = (tf: string) => page.locator('.chart-legend .legend-title', { hasText: `Coinbase · COINBASE:BTC-USD · ${tf}` });
    const menu = intervalMenu(page);
    const preview = menu.getByRole('status');
    const use = menu.getByRole('button', { name: /^Use/ });
    const length = menu.getByLabel('Interval length');
    const noOverflow = async () => {
      const over = await menu.evaluate((el) => el.scrollWidth > el.clientWidth || el.getBoundingClientRect().right > window.innerWidth);
      if (over) throw new Error('the form overflows the viewport');
    };
    await ctx.step('open app', () => page.goto('/'));
    await ctx.waitForChart();
    await ctx.step('switch to Coinbase', async () => {
      if (narrow) await more.click();
      await providerSelect.selectOption('coinbase');
      await title('1h').waitFor();
      if (narrow) await page.keyboard.press('Escape');
    });
    await ctx.step('2000 minutes is refused with a message and Use disabled', async () => {
      await (await openIntervals(page)).getByRole('button', { name: 'Custom' }).click();
      await length.pressSequentially('2000m');
      await preview.getByText('Minutes go up to 1440.').waitFor();
      if (!(await use.isDisabled())) throw new Error('Use is enabled');
      await noOverflow();
    });
    await ctx.screenshot('refused');
    await ctx.step('7 hours previews as built from 1h; Enter sets and saves it', async () => {
      await length.fill('7');
      await length.press('h');
      await preview.getByText('7h - built from 1h').waitFor();
      await length.press('Enter');
      await menu.waitFor({ state: 'detached' });
      await title('7h').waitFor();
      if ((await currentTimeframe(page)) !== '7h') throw new Error('the toolbar does not show 7h as current');
      const saved = (await openIntervals(page)).locator('.ip-saved .ip-value');
      if ((await saved.allTextContents()).join() !== '7h*') throw new Error(`the Saved line shows ${await saved.allTextContents()}`);
      const t = await saved.getAttribute('title');
      if (t !== 'Built from 1h') throw new Error(`7h title is ${t}`);
    });
    await ctx.screenshot('added');
    await page.keyboard.press('Escape');
    if (!narrow) {
      await ctx.step('charts open live: the last 7h bar updates', async () => {
        const ohlc = page.locator('.chart-legend .legend-ohlc');
        const before = await ohlc.innerText();
        await waitLive(page, 'live');
        await page.waitForFunction(
          (text) => (document.querySelector('.chart-legend .legend-ohlc') as HTMLElement | null)?.innerText !== text,
          before,
          { timeout: 20_000 },
        );
      });
      await ctx.screenshot('live');
    }
    await ctx.step('a reload keeps the list and the chart on 7h', async () => {
      await page.waitForTimeout(800); // the saved preferences are written after a short delay
      await page.reload();
      await title('7h').waitFor();
      if ((await currentTimeframe(page)) !== '7h') throw new Error('the chart did not stay on 7h');
    });
    await ctx.screenshot('reloaded');
    await ctx.step('remove 7h: the chart returns to the default timeframe', async () => {
      await (await openIntervals(page)).getByRole('button', { name: 'Remove 7h' }).click();
      await title('1h').waitFor();
      if ((await menu.locator('[data-interval="7h"]').count()) !== 0) throw new Error('7h is still in the grid');
      await page.keyboard.press('Escape');
      if ((await intervalBar(page).locator('[data-interval="7h"]').count()) !== 0) throw new Error('7h is still on the toolbar');
    });
    await ctx.screenshot('removed');
  },
};
