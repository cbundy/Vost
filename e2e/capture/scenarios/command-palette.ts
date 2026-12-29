import type { Scenario } from '../scenario.ts';
import { settingsDialog } from '../settings-dialog.ts';

export const commandPalette: Scenario = {
  name: 'command-palette',
  description: 'Ctrl+K and the top bar search box open the command palette: its empty view, a drawing tool picked from it, the countdown switched in place, a symbol opened from the market search, Settings opened on a page, the ask row, and Escape giving the focus back',
  viewports: ['desktop', 'narrow'],
  async run(ctx) {
    const { page } = ctx;
    const notes: string[] = [];
    const check = (label: string, ok: boolean, extra = ''): void => {
      notes.push(`${ok ? 'ok  ' : 'FAIL'} ${label}${extra ? ` (${extra})` : ''}`);
      if (!ok) throw new Error(`check failed: ${label} ${extra}`);
    };
    const dialog = page.getByRole('dialog', { name: 'Command palette' });
    const input = dialog.getByRole('combobox');
    const selected = dialog.locator('[role="option"][aria-selected="true"]');
    const box = page.getByRole('button', { name: 'Search or ask anything', exact: true });
    const cursor = () => page.locator('.chart-container').first().evaluate((el) => (el as HTMLElement).style.cursor);
    const open = async () => {
      await page.keyboard.press('Control+k');
      await dialog.waitFor();
    };
    const closed = () => dialog.waitFor({ state: 'detached' });
    const focused = (sel: string) => page.evaluate((q) => document.activeElement?.matches(q) ?? false, sel);
    const fits = async (label: string) => {
      const r = await dialog.evaluate((el) => {
        const b = el.getBoundingClientRect();
        return { left: b.left, right: b.right, bottom: b.bottom, w: innerWidth, h: innerHeight, sw: document.documentElement.scrollWidth };
      });
      check(`${label}: inside the viewport`, r.left >= 0 && r.right <= r.w && r.bottom <= r.h && r.sw <= r.w, JSON.stringify(r));
    };

    await ctx.step('open app', () => page.goto('/'));
    await ctx.waitForChart();
    await ctx.screenshot('topbar');

    await ctx.step('Ctrl+K opens the empty view with the input focused', async () => {
      await open();
      check('input focused', await focused('[role="combobox"]'));
      const heads = await dialog.locator('.palette-head').allTextContents();
      check('groups', heads.join() === 'Look at a market,Tools,Set and forget,Build your own,Learn', heads.join());
      await fits('empty view');
    });
    await ctx.screenshot('home');
    await ctx.step('Up wraps to the last row and Down back to the first', async () => {
      const first = await selected.textContent();
      await page.keyboard.press('ArrowUp');
      const last = await dialog.getByRole('option').last().getAttribute('id');
      check('last row', (await selected.getAttribute('id')) === last);
      await page.keyboard.press('ArrowDown');
      check('first row again', (await selected.textContent()) === first);
    });
    await ctx.step('drawing and layout keys do nothing while it is open', async () => {
      await page.keyboard.press('Alt+h');
      await page.keyboard.press('.');
      check('no tool armed', (await cursor()) !== 'crosshair');
      check('no layout list', (await page.getByRole('dialog').count()) === 1);
      await input.fill('');
    });
    await ctx.step('Ctrl+K closes it', async () => {
      await page.keyboard.press('Control+k');
      await closed();
    });

    await ctx.step('"line" ranks Trend line first', async () => {
      await open();
      await input.fill('line');
      check('Trend line first', (await selected.locator('.palette-label').textContent()) === 'Trend line');
    });
    await ctx.screenshot('tools');
    await ctx.step('Enter arms it on the chart', async () => {
      await page.keyboard.press('Enter');
      await closed();
      await page.waitForFunction(() => (document.querySelector('.chart-container') as HTMLElement).style.cursor === 'crosshair');
      check('crosshair cursor', true);
    });
    await ctx.screenshot('tool-armed');
    await page.keyboard.press('Escape');

    await ctx.step('a glyph tool opens its picker', async () => {
      await open();
      await input.fill('emojis');
      await page.keyboard.press('Enter');
      await closed();
      await page.locator('.glyph-picker[data-kind="emoji"]').waitFor();
      check('picker open', true);
      await page.keyboard.press('Escape');
    });

    await ctx.step('the countdown is switched in place', async () => {
      await open();
      await input.fill('countdown');
      const row = dialog.getByRole('option', { name: /Countdown to bar close/ });
      check('on', (await row.getAttribute('aria-checked')) === 'true');
      await page.keyboard.press('Enter');
      check('off, palette still open', (await row.getAttribute('aria-checked')) === 'false' && (await dialog.count()) === 1);
    });
    await ctx.screenshot('toggle-off');
    await ctx.step('and on again', async () => {
      await page.keyboard.press('Enter');
      check('on', (await dialog.getByRole('option', { name: /Countdown to bar close/ }).getAttribute('aria-checked')) === 'true');
    });
    await ctx.screenshot('toggle-on');
    await ctx.step('Escape closes it and the countdown shows on the chart', async () => {
      await page.keyboard.press('Escape');
      await closed();
    });
    await ctx.screenshot('countdown');

    await ctx.step('a symbol from the market search opens on the chart', async () => {
      await open();
      await input.fill('binance:ethusdt');
      await dialog.getByRole('option', { name: /BINANCE:ETHUSDT/ }).first().waitFor();
      await ctx.screenshot('market');
      await page.keyboard.press('Enter');
      await closed();
      await page.locator('.chart-legend .legend-title', { hasText: 'ETHUSDT' }).first().waitFor();
      check('ETHUSDT on the chart', true);
    });

    await ctx.step('the top bar box opens it, and a press outside closes it', async () => {
      await box.click();
      await dialog.waitFor();
      await page.mouse.click(4, 4);
      await closed();
      check('focus back on the box', await focused('.palette-box'));
    });

    await ctx.step('it opens from the symbol search and gives the focus back', async () => {
      await page.locator('.symbol-search input').click();
      await open();
      await page.keyboard.press('Escape');
      await closed();
      check('focus back in the symbol search', await focused('.symbol-search input'));
      await page.keyboard.press('Escape');
    });

    await ctx.step('Keyboard shortcuts opens Settings on that page', async () => {
      await open();
      await input.fill('keyboard');
      await page.keyboard.press('Enter');
      await closed();
      await settingsDialog(page).getByRole('heading', { name: 'General' }).waitFor();
      check('Settings on Keyboard shortcuts', true);
    });
    await ctx.screenshot('shortcuts');
    await page.keyboard.press('Escape');
    await settingsDialog(page).waitFor({ state: 'detached' });

    await ctx.step('it opens from the Pine editor and closes back into it', async () => {
      await open();
      await input.fill('pine editor');
      await page.keyboard.press('Enter');
      await closed();
      const pine = page.locator('.pine-pane');
      await pine.waitFor();
      await pine.getByRole('button', { name: 'Add Pine indicator' }).click();
      await pine.locator('.cm-content').click();
      await open();
      await page.keyboard.press('Escape');
      await closed();
      check('focus back in the editor', await focused('.cm-content'));
      await page.getByRole('button', { name: 'Pine Editor', exact: true }).click();
    });

    await ctx.step('unknown text offers only the assistant', async () => {
      await open();
      await input.fill('zzqqxx');
      await dialog.getByRole('option', { name: /Ask the assistant: zzqqxx/ }).waitFor({ timeout: 30_000 });
      check('one row', (await dialog.getByRole('option').count()) === 1);
    });
    await ctx.screenshot('ask');
    await ctx.step('Enter opens the assistant', async () => {
      await page.keyboard.press('Enter');
      await closed();
      await page.locator('.assistant').waitFor();
      await page.getByText('Looking for the model server').waitFor({ state: 'detached' });
      check('assistant shown', true);
    });
    await ctx.screenshot('assistant');
    await ctx.writeText('checks', [...notes, ''].join('\n'));
  },
};
