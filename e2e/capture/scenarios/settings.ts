import { openChartData, closeChartData } from '../topbar.ts';
import { openSettings, settingsDialog, settingsPage } from '../settings-dialog.ts';
import type { Scenario } from '../scenario.ts';

export const settings: Scenario = {
  name: 'settings',
  description: 'Settings in the profile menu opens the two-column dialog on Appearance (Manual and Release notes open in a new tab; Escape, the close button and a press outside close it; no page scrolls sideways; Keyboard shortcuts lists its groups); picking "Load all bars at once" saves the setting, reloads the chart and shows the Bars menu; the Charts page offers "Only finished bars (no repaint)", which is saved and still checked after reopening; the Performance page offers Server, saved and still checked after reopening',
  viewports: ['desktop', 'narrow'],
  async run(ctx) {
    const { page, viewport } = ctx;
    const narrow = viewport === 'narrow';
    const notes: string[] = [];
    const history = () => ctx.requests.filter((u) => u.includes('/api/history?'));
    await ctx.step('open app', () => page.goto('/'));
    await ctx.waitForChart();
    await ctx.step('switch to Binance (its history comes from /api/history)', async () => {
      if (narrow) await page.getByRole('button', { name: 'More', exact: true }).click();
      await page.getByLabel('Provider', { exact: true }).selectOption('binance');
      await page.locator('.chart-legend .legend-title', { hasText: 'Binance' }).waitFor();
      await page.locator('.chart-legend .legend-ohlc').waitFor();
      await page.waitForTimeout(800);
      if (narrow) await page.keyboard.press('Escape');
    });
    // Settings is in the profile menu at the right end of the top bar.
    const menu = page.getByRole('button', { name: 'Menu', exact: true });
    // waitFor visible only checks for a non-empty box, so check the button is on screen and the page has not scrolled sideways
    const inViewport = async (label: string) => {
      const r = await page.evaluate((el) => {
        const b = el!.getBoundingClientRect();
        const d = document.documentElement;
        return { left: b.left, right: b.right, top: b.top, bottom: b.bottom, w: window.innerWidth, h: window.innerHeight, sw: d.scrollWidth };
      }, await menu.elementHandle());
      const ok = r.left >= 0 && r.right <= r.w && r.top >= 0 && r.bottom <= r.h && r.sw <= r.w;
      notes.push(`Menu inside viewport at ${viewport} (${label}): ${ok} (right ${Math.round(r.right)} of ${r.w}, scrollWidth ${r.sw})`);
      if (!ok) throw new Error(`Menu not inside the viewport (${label}): ${JSON.stringify(r)}`);
    };
    await ctx.step('the Menu button is visible', async () => {
      await menu.waitFor({ state: 'visible' });
      await inViewport('topbar');
    });
    await ctx.screenshot('topbar');
    const dialog = settingsDialog(page);
    const closed = () => dialog.waitFor({ state: 'detached' });
    /** The open page fits: nothing scrolls sideways, in the document, the dialog or the page column. */
    const fits = async (name: string) => {
      const over = await dialog.evaluate((el) => {
        const body = el.querySelector<HTMLElement>('.settings-page-body:not([hidden])')!;
        const d = document.documentElement;
        return { document: d.scrollWidth - window.innerWidth, dialog: el.scrollWidth - el.clientWidth, page: body.scrollWidth - body.clientWidth };
      });
      const box = (await dialog.boundingBox())!;
      notes.push(`${name}: dialog ${Math.round(box.width)}x${Math.round(box.height)} at ${Math.round(box.x)},${Math.round(box.y)}; sideways overflow ${JSON.stringify(over)}`);
      if (Object.values(over).some((v) => v > 0)) throw new Error(`${name} scrolls sideways: ${JSON.stringify(over)}`);
    };
    await ctx.step('it opens on Appearance', async () => {
      await openSettings(page);
      notes.push(`page heading: ${(await dialog.locator('h2').innerText()).trim()}`);
      await dialog.getByRole('heading', { name: 'Mode', exact: true }).waitFor();
      const columns = await dialog.locator('.settings-tiles').first().evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length);
      notes.push(`Mode tiles columns: ${columns}`);
      if (columns !== (narrow ? 2 : 4)) throw new Error(`${columns} columns`);
      await fits('Appearance');
    });
    await ctx.screenshot('open');
    await ctx.step('the Help links open in a new tab', async () => {
      for (const name of ['Manual', 'Release notes']) {
        const link = dialog.getByRole('link', { name, exact: true });
        notes.push(`${name}: ${await link.getAttribute('href')} target ${await link.getAttribute('target')}`);
        if ((await link.getAttribute('target')) !== '_blank') throw new Error(`${name} does not open a new tab`);
      }
    });
    await ctx.step('a tile is focusable by keyboard, with a ring on the tile', async () => {
      await dialog.locator('input[name="mode"][value="dark"]').focus();
      await page.keyboard.press('Shift+Tab');
      await page.keyboard.press('Tab');
      const ring = await dialog.locator('input[name="mode"]:focus-visible ~ .settings-tile-art').evaluate((el) => getComputedStyle(el).outlineWidth);
      notes.push(`focused tile outline: ${ring}`);
      if (ring !== '2px') throw new Error(`focus ring ${ring}`);
    });
    await ctx.step('Escape closes it', async () => {
      await page.keyboard.press('Escape');
      await closed();
      notes.push('Escape closes the popup: true');
    });
    await ctx.step('a press outside closes it', async () => {
      await openSettings(page);
      await page.mouse.click(3, 3);
      await closed();
      notes.push('outside press closes the popup: true');
    });
    const before = history().length;
    await ctx.step('pick Load all bars at once', async () => {
      await openSettings(page, 'Charts');
      await dialog.getByLabel(/Load all bars at once/).check();
      await page.waitForTimeout(800);
      await fits('Charts');
      await ctx.screenshot('charts');
    });
    await ctx.step('close with the close button', async () => {
      await dialog.getByTitle('Close (Esc)').click();
      await dialog.waitFor({ state: 'detached' });
    });
    await ctx.step('the Bars menu is shown', async () => {
      await openChartData(page);
      await page.getByLabel('Number of bars', { exact: true }).waitFor({ state: 'visible' });
    });
    await ctx.step('the gear is still inside the viewport with the Bars menu', async () => {
      await closeChartData(page);
      await inViewport('with Bars menu');
      await openChartData(page);
    });
    await ctx.screenshot('all');
    await page.waitForTimeout(700);
    const saved = ((await ctx.settings.get('prefs.v1')) as { historyLoading?: string } | null)?.historyLoading;
    notes.push(`prefs.v1 historyLoading: ${saved}`, `new /api/history requests after the switch: ${history().length - before}`);
    await ctx.step('the choice is saved and the chart reloaded', async () => {
      if (saved !== 'all') throw new Error(`saved ${saved}`);
      if (history().length <= before) throw new Error('no new history request after the switch');
    });
    await ctx.step('Keyboard shortcuts lists the five groups', async () => {
      await page.keyboard.press('Escape');
      await openSettings(page, 'Keyboard shortcuts');
      const groups = await dialog.locator('h3').allInnerTexts();
      notes.push(`shortcut groups: ${groups.join(', ')}`);
      if (groups.join() !== 'General,Chart and drawings,Layouts,Help,Strategy maker') throw new Error(groups.join());
      await fits('Keyboard shortcuts');
    });
    await ctx.screenshot('shortcuts');
    await ctx.step('the Pine scripts card defaults to following the forming bar, and picking Only finished bars saves it', async () => {
      await settingsPage(page, 'Charts');
      await dialog.getByRole('heading', { name: 'Pine scripts' }).waitFor();
      if (!(await dialog.getByLabel(/Follow the forming bar/).isChecked())) throw new Error('forming is not checked');
      await dialog.getByLabel(/Only finished bars/).check();
      await page.waitForTimeout(300);
      await dialog.getByTitle('Close (Esc)').click();
      await closed();
      await openSettings(page, 'Charts');
      if (!(await dialog.getByLabel(/Only finished bars/).isChecked())) throw new Error('finished is not still checked after reopening');
      await dialog.getByLabel(/Only finished bars/).scrollIntoViewIfNeeded();
      await ctx.screenshot('pine-finished');
    });
    await ctx.step('the Heavy jobs card defaults to Browser, and picking Server saves it and is still checked after reopening', async () => {
      await settingsPage(page, 'Performance');
      await dialog.getByRole('heading', { name: 'Heavy jobs' }).waitFor();
      if (!(await dialog.getByLabel(/^Browser/).isChecked())) throw new Error('browser is not checked');
      await dialog.getByLabel(/^Server/).check();
      await page.waitForTimeout(300);
      await dialog.getByTitle('Close (Esc)').click();
      await closed();
      await openSettings(page, 'Performance');
      if (!(await dialog.getByLabel(/^Server/).isChecked())) throw new Error('server is not still checked after reopening');
      await fits('Performance');
      await ctx.screenshot('heavy-jobs-server');
    });
    await page.waitForTimeout(700);
    const savedJobs = ((await ctx.settings.get('prefs.v1')) as { jobPlace?: string } | null)?.jobPlace;
    notes.push(`prefs.v1 jobPlace: ${savedJobs}`);
    if (savedJobs !== 'server') throw new Error(`jobPlace saved ${savedJobs}`);
    const savedPine = ((await ctx.settings.get('prefs.v1')) as { pineHigherBars?: string } | null)?.pineHigherBars;
    notes.push(`prefs.v1 pineHigherBars: ${savedPine}`);
    if (savedPine !== 'finished') throw new Error(`pineHigherBars saved ${savedPine}`);
    await ctx.writeText('checks', [...notes, ''].join('\n'));
  },
};
