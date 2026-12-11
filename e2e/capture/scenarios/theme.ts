import type { Scenario } from '../scenario.ts';
import { showSideSection } from '../side-panel.ts';
import { setPineSource } from '../pine-editor.ts';

const SCRIPT = '//@version=6\nindicator("Theme check", overlay=true)\nplot(ta.sma(close, 20), "SMA 20", color=color.orange)\n';

export const theme: Scenario = {
  name: 'theme',
  description: 'Settings > Appearance > Theme: picking OpenMarket repaints the app, the chart text and the Pine editor at once and is kept after a reload; picking Classic repaints it back; the checks record the computed --bg, --accent, --font-ui and the body font, that the Vost Inter face loaded and that no request left the Vost server',
  viewports: ['desktop', 'narrow'],
  async run(ctx) {
    const { page, viewport } = ctx;
    const narrow = viewport === 'narrow';
    const notes: string[] = [];
    const dialog = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: 'Settings' }) });
    const gear = page.getByRole('button', { name: 'Settings', exact: true });
    const vars = () => page.evaluate(() => {
      const cs = getComputedStyle(document.documentElement);
      return {
        id: document.documentElement.getAttribute('data-theme'),
        bg: cs.getPropertyValue('--bg').trim(), accent: cs.getPropertyValue('--accent').trim(), onAccent: cs.getPropertyValue('--on-accent').trim(),
        mono: cs.getPropertyValue('--mono').trim(), body: getComputedStyle(document.body).fontFamily, bodyBg: getComputedStyle(document.body).backgroundColor,
        interLoaded: document.fonts.check('14px "Vost Inter"'), monoLoaded: document.fonts.check('14px "Vost Roboto Mono"'),
      };
    });
    const record = async (label: string, want: { id: string; bg: string; accent: string }) => {
      const v = await vars();
      notes.push(`${label}: ${JSON.stringify(v)}`);
      if (v.id !== want.id || v.bg !== want.bg || v.accent !== want.accent) throw new Error(`${label}: ${JSON.stringify(v)}`);
      return v;
    };
    const openSettings = async () => {
      await gear.click();
      await dialog.waitFor();
    };
    const closeSettings = async () => {
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'detached' });
    };

    await ctx.step('open app', () => page.goto('/'));
    await ctx.waitForChart();
    await ctx.step('Classic is the default', async () => {
      await record('default', { id: 'classic', bg: '#09090b', accent: '#3b82f6' });
      await openSettings();
      if (!(await dialog.getByLabel(/^Classic/).isChecked())) throw new Error('Classic is not checked');
    });
    await ctx.screenshot('classic-settings');
    await ctx.step('pick OpenMarket: the page repaints at once', async () => {
      await dialog.getByLabel(/^OpenMarket/).check();
      await page.waitForFunction(() => document.documentElement.getAttribute('data-theme') === 'openmarket');
      await page.evaluate(() => document.fonts.load('14px "Vost Inter"'));
      const v = await record('openmarket', { id: 'openmarket', bg: '#0f0f0f', accent: '#e0e0e0' });
      if (!v.body.includes('Vost Inter')) throw new Error(`body font ${v.body}`);
      if (!v.interLoaded) throw new Error('the Vost Inter face did not load');
    });
    await ctx.screenshot('openmarket-settings');
    await closeSettings();
    await ctx.screenshot('openmarket-chart');
    await ctx.step('the Pine editor follows the theme', async () => {
      await showSideSection(page, 'Indicators', narrow);
      await page.locator('#add-indicator-select').selectOption('pine');
      await page.locator('.pine-pane .pine-editor .cm-content').waitFor();
      await setPineSource(page, SCRIPT);
      await page.waitForTimeout(800);
      const mono = await page.evaluate(() => getComputedStyle(document.querySelector('.pine-editor .cm-content')!).fontFamily);
      notes.push(`pine editor font: ${mono}`);
      if (!mono.includes('Vost Roboto Mono')) throw new Error(`editor font ${mono}`);
    });
    await ctx.screenshot('openmarket-pine');
    await ctx.step('the choice is kept after a reload', async () => {
      await page.waitForTimeout(700);
      const saved = ((await ctx.settings.get('prefs.v1')) as { theme?: string } | null)?.theme;
      notes.push(`prefs.v1 theme: ${saved}`);
      if (saved !== 'openmarket') throw new Error(`saved ${saved}`);
      await page.reload();
      await ctx.waitForChart();
      await record('after reload', { id: 'openmarket', bg: '#0f0f0f', accent: '#e0e0e0' });
      await openSettings();
      if (!(await dialog.getByLabel(/^OpenMarket/).isChecked())) throw new Error('OpenMarket is not still checked');
    });
    await ctx.screenshot('openmarket-kept');
    await ctx.step('pick Classic: the page repaints back', async () => {
      await dialog.getByLabel(/^Classic/).check();
      await page.waitForFunction(() => document.documentElement.getAttribute('data-theme') === 'classic');
      await record('back to classic', { id: 'classic', bg: '#09090b', accent: '#3b82f6' });
    });
    await ctx.screenshot('classic-back');
    await closeSettings();
    const outside = ctx.requests.filter((u) => !u.startsWith('http://127.0.0.1') && !u.startsWith('http://localhost') && !u.startsWith('ws://127.0.0.1') && !u.startsWith('ws://localhost'));
    notes.push(`requests outside the Vost server: ${outside.length}`);
    if (outside.length) throw new Error(`outside requests: ${outside.join(', ')}`);
    await ctx.writeText('checks', [...notes, ''].join('\n'));
  },
};
