import type { Page } from 'playwright';
import type { Scenario } from '../scenario.ts';
import { showSideSection } from '../side-panel.ts';
import { setPineSource } from '../pine-editor.ts';
import { OM, expectStyle, readStyles } from '../theme-checks.ts';

/** The most common colour of the biggest chart canvas (its ground: the sample points are mostly clear of grid lines, candles and drawings), as `#rrggbb`. */
async function groundPixel(page: Page): Promise<string> {
  return page.evaluate(() => {
    let best: HTMLCanvasElement | null = null;
    for (const c of document.querySelectorAll<HTMLCanvasElement>('.chart-container canvas')) {
      if (!best || c.width * c.height > best.width * best.height) best = c;
    }
    const ctx = best?.getContext('2d');
    if (!best || !ctx) throw new Error('no chart canvas');
    const count = new Map<string, number>();
    for (let i = 1; i <= 24; i++) {
      for (let j = 1; j <= 24; j++) {
        const d = ctx.getImageData(Math.floor((best.width * i) / 25), Math.floor((best.height * j) / 25), 1, 1).data;
        const k = '#' + [d[0], d[1], d[2]].map((v) => v.toString(16).padStart(2, '0')).join('');
        count.set(k, (count.get(k) ?? 0) + 1);
      }
    }
    return [...count.entries()].sort((a, b) => b[1] - a[1])[0][0];
  });
}

const SCRIPT = '//@version=6\nindicator("Theme check", overlay=true)\nplot(ta.sma(close, 20), "SMA 20", color=color.orange)\n';

