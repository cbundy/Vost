import type { Locator } from 'playwright';
import { currentTimeframe, intervalBar, intervalMenu, openIntervals, waitLive } from '../topbar.ts';
import type { Scenario } from '../scenario.ts';

export const intervalPicker: Scenario = {
  name: 'interval-picker',
  description:
    'Coinbase on the fake upstream: favourite intervals on the toolbar, the grid in dark and light with its disabled cells and Tape live (disabled on the demo symbol), a star toggled and kept across a reload, the type-to-set form (1m, and a refused range entry) and the list from the legend chip, which keeps its node while live prices redraw the legend',
  viewports: ['desktop', 'narrow'],
  async run(ctx) {
    const { page } = ctx;
    const narrow = ctx.viewport === 'narrow';
    const title = (tf: string) => page.locator('.chart-legend .legend-title', { hasText: `Coinbase · COINBASE:BTC-USD · ${tf}` });
    const menu = intervalMenu(page);
    const list = page.getByRole('dialog', { name: 'Interval list' });
    const chip = page.locator('.chart-legend .legend-interval').first();
    const quickButtons = () => intervalBar(page).locator('.ip-quick').allTextContents();
    const expectQuick = async (expected: string) => {
      const got = (await quickButtons()).join(' ');
      if (got !== expected) throw new Error(`the toolbar shows "${got}", expected "${expected}"`);
    };
    const inViewport = async (of: Locator, what: string) => {
      const over = await of.evaluate((el) => {
        const box = el.getBoundingClientRect();
        return el.scrollWidth > el.clientWidth || box.left < 0 || box.right > window.innerWidth || box.bottom > window.innerHeight;
      });
      if (over) throw new Error(`${what} overflows the viewport`);
    };
    // A native tooltip does not render in a headless screenshot: draw the cell's title beside it.
    const showTooltip = async (cell: Locator) => {
      await cell.hover();
      await cell.evaluate((el) => {
        const box = el.getBoundingClientRect();
        const tip = document.createElement('div');
        tip.id = 'capture-tooltip';
        tip.textContent = (el as HTMLElement).title;
        tip.style.cssText = `position:fixed;z-index:1000;left:${Math.min(box.left, window.innerWidth - 230)}px;top:${box.bottom + 4}px;width:220px;background:#fff;color:#111;border:1px solid #888;border-radius:4px;padding:4px 8px;font:12px sans-serif`;
        document.body.appendChild(tip);
      });
    };
    const hideTooltip = () => page.evaluate(() => document.getElementById('capture-tooltip')?.remove());

    await ctx.step('open app', () => page.goto('/'));
    await ctx.waitForChart();
    await ctx.step('switch to Coinbase', async () => {
      if (narrow) await page.getByRole('button', { name: 'More', exact: true }).click();
      const select = narrow ? page.getByRole('dialog', { name: 'More' }).locator('select').first() : page.locator('.topbar select').first();
      await select.selectOption('coinbase');
      await title('1h').waitFor();
      if (narrow) await page.keyboard.press('Escape');
    });
    await ctx.step('the toolbar has the default favourites, the current interval pressed', async () => {
      await expectQuick('1m 1h');
      if ((await currentTimeframe(page)) !== '1h') throw new Error('1h is not pressed');
    });
    await ctx.step(narrow ? 'the phone toolbar shows the current interval and the caret, both on screen' : 'the toolbar shows every favourite', async () => {
      const shown = await intervalBar(page).locator('.ip-quick').filter({ visible: true }).allTextContents();
      if (shown.join(' ') !== (narrow ? '1h' : '1m 1h')) throw new Error(`the toolbar shows ${shown.join(' ')}`);
      const caret = await intervalBar(page).getByRole('button', { name: 'All intervals' }).boundingBox();
      const row = await page.locator('.topbar-scroll').boundingBox();
      if (!caret || !row || caret.x + caret.width > row.x + row.width) throw new Error('the caret is cut off the toolbar row');
    });
    await ctx.screenshot('toolbar');

    await ctx.step('the grid: what cannot be served is disabled and says why', async () => {
      await openIntervals(page);
      await inViewport(menu, 'the grid');
      const reason = async (name: string) => {
        const cell = menu.getByRole('button', { name, exact: true });
        if ((await cell.getAttribute('aria-disabled')) !== 'true') throw new Error(`${name} is enabled`);
        return cell.getAttribute('title');
      };
      for (const [name, expected] of [
        ['5s', 'Seconds bars need trade data Vost does not load yet.'],
        ['100R', 'Range bars are not available yet.'],
        ['100T', 'Tick bars need trade data Vost does not load yet.'],
      ]) {
        const got = await reason(name);
        if (got !== expected) throw new Error(`${name} says "${got}"`);
      }
      // Coinbase has order flow, so Tape is live.
      if ((await menu.getByRole('button', { name: 'Tape', exact: true }).getAttribute('aria-disabled')) === 'true') throw new Error('Tape is disabled');
    });
    await ctx.screenshot('grid');
    await ctx.step('a disabled cell shows its reason', () => showTooltip(menu.getByRole('button', { name: '1T', exact: true })));
    await ctx.screenshot('tooltip');
    await hideTooltip();

    await ctx.step('a star adds 4h to the toolbar', async () => {
      await menu.getByRole('button', { name: '4h', exact: true }).hover();
      await menu.getByRole('button', { name: 'Favourite 4h' }).click();
      await expectQuick('1m 1h 4h');
      await menu.getByRole('button', { name: '2m', exact: true }).hover();
    });
    await ctx.screenshot('starred');

    await ctx.step('picking a cell that was never added sets it and closes the grid', async () => {
      await menu.getByRole('button', { name: '2h', exact: true }).click();
      await menu.waitFor({ state: 'detached' });
      await title('2h').waitFor();
      await expectQuick('1m 1h 2h 4h');
    });
    await ctx.step('a click outside and Escape close the grid', async () => {
      await openIntervals(page);
      await page.keyboard.press('Escape');
      await menu.waitFor({ state: 'detached' });
      await openIntervals(page);
      await page.mouse.click(page.viewportSize()!.width - 5, page.viewportSize()!.height / 2);
      await menu.waitFor({ state: 'detached' });
    });

    await ctx.step('typing a digit in the open grid starts the form; m reads as 1 minute', async () => {
      await openIntervals(page);
      await page.keyboard.press('1');
      await page.keyboard.press('m');
      await menu.getByRole('status').getByText("1m - Coinbase's own interval").waitFor();
      await inViewport(menu, 'the form');
    });
    await ctx.screenshot('type-minute');
    await ctx.step('125R is refused', async () => {
      await page.keyboard.press('2');
      await page.keyboard.press('5');
      await page.keyboard.press('r');
      await menu.getByRole('status').getByText('Range bars are not available yet.').waitFor();
      // The longest number the field takes still shows whole, and the form keeps its width.
      for (const extra of ['', '14', '']) {
        await page.keyboard.type(extra);
        const cut = await menu.getByLabel('Interval length').evaluate((el) => el.scrollWidth > el.clientWidth);
        if (cut) throw new Error('the typed number is cut off');
        await inViewport(menu, 'the form');
      }
      await page.keyboard.press('Backspace');
      await page.keyboard.press('Backspace');
    });
    await ctx.screenshot('type-range');
    await ctx.step('< Sizes returns to the grid; 125m is set and saved', async () => {
      await menu.getByRole('button', { name: 'Sizes' }).click();
      await menu.getByRole('button', { name: 'Custom' }).click();
      await page.keyboard.type('125m');
      await menu.getByRole('button', { name: 'Use 125m' }).click();
      await title('125m').waitFor();
      const caret = await intervalBar(page).getByRole('button', { name: 'All intervals' }).boundingBox();
      const row = await page.locator('.topbar-scroll').boundingBox();
      if (!caret || !row || caret.x + caret.width > row.x + row.width) throw new Error('with 125m the caret is cut off the toolbar row');
      await openIntervals(page);
      const saved = await menu.locator('.ip-saved .ip-value').allTextContents();
      if (saved.join() !== '125m*') throw new Error(`the Saved line shows ${saved}`);
    });
    await ctx.screenshot('saved');
    await page.keyboard.press('Escape');

    await ctx.step('the legend chip opens the list', async () => {
      await chip.click();
      await list.waitFor();
      await inViewport(list, 'the list').catch((err: Error) => {
        // The list scrolls inside itself: only its box must fit.
        if (!narrow) throw err;
      });
      const current = await list.locator('[aria-current="true"]').textContent();
      if (!current?.startsWith('125 minutes')) throw new Error(`the list highlights ${current}`);
    });
    await ctx.screenshot('list');
    await ctx.step('picking from the list sets the interval', async () => {
      await list.getByRole('button', { name: '1 hour', exact: true }).click();
      await list.waitFor({ state: 'detached' });
      await title('1h').waitFor();
    });
    await ctx.step('a saved interval is removed from the list', async () => {
      await chip.click();
      await list.getByRole('button', { name: 'Remove 125m' }).click();
      if ((await list.getByRole('button', { name: /125 minutes/ }).count()) !== 0) throw new Error('125m is still listed');
      await page.keyboard.press('Escape');
      await list.waitFor({ state: 'detached' });
    });
    await ctx.step('live prices redraw the legend and the chip stays the same node', async () => {
      await waitLive(page, 'live').catch((err: Error) => {
        if (!narrow) throw err; // the Live dot is in the closed More menu
      });
      await page.mouse.move(1, 1); // over the chart the legend holds the bar under the pointer
      await chip.evaluate((el) => Object.assign(el, { captureMark: true }));
      const before = await page.locator('.chart-legend .legend-ohlc').innerText();
      await page.waitForFunction((text) => (document.querySelector('.chart-legend .legend-ohlc') as HTMLElement).innerText !== text, before, { timeout: 20_000 });
      if (!(await chip.evaluate((el) => 'captureMark' in el))) throw new Error('the chip was replaced');
    });

    await ctx.step('favourites are kept across a reload, and the light mode', async () => {
      const prefs = (await ctx.settings.get('prefs.v1')) as Record<string, unknown>;
      await page.waitForTimeout(800); // the saved preferences are written after a short delay
      await ctx.settings.put('prefs.v1', { ...prefs, ...((await ctx.settings.get('prefs.v1')) as object), mode: 'light' });
      await page.reload();
      await title('1h').waitFor();
      await expectQuick('1m 1h 4h');
    });
    await ctx.screenshot('toolbar-light');
    await ctx.step('the grid in light mode', () => openIntervals(page));
    await ctx.screenshot('grid-light');
    await ctx.step('the form in light mode', async () => {
      await page.keyboard.press('1');
      await page.keyboard.press('m');
    });
    await ctx.screenshot('type-light');
    await page.keyboard.press('Escape');
    await ctx.step('the list in light mode', () => chip.click());
    await ctx.screenshot('list-light');

    await ctx.step('on the demo symbol Tape is disabled and says why', async () => {
      await page.keyboard.press('Escape');
      await list.waitFor({ state: 'detached' });
      if (narrow) await page.getByRole('button', { name: 'More', exact: true }).click();
      const select = narrow ? page.getByRole('dialog', { name: 'More' }).locator('select').first() : page.locator('.topbar select').first();
      await select.selectOption('demo');
      if (narrow) await page.keyboard.press('Escape');
      await page.locator('.chart-legend .legend-title', { hasText: 'DEMO' }).waitFor();
      await openIntervals(page);
      const tape = menu.getByRole('button', { name: 'Tape', exact: true });
      const got = [await tape.getAttribute('aria-disabled'), await tape.getAttribute('title')];
      if (got.join() !== 'true,No order flow for this market') throw new Error(`Tape on the demo symbol: ${got}`);
    });
  },
};
