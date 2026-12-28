import type { Page } from 'playwright';
import { CHART_PALETTES, type PaletteColors } from '../../../client/src/lib/chartPalettes.ts';
import { PALETTE_IDS, type ModeId, type PaletteId } from '../../../shared/themes.ts';
import type { Scenario } from '../scenario.ts';
import { showSideSection } from '../side-panel.ts';
import { groundPixel } from './theme.ts';

const MODES = [
  { id: 'dark', label: /^Dark/, ground: '#121214' },
  { id: 'gray', label: /^Gray/, ground: '#1a1c21' },
  { id: 'light', label: /^Light/, ground: '#ffffff' },
  { id: 'cream', label: /^Cream/, ground: '#fdf6e3' },
] as const;

/** Cream shows all eight (stills 0408 to 0510); then the other modes' stills (0518, 0812, 1218, 0034). */
const PALETTE_SHOTS: { palette: PaletteId; mode: ModeId }[] = [
  ...PALETTE_IDS.map((palette) => ({ palette, mode: 'cream' as const })),
  { palette: 'quartz', mode: 'light' },
  { palette: 'quartz', mode: 'gray' },
  { palette: 'sourgum', mode: 'dark' },
  { palette: 'terracotta', mode: 'dark' },
];

/** What the canvas shows where `colour` (`#rrggbb` or `rgba(r,g,b,a)`) is painted over `ground`. */
function painted(colour: string, ground: string): number[] {
  const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  if (colour.startsWith('#')) return rgb(colour);
  const [r, g, b, a] = colour.slice(5, -1).split(',').map(Number);
  return rgb(ground).map((v, i) => Math.round(v * (1 - a) + [r, g, b][i] * a));
}

/** How many pixels of the biggest chart canvas have each of the palette's candle body and volume bar colours. */
async function paintedPixels(page: Page, colors: PaletteColors, ground: string) {
  const wanted = [colors.up, colors.down, colors.volumeUp, colors.volumeDown].map((c) => painted(c, ground));
  const [up, down, volumeUp, volumeDown] = await page.evaluate((targets) => {
    let best: HTMLCanvasElement | null = null;
    for (const c of document.querySelectorAll<HTMLCanvasElement>('.chart-container canvas')) {
      if (!best || c.width * c.height > best.width * best.height) best = c;
    }
    const ctx = best?.getContext('2d');
    if (!best || !ctx) throw new Error('no chart canvas');
    const d = ctx.getImageData(0, 0, best.width, best.height).data;
    const counts = targets.map(() => 0);
    for (let i = 0; i < d.length; i += 4) {
      targets.forEach((t, k) => {
        // Bodies are opaque and exact; a blended volume bar may round one step either way.
        const slack = k < 2 ? 0 : 2;
        if (Math.abs(d[i] - t[0]) <= slack && Math.abs(d[i + 1] - t[1]) <= slack && Math.abs(d[i + 2] - t[2]) <= slack) counts[k]++;
      });
    }
    return counts;
  }, wanted);
  return { up, down, volumeUp, volumeDown };
}

export const appearance: Scenario = {
  name: 'appearance',
  description:
    'Settings > Appearance > Mode: each of Dark, Gray, Light and Cream is picked in turn without a reload; the chart ground pixel must be the mode\'s, and the Settings popup, the chart (with a hovered crosshair, a measure and the watchlist) and the Pine editor are captured; then Settings > Appearance > Chart colors picks each of the eight palettes in Cream, Quartz in Light and Gray, and Sourgum and Terracotta in Dark, without a reload, and the candle bodies and volume bars must take each one\'s colours; all for comparison with the stills of docs/spikes/openmarket-video',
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
    await ctx.step('mark the page, to see that no palette pick reloads it', () => page.evaluate(() => { (window as { notReloaded?: boolean }).notReloaded = true; }));
    for (const { palette, mode } of PALETTE_SHOTS) {
      const ground = MODES.find((m) => m.id === mode)!.ground;
      const colors = CHART_PALETTES[palette][mode];
      await ctx.step(`${mode}: pick ${palette}`, async () => {
        await page.getByRole('button', { name: 'Menu', exact: true }).click();
        await page.getByRole('button', { name: /Settings/ }).first().click();
        await dialog.getByLabel(MODES.find((m) => m.id === mode)!.label).check();
        await dialog.locator(`input[name="palette"][value="${palette}"]`).check();
        await page.waitForFunction((p) => document.documentElement.getAttribute('data-palette') === p, palette);
      });
      if (palette === 'terracotta' && mode === 'dark') {
        await dialog.locator('input[name="palette"][value="quartz"]').scrollIntoViewIfNeeded();
        await ctx.screenshot('chart-colors-settings');
      }
      await ctx.step(`${mode}: the candles and volume bars took ${palette}`, async () => {
        await page.keyboard.press('Escape');
        await dialog.waitFor({ state: 'detached' });
        await page.waitForTimeout(600);
        const seen = await paintedPixels(page, colors, ground);
        const missing = Object.entries(seen).filter(([, n]) => n < 40);
        if (missing.length) throw new Error(`${palette} in ${mode}: ${JSON.stringify(seen)}`);
        if (!(await page.evaluate(() => (window as { notReloaded?: boolean }).notReloaded))) throw new Error('the page reloaded');
      });
      await ctx.screenshot(`${mode}-${palette}`);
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