export const theme: Scenario = {
  name: 'theme',
  description: 'Settings > Appearance > Theme: picking OpenMarket repaints the app, the chart text and the Pine editor at once and is kept after a reload; picking Classic repaints it back; the checks record the computed --bg, --accent, --font-ui and the body font, that the Vost Inter face loaded and that no request left the Vost server; with OpenMarket the chart (with a trend line and a hovered crosshair) is read for its ground pixel #121214, the legend title and value colours and the Vost Barlow Semi Condensed face, and Classic reads #09090b again; with OpenMarket the left toolbar, a pop-out list and the favourites bar (desktop) or the drawing-tools button and its menu (phone) are measured against the reference',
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
    await ctx.step('the chart wears the OpenMarket colours and legend', async () => {
      // The demo chart already lists Volume and SMA 20; add a trend line and hover a candle for the crosshair.
      const settings = page.getByRole('button', { name: 'Settings', exact: true });
      await settings.click();
      await dialog.waitFor();
      const hl = dialog.getByLabel(/High and low price labels/);
      if (!(await hl.isChecked())) await hl.check();
      await closeSettings();
      const b = await page.locator('.chart-container').first().boundingBox();
      if (!b) throw new Error('no chart box');
      const lineUp = async () => {
        if (narrow) return;
        await page.getByRole('toolbar', { name: 'Drawing tools' }).getByRole('button', { name: 'Open Lines tools', exact: true }).click();
        await page.getByRole('menuitemradio', { name: 'Trend line', exact: true }).click();
        await page.mouse.move(b.x + b.width * 0.15, b.y + b.height * 0.7);
        await page.mouse.down();
        await page.mouse.move(b.x + b.width * 0.4, b.y + b.height * 0.5, { steps: 8 });
        await page.mouse.up();
        await page.keyboard.press('Escape');
      };
      await lineUp();
      await page.mouse.move(b.x + b.width * 0.55, b.y + b.height * 0.45, { steps: 6 });
      await page.waitForTimeout(500);
      await page.evaluate(() => document.fonts.load('12px "Vost Barlow Semi Condensed"', 'Ag'));
      const legend = await page.evaluate(() => {
        const color = (sel: string) => { const el = document.querySelector(sel); return el ? getComputedStyle(el).color : null; };
        const font = document.querySelector('.chart-legend .legend-title');
        return {
          title: color('.chart-legend .legend-title'), value: color('.chart-legend .legend-ohlc b'),
          family: font ? getComputedStyle(font).fontFamily : null, loaded: document.fonts.check('12px "Vost Barlow Semi Condensed"'),
        };
      });
      const ground = await groundPixel(page);
      notes.push(`openmarket chart ground ${ground}; legend ${JSON.stringify(legend)}`);
      if (ground !== '#121214') throw new Error(`chart ground ${ground}`);
      if (legend.title !== 'rgb(154, 154, 154)') throw new Error(`legend title ${legend.title}`);
      if (legend.value !== 'rgb(219, 219, 219)') throw new Error(`legend value ${legend.value}`);
      if (!legend.family?.includes('Vost Barlow Semi Condensed')) throw new Error(`legend font ${legend.family}`);
      if (!legend.loaded) throw new Error('the Vost Barlow Semi Condensed face did not load');
    });
    await ctx.screenshot('openmarket-chart-detail');
    await ctx.step('the Pine editor follows the theme', async () => {
      await showSideSection(page, 'Indicators', narrow);
      await page.locator('#add-indicator-select').selectOption('pine');
      await page.locator('.pine-pane .pine-editor .cm-content').waitFor();
      await setPineSource(page, SCRIPT);
      await page.waitForTimeout(800);
      const mono = await page.evaluate(() => getComputedStyle(document.querySelector('.pine-editor .cm-content')!).fontFamily);
      notes.push(`pine editor font: ${mono}`);
      if (!mono.includes('Vost Roboto Mono')) throw new Error(`editor font ${mono}`);
      await page.locator('.legend-row-entry b').first().waitFor();
      const entry = await page.evaluate(() => getComputedStyle(document.querySelector('.legend-row-entry b')!).color);
      notes.push(`indicator legend value colour: ${entry}`);
      if (entry !== 'rgb(219, 219, 219)') throw new Error(`indicator legend value ${entry}`);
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
    await ctx.step('OpenMarket dialog: surface, border, radius, shadow, a hovered button and a focused input', async () => {
      const modal = dialog;
      const m = await readStyles(modal);
      expectStyle(notes, 'dialog background', m.background, OM.dialogBg);
      expectStyle(notes, 'dialog border', m.border, Array(4).fill(OM.floatingBorder).join('|'));
      expectStyle(notes, 'dialog radius', m.radius, OM.radiusLg);
      expectStyle(notes, 'dialog shadow', m.shadow.split(') ')[0] + ') ' + m.shadow.split(') ')[1], OM.dialogShadow);
      const scrim = await page.locator('.modal-overlay').first().evaluate((el) => getComputedStyle(el).backgroundColor);
      expectStyle(notes, 'scrim', scrim, 'rgba(0, 0, 0, 0.5)');
      const close = dialog.locator('.modal-head button').first();
      await close.hover();
      await page.waitForTimeout(250);
      const c = await readStyles(close);
      expectStyle(notes, 'close button hover wash', c.background, OM.hover);
      await close.focus();
      await page.keyboard.press('Shift+Tab');
      await page.keyboard.press('Tab');
      const f = await readStyles(close);
      expectStyle(notes, 'close button focus ring', f.outline.endsWith(OM.focus) && f.outline.includes('2px') ? 'ring' : f.outline, 'ring');
      notes.push('menu item height: a gap in tokens.md, Vost keeps its own');
    });
    await ctx.screenshot('openmarket-dialog');
    await closeSettings();
    await ctx.step('OpenMarket indicator settings: tabs, a checkbox, a focused number input, a hovered button', async () => {
      await showSideSection(page, 'Indicators', narrow);
      await page.locator('#add-indicator-select').selectOption('ema');
      await page.getByRole('button', { name: 'Settings Exponential moving average' }).click();
      const dlg = page.locator('.modal').filter({ has: page.getByRole('tab', { name: 'Visibility' }) });
      await dlg.waitFor();
      const active = await readStyles(dlg.locator('.ds-tab.active'));
      expectStyle(notes, 'active tab ink', active.color, OM.white);
      const rule = await dlg.locator('.ds-tab.active').evaluate((el) => getComputedStyle(el).borderBottomColor);
      expectStyle(notes, 'active tab rule', rule, OM.tabRule);
      const num = dlg.locator('input[type="number"]').first();
      await num.focus();
      await page.waitForTimeout(250);
      const n = await readStyles(num);
      expectStyle(notes, 'number input focus border', n.border.split('|')[0], OM.focus);
      expectStyle(notes, 'number input radius', n.radius, OM.radiusSm);
      expectStyle(notes, 'number input height', n.height, OM.controlH);
      await dlg.getByRole('tab', { name: 'Visibility' }).click();
      const check = dlg.locator('input[type="checkbox"]').first();
      await check.waitFor();
      expectStyle(notes, 'checkbox accent', (await readStyles(check)).accent, OM.primaryBg);
      const save = dlg.getByRole('button', { name: 'Cancel' });
      await save.hover();
      await page.waitForTimeout(250);
      const b = await readStyles(save);
      expectStyle(notes, 'button hover border', b.border.split('|')[0], OM.buttonHoverBorder);
      expectStyle(notes, 'button hover ink', b.color, OM.white);
      expectStyle(notes, 'button radius', b.radius, OM.radiusSm);
      await ctx.screenshot('openmarket-indicator-settings');
      await dlg.getByRole('button', { name: 'Cancel' }).click();
      await dlg.waitFor({ state: 'detached' });
      if (narrow && (await page.getByRole('dialog', { name: 'Sidebar' }).count()) > 0) {
        await page.keyboard.press('Escape');
        await page.getByRole('dialog', { name: 'Sidebar' }).waitFor({ state: 'detached' });
      }
    });
    await ctx.step('OpenMarket chart context menu with a hovered item', async () => {
      const box = (await page.locator('.chart-container canvas').first().boundingBox())!;
      await page.mouse.click(box.x + box.width * 0.4, box.y + box.height * 0.4, { button: 'right' });
      const menu = page.locator('.chart-context-menu');
      await menu.waitFor();
      await menu.getByRole('menuitem').first().hover();
      await page.waitForTimeout(250);
      const s = await readStyles(menu);
      expectStyle(notes, 'menu background', s.background, OM.menuBg);
      expectStyle(notes, 'menu border', s.border, Array(4).fill(OM.floatingBorder).join('|'));
      expectStyle(notes, 'menu radius', s.radius, OM.radius);
      expectStyle(notes, 'menu shadow', s.shadow, OM.floatingShadow);
      expectStyle(notes, 'menu item hover', (await readStyles(menu.getByRole('menuitem').first())).background, OM.hover);
      await ctx.screenshot('openmarket-context-menu');
      await page.keyboard.press('Escape');
    });
    await ctx.step('OpenMarket layout menu', async () => {
      if (!(await page.locator('.layout-name-btn').first().isVisible())) await page.getByRole('button', { name: 'More', exact: true }).click();
      await page.locator('.layout-name-btn').first().click();
      const menu = page.locator('.lm-menu');
      await menu.waitFor();
      const s = await readStyles(menu);
      expectStyle(notes, 'layout menu background', s.background, OM.menuBg);
      expectStyle(notes, 'layout menu radius', s.radius, OM.radius);
      expectStyle(notes, 'layout menu shadow', s.shadow, OM.floatingShadow);
      await ctx.screenshot('openmarket-layout-menu');
      await page.keyboard.press('Escape');
    });
    await ctx.step('OpenMarket left toolbar', async () => {
      const px = (v: number) => `${Math.round(v)}px`;
      if (narrow) {
        const trigger = page.locator('.chart-toolbar .drawing-menu > button');
        const t = await trigger.evaluate((n) => {
          const cs = getComputedStyle(n);
          return { h: n.getBoundingClientRect().height, pad: `${cs.paddingTop} ${cs.paddingRight} ${cs.paddingBottom} ${cs.paddingLeft}`, radius: cs.borderTopLeftRadius };
        });
        expectStyle(notes, 'drawing-tools trigger height (ref 32px)', t.h, OM.mobileTriggerH);
        expectStyle(notes, 'drawing-tools trigger padding (ref 0 10px)', t.pad, '0px 10px 0px 10px');
        expectStyle(notes, 'drawing-tools trigger radius (ref 8px)', t.radius, OM.radius);
        expectStyle(notes, 'rail hidden on a phone', await page.locator('.drawing-rail').count() === 0 || !(await page.locator('.drawing-rail').first().isVisible()), true);
        await trigger.click();
        const menu = page.getByRole('group', { name: 'Drawing tools menu' });
        await menu.waitFor();
        await menu.getByRole('button', { name: 'Lines', exact: true }).click();
        expectStyle(notes, 'menu lists Trend line', await menu.getByRole('button', { name: 'Trend line', exact: true }).isVisible(), true);
        expectStyle(notes, 'menu lists a star', await menu.getByRole('button', { name: 'Favorite Trend line', exact: true }).isVisible(), true);
        expectStyle(notes, 'menu lists the magnet radios', (await menu.getByRole('radiogroup', { name: 'Magnet' }).getByRole('radio').count()) > 0, true);
        const sw = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
        expectStyle(notes, 'no horizontal scroll (scrollWidth <= innerWidth)', sw.sw <= sw.iw, true);
        await ctx.screenshot('openmarket-left-toolbar');
        await page.keyboard.press('Escape');
        return;
      }
      const rail = page.locator('.drawing-rail');
      const r = await rail.evaluate((n) => {
        const cs = getComputedStyle(n);
        return { w: n.getBoundingClientRect().width, pad: `${cs.paddingTop} ${cs.paddingRight} ${cs.paddingBottom} ${cs.paddingLeft}`, border: cs.borderRightWidth };
      });
      expectStyle(notes, 'rail width (ref 53px)', r.w, OM.railW);
      expectStyle(notes, 'rail padding (ref 4px 0 4px 3px)', r.pad, '4px 0px 4px 3px');
      expectStyle(notes, 'rail right border (ref 1px)', r.border, '1px');
      const row = page.locator('.drawing-rail .rail-group').first();
      const m = await row.evaluate((n) => {
        const rect = (e: Element) => e.getBoundingClientRect();
        const btn = n.querySelector('.rail-btn')!;
        const chev = n.querySelector('.rail-chevron')!;
        const svg = btn.querySelector('svg')!;
        const glyph = chev.querySelector('svg')!;
        return {
          row: rect(n).height, btn: rect(btn), btnRadius: getComputedStyle(btn).borderTopLeftRadius, svg: rect(svg), chev: rect(chev),
          chevRadius: getComputedStyle(chev).borderTopLeftRadius, glyph: rect(glyph),
        };
      });
      const size = (b: { width: number; height: number }) => `${px(b.width)} x ${px(b.height)}`;
      expectStyle(notes, 'family row height (ref 38px)', m.row, OM.railRowH);
      expectStyle(notes, 'rail button (ref 36 x 36px)', size(m.btn), '36px x 36px');
      expectStyle(notes, 'rail button radius (ref 8px)', m.btnRadius, OM.radius);
      expectStyle(notes, 'rail icon (ref 24 x 24px)', size(m.svg), '24px x 24px');
      expectStyle(notes, 'arrow (ref 16 x 24px)', size(m.chev), '16px x 24px');
      expectStyle(notes, 'arrow radius (ref 6px)', m.chevRadius, OM.radiusSm);
      expectStyle(notes, 'arrow glyph (ref 6 x 10px)', size(m.glyph), '6px x 10px');
      expectStyle(notes, 'arrow sits right of its button, not over it', m.chev.left >= m.btn.right - 0.5, true);
      const rows = await page.locator('.drawing-rail .rail-group, .drawing-rail > .rail-btn').evaluateAll((els) =>
        els.map((e) => {
          const b = e.getBoundingClientRect();
          return e.classList.contains('rail-group') ? b.height : b.height + 2 * parseFloat(getComputedStyle(e).marginTop);
        }));
      expectStyle(notes, 'every family and switch row is 38px', [...new Set(rows)].join(','), '38');
      expectStyle(notes, 'rail has no horizontal scroll', await rail.evaluate((n) => n.scrollWidth <= n.clientWidth), true);

      const rail2 = page.getByRole('toolbar', { name: 'Drawing tools', exact: true });
      await rail2.getByRole('button', { name: 'Open Lines tools', exact: true }).click();
      const fly = page.getByRole('menu', { name: 'Lines tools' });
      await fly.waitFor();
      const f = await fly.evaluate((n) => {
        const cs = getComputedStyle(n);
        const g = document.querySelector('[data-rail-group="lines"]')!.getBoundingClientRect();
        return { minW: cs.minWidth, radius: cs.borderTopLeftRadius, border: cs.borderTopWidth, pad: cs.paddingTop, gap: n.getBoundingClientRect().left - g.right };
      });
      expectStyle(notes, 'flyout min-width (ref 160px)', f.minW, '160px');
      expectStyle(notes, 'flyout radius (ref 8px)', f.radius, OM.radius);
      expectStyle(notes, 'flyout border (ref 1px)', f.border, '1px');
      expectStyle(notes, 'flyout padding (ref 4px)', f.pad, '4px');
      expectStyle(notes, 'flyout gap to the family row (ref 2px)', px(f.gap), '2px');
      await fly.getByRole('button', { name: 'Favorite Trend line', exact: true }).click();
      await fly.getByRole('button', { name: 'Favorite Ray', exact: true }).click();
      const bar = page.getByRole('toolbar', { name: 'Favorite drawing tools' });
      await bar.waitFor();
      const fb = await bar.evaluate((n) => {
        const b = n.querySelector('.rail-btn')!;
        const second = n.querySelectorAll('.rail-btn')[1];
        return {
          h: n.getBoundingClientRect().height, radius: getComputedStyle(n).borderTopLeftRadius, btn: b.getBoundingClientRect(), btnRadius: getComputedStyle(b).borderTopLeftRadius,
          svg: b.querySelector('svg')!.getBoundingClientRect(), divider: getComputedStyle(second).boxShadow,
        };
      });
      expectStyle(notes, 'favourites bar height (ref 35px)', fb.h, OM.favBarH);
      expectStyle(notes, 'favourites bar radius (ref 5px)', fb.radius, '5px');
      expectStyle(notes, 'favourites button (ref 34 x 34px)', size(fb.btn), '34px x 34px');
      expectStyle(notes, 'favourites button radius (ref 3px)', fb.btnRadius, '3px');
      expectStyle(notes, 'favourites icon (ref 18 x 18px)', size(fb.svg), '18px x 18px');
      expectStyle(notes, 'favourites divider is 1px', /\binset\b/.test(fb.divider) && /\b1px 0px 0px 0px\b/.test(fb.divider.replace(/rgba?\([^)]*\)/, '').trim()), true);
      await ctx.screenshot('openmarket-left-toolbar');
      await page.keyboard.press('Escape');
    });
    await ctx.step('OpenMarket toast (Load demo dataset)', async () => {
      await page.getByRole('button', { name: 'More', exact: true }).click();
      await page.getByRole('button', { name: /Import CSV/ }).first().click();
      await page.getByRole('button', { name: 'Load demo dataset' }).click();
      const toast = page.locator('.toast.success');
      await toast.waitFor();
      const s = await readStyles(toast);
      expectStyle(notes, 'toast background', s.background, OM.toastBg);
      expectStyle(notes, 'toast border (top)', s.border.split('|')[0], OM.floatingBorder);
      expectStyle(notes, 'toast radius', s.radius, OM.radius);
      expectStyle(notes, 'toast shadow', s.shadow, OM.floatingShadow);
      await ctx.screenshot('openmarket-toast');
    });
    notes.push('metric tooltip: not reachable from the same page without a dedicated fixture, checked by the unit tests on the tokens');
    await openSettings();
    await ctx.step('pick Classic: the page repaints back', async () => {
      await dialog.getByLabel(/^Classic/).check();
      await page.waitForFunction(() => document.documentElement.getAttribute('data-theme') === 'classic');
      await record('back to classic', { id: 'classic', bg: '#09090b', accent: '#3b82f6' });
      await page.waitForTimeout(400);
      const ground = await groundPixel(page);
      notes.push(`classic chart ground ${ground}`);
      if (ground !== '#09090b') throw new Error(`classic chart ground ${ground}`);
    });
    await ctx.screenshot('classic-back');
    await closeSettings();
    const outside = ctx.requests.filter((u) => !u.startsWith('http://127.0.0.1') && !u.startsWith('http://localhost') && !u.startsWith('ws://127.0.0.1') && !u.startsWith('ws://localhost'));
    notes.push(`requests outside the Vost server: ${outside.length}`);
    if (outside.length) throw new Error(`outside requests: ${outside.join(', ')}`);
    await ctx.writeText('checks', [...notes, ''].join('\n'));
  },
};
