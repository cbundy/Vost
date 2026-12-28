import type { Scenario } from '../scenario.ts';
import { showSideSection } from '../side-panel.ts';
import { groundPixel } from './theme.ts';

const MODES = [
  { id: 'dark', label: /^Dark/, ground: '#121214' },
  { id: 'gray', label: /^Gray/, ground: '#1a1c21' },
  { id: 'light', label: /^Light/, ground: '#ffffff' },
  { id: 'cream', label: /^Cream/, ground: '#fdf6e3' },
] as const;

export const appearance: Scenario = {
  name: 'appearance',
  description:
    'Settings > Appearance > Mode: each of Dark, Gray, Light and Cream is picked in turn without a reload; the chart ground pixel must be the mode\'s, and the Settings popup, the chart (with a hovered crosshair, a measure and the watchlist) and the Pine editor are captured, for comparison with the stills of docs/spikes/openmarket-video',
  viewports: ['desktop'],
  async run(ctx) {
    const { page } = ctx;
    const dialog = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: 'Settings' }) });
    await ctx.step('open app', () => page.goto('/'));
    await ctx.waitForChart();
    await ctx.step('open the watchlist', () => showSideSection(page, 'Watchlist', false));
    for (const mode of MODES) {
      await ctx.step(`${mode.id}: pick the mode`, async () => {
        await page.getByRole('button', { name: 'Menu', exact: true }).click();
        await page.getByRole('button', { name: /Settings/ }).first().click();
        await dialog.getByLabel(mode.label).check();
        await page.waitForFunction((m) => document.documentElement.getAttribute('data-mode') === m, mode.id);
      });
      await ctx.screenshot(`${mode.id}-settings`);
      await ctx.step(`${mode.id}: the chart repainted`, async () => {
        await page.keyboard.press('Escape');
        await dialog.waitFor({ state: 'detached' });
        await page.waitForTimeout(600);
        const ground = await groundPixel(page);
        if (ground !== mode.ground) throw new Error(`chart ground ${ground}, not ${mode.ground}`);
        const b = await page.locator('.chart-container').first().boundingBox();
        if (!b) throw new Error('no chart box');
        // A measure's label box is painted on the canvas in the mode's inks.
        await page.getByRole('toolbar', { name: 'Drawing tools' }).getByRole('button', { name: 'Open Forecasting and measurers tools', exact: true }).click();
        await page.getByRole('menuitemradio', { name: 'Measure', exact: true }).click();
        await page.mouse.click(b.x + b.width * 0.3, b.y + b.height * 0.6);
        await page.mouse.click(b.x + b.width * 0.55, b.y + b.height * 0.35);
        await page.waitForTimeout(400);
      });
      await ctx.screenshot(`${mode.id}-chart`);
      await ctx.step(`${mode.id}: clear the measure`, () => page.keyboard.press('Escape'));
    }
    await ctx.step('open the Pine editor', async () => {
      await showSideSection(page, 'Indicators', false);
      await page.locator('#add-indicator-select').selectOption('pine');
      await page.locator('.pine-pane .pine-editor .cm-content').waitFor();
    });
    for (const mode of MODES) {
      await ctx.step(`${mode.id}: the Pine editor`, async () => {
        await page.getByRole('button', { name: 'Menu', exact: true }).click();
        await page.getByRole('button', { name: /Settings/ }).first().click();
        await dialog.getByLabel(mode.label).check();
        await page.keyboard.press('Escape');
        await dialog.waitFor({ state: 'detached' });
        await page.waitForTimeout(600);
      });
      await ctx.screenshot(`${mode.id}-pine`);
    }
  },
};
