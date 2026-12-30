import type { Page } from 'playwright';
import type { Scenario } from '../scenario.ts';
import { currentTimeframe, intervalBar, intervalMenu, openIntervals } from '../topbar.ts';

/** Pixels of the Tape pane in a strong colour: the prints, the bars and the volume, never the ground, grid or text. */
const colouredPixels = (page: Page): Promise<number> =>
  page.locator('.tape-container table tr:first-child td:nth-child(2)').evaluate((pane) => {
    let n = 0;
    for (const canvas of pane.querySelectorAll('canvas')) {
      if (canvas.width === 0 || canvas.height === 0) continue;
      const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] > 40 && Math.max(data[i], data[i + 1], data[i + 2]) - Math.min(data[i], data[i + 1], data[i + 2]) > 60) n++;
      }
    }
    return n;
  });

export const orderFlowTape: Scenario = {
  name: 'order-flow-tape',
  description:
    'Tape on a 1-hour BTC chart, fed by the fake Binance, with the side panel closed: the toggle and gear, Tape on with one-second bars, prints and the order book parts and the Orderbook panel opening (wide screens), the settings popover and a help mark, each order book part switched off, Microstructure mode and its sensitivity zoomed in and out, the Sphere, Comet and Sizes print styles, the pixels the prints add, Tape off back on the same chart, turned on again from the interval picker, and no toggle on the demo symbol',
  viewports: ['desktop', 'narrow'],
  video: true,
  async run(ctx) {
    const { page, viewport } = ctx;
    const narrow = viewport === 'narrow';
    const toggle = page.locator('.topbar .tape-toggle');
    const gear = page.locator('.topbar .tape-gear');
    const sheet = page.getByRole('dialog', { name: 'Tape settings' });
    const view = page.locator('.tape-view');
    const inViewport = async (selector: string) => {
      const box = await page.locator(selector).first().boundingBox();
      const size = page.viewportSize()!;
      if (!box || box.x < 0 || box.y < 0 || box.x + box.width > size.width || box.y + box.height > size.height) throw new Error(`${selector} is off screen`);
    };

    await ctx.step('open a 1-hour BTC chart', async () => {
      // Leave the page before seeding: what it still has to save would overwrite the seed.
      await page.goto('about:blank');
      await ctx.settings.put('prefs.v1', { providerId: 'binance', symbol: 'BTCUSDT', timeframe: '1h', sidePanelCollapsed: true });
      await page.goto('/');
      await page.locator('.chart-container canvas').first().waitFor({ state: 'visible' });
      await page.locator('.chart-legend .legend-title', { hasText: '· 1h' }).waitFor();
      await page.locator('.chart-container[data-switching]').waitFor({ state: 'detached' });
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      const row = (await page.locator('.topbar-scroll').boundingBox())!;
      // A phone's row scrolls: the interval and caret stay on screen, Tape a swipe further.
      for (const selector of narrow ? ['.ip-caret'] : ['.ip-caret', '.tape-toggle', '.tape-gear']) {
        const box = await page.locator(`.topbar ${selector}`).boundingBox();
        if (!box || box.x < row.x || box.x + box.width > row.x + row.width) throw new Error(`${selector} is cut off the toolbar row`);
      }
    });
    await ctx.screenshot('off');

    await ctx.step('Tape on: one-second bars and prints arrive', async () => {
      await toggle.click();
      await view.waitFor();
      if ((await toggle.getAttribute('aria-pressed')) !== 'true') throw new Error('the toggle is not pressed');
      if ((await intervalBar(page).locator('.ip-quick[aria-pressed="true"]').count()) > 0) throw new Error('a favourite is pressed while Tape is on');
      await view.locator('.legend-title', { hasText: '· 1s' }).waitFor();
      await view.locator('.tape-note').waitFor({ state: 'detached' });
      await page.mouse.move(0, 0);
      await page.waitForTimeout(narrow ? 12_000 : 25_000);
      if (await page.locator('.chart-container').first().isVisible()) throw new Error('the chart shows through Tape');
      const dom = page.locator('#sidebar .dom-panel, #sidebar canvas').first();
      // A phone's side panel is a drawer, which Tape leaves shut.
      if (narrow) {
        if (await dom.isVisible()) throw new Error('the Orderbook panel opened on a narrow screen');
      } else await dom.waitFor({ state: 'visible' });
    });
    await ctx.screenshot('on');

    await ctx.step('the settings popover', async () => {
      await gear.click();
      await sheet.waitFor();
      await inViewport('.tape-menu');
    });
    await ctx.screenshot('settings');

    await ctx.step('a help mark, by keyboard, leaves the settings open', async () => {
      const help = sheet.getByRole('button', { name: 'Help: Delta and pull/stack slivers' });
      await help.focus();
      await page.keyboard.press('Enter');
      const tip = page.getByRole('dialog', { name: 'Delta and pull/stack slivers' });
      await tip.waitFor();
      await tip.locator('p').click();
      if (!(await sheet.isVisible())) throw new Error('a press in the help closed the settings');
      await ctx.screenshot('help');
      await page.keyboard.press('Escape');
      await tip.waitFor({ state: 'detached' });
      if (!(await sheet.isVisible())) throw new Error('Escape closed the settings with the help');
    });

    for (const [name, slug] of [
      ['Bid/ask lines', 'no-bid-ask'],
      ['Live edge strip', 'no-edge-strip'],
      ['Depth curves', 'no-depth-curves'],
      ['Delta and pull/stack slivers', 'no-slivers'],
    ] as const) {
      await ctx.step(`without ${name}`, async () => {
        if ((await sheet.count()) === 0) await gear.click();
        await sheet.getByRole('switch', { name }).click();
        await page.keyboard.press('Escape');
        await sheet.waitFor({ state: 'detached' });
        await page.mouse.move(0, 0);
        await page.waitForTimeout(1000);
        await ctx.screenshot(slug);
        await gear.click();
        await sheet.getByRole('switch', { name }).click();
      });
    }

    await ctx.step('the prints are drawn: without them, fewer coloured pixels', async () => {
      await sheet.getByRole('switch', { name: 'Candles' }).click();
      await sheet.getByRole('switch', { name: 'Size labels' }).click();
      // The order book parts change with the book: off, so that only the prints differ.
      for (const name of ['Live edge strip', 'Depth curves', 'Delta and pull/stack slivers']) await sheet.getByRole('switch', { name }).click();
      await page.waitForTimeout(500);
      const withPrints = await colouredPixels(page);
      await sheet.getByLabel('Min print size').fill('1000000');
      await page.waitForTimeout(500);
      const without = await colouredPixels(page);
      if (withPrints - without < 500) throw new Error(`the prints add only ${withPrints - without} pixels (${withPrints} with, ${without} without)`);
      await sheet.getByRole('button', { name: 'Reset all' }).click();
    });

    await ctx.step('Microstructure mode on, not zoomed in yet', async () => {
      if ((await sheet.count()) === 0) await gear.click();
      await sheet.getByRole('switch', { name: 'Microstructure mode' }).click();
      await sheet.getByText('Zoom in until microstructure engages').waitFor();
      await sheet.getByLabel('Microstructure sensitivity').scrollIntoViewIfNeeded();
    });
    await ctx.screenshot('micro-settings');

    const tag = view.locator('.tape-micro-tag');
    await ctx.step('zoomed in: fractions of a second and the time to the millisecond', async () => {
      await page.keyboard.press('Escape');
      await sheet.waitFor({ state: 'detached' });
      const box = (await page.locator('.tape-container').boundingBox())!;
      // Toward the newest prints, which stay under the pointer as the chart zooms about it.
      const x = box.x + box.width * 0.6;
      const y = box.y + box.height * 0.45;
      await page.mouse.move(x, y);
      for (let i = 0; i < 80 && (await tag.count()) === 0; i++) {
        await page.mouse.wheel(0, -120);
        await page.waitForTimeout(50);
      }
      await tag.waitFor({ timeout: 2000 });
      // Further in, so that the steps within a second show.
      for (let i = 0; i < 9; i++) {
        await page.mouse.wheel(0, -120);
        await page.waitForTimeout(50);
      }
      await page.mouse.move(x + 7, y);
      await view.locator('.tape-time', { hasText: /\d\d:\d\d:\d\d\.\d{3}$/ }).waitFor();
    });
    await ctx.screenshot('micro');

    await ctx.step('the sensitivity at Low: engaged no longer', async () => {
      await gear.click();
      await sheet.getByText('Engaged at this zoom').waitFor();
      // Home is the slider's low end.
      await sheet.getByLabel('Microstructure sensitivity').press('Home');
      await tag.waitFor({ state: 'detached' });
      await sheet.getByText('Zoom in until microstructure engages').waitFor();
      await sheet.getByRole('button', { name: 'Reset all' }).click();
      await sheet.getByText('Turn on Microstructure mode to use').waitFor();
      // The zoom goes back to the speed's own width for the steps after.
      await sheet.getByRole('radio', { name: 'Fast' }).click();
      await sheet.getByRole('radio', { name: 'Normal' }).click();
    });

    const styles = narrow ? (['Sizes'] as const) : (['Sphere', 'Comet', 'Sizes'] as const);
    for (const style of styles) {
      await ctx.step(`the ${style} print style`, async () => {
        if ((await sheet.count()) === 0) await gear.click();
        await sheet.getByRole('radio', { name: style }).click();
        if (style === 'Sizes') await sheet.getByRole('radio', { name: 'Fast' }).click();
        await page.keyboard.press('Escape');
        await sheet.waitFor({ state: 'detached' });
        await page.mouse.move(0, 0);
        await page.waitForTimeout(1500);
      });
      await ctx.screenshot(style.toLowerCase());
    }

    await ctx.step('Tape off: the hourly chart as it was', async () => {
      await toggle.click();
      await view.waitFor({ state: 'detached' });
      await page.locator('.chart-legend .legend-title', { hasText: '· 1h' }).waitFor();
      if ((await currentTimeframe(page)) !== '1h') throw new Error('1h is not pressed again');
    });
    await ctx.screenshot('back');

    await ctx.step('the interval picker turns it on, and its own interval off', async () => {
      await openIntervals(page);
      await intervalMenu(page).getByRole('button', { name: 'Tape', exact: true }).click();
      await intervalMenu(page).waitFor({ state: 'detached' });
      await view.waitFor();
      await openIntervals(page);
      await intervalMenu(page).locator('[data-interval="1h"]').first().click();
      await view.waitFor({ state: 'detached' });
    });

    await ctx.step('a market without order flow has no toggle', async () => {
      await toggle.click();
      await view.waitFor();
      if (narrow) await page.getByRole('button', { name: 'More', exact: true }).click();
      const select = narrow ? page.getByRole('dialog', { name: 'More' }).locator('select').first() : page.getByLabel('Provider', { exact: true });
      await select.selectOption('demo');
      if (narrow) await page.keyboard.press('Escape');
      await view.waitFor({ state: 'detached' });
      await toggle.waitFor({ state: 'detached' });
      await page.locator('.chart-container[data-switching]').waitFor({ state: 'detached' });
    });
    await ctx.screenshot('unavailable');
  },
};
