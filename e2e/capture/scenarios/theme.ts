import { isListOpen, openSelectList } from '../select-list.ts';
import { openSettings, settingsDialog } from '../settings-dialog.ts';
import type { Page } from 'playwright';
import type { Scenario, ScenarioContext } from '../scenario.ts';
import { addIndicatorFromBrowser, indicatorBrowser } from '../indicator-browser.ts';
import { setPineSource } from '../pine-editor.ts';
import { OM, expectStyle, readStyles } from '../theme-checks.ts';
import { openMarketFooter } from '../theme-footer.ts';
import { clickChevron } from '../rail.ts';

/** The most common colour of the biggest chart canvas (its ground: the sample points are mostly clear of grid lines, candles and drawings), as `#rrggbb`. */
export async function groundPixel(page: Page): Promise<string> {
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

/** The computed values tokens.md names, of one element. */
const boxOf = (page: Page, sel: string) =>
  page.locator(sel).first().evaluate((el) => {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return {
      x: r.x, y: r.y, w: r.width, h: r.height, bottom: r.bottom, right: r.right,
      pad: `${cs.paddingTop} ${cs.paddingRight} ${cs.paddingBottom} ${cs.paddingLeft}`,
      gap: cs.columnGap, radius: cs.borderTopLeftRadius, font: `${cs.fontSize} / ${cs.fontWeight}`,
      minH: cs.minHeight, bg: cs.backgroundColor, color: cs.color, overflow: cs.overflow,
      borderTop: `${cs.borderTopWidth} ${cs.borderTopColor}`, borderLeft: `${cs.borderLeftWidth} ${cs.borderLeftColor}`,
      borderBottom: `${cs.borderBottomWidth} ${cs.borderBottomColor}`,
    };
  });

const afterOf = (page: Page, sel: string) =>
  page.locator(sel).first().evaluate((el) => {
    const cs = getComputedStyle(el, '::after');
    return `${cs.width} x ${cs.height}, radius ${cs.borderTopLeftRadius}`;
  });

/** OpenMarket has no right rail: the toolbar openers, the right drawer (a bottom sheet on a phone) and the dock under the chart. */
async function drawerAndDock(ctx: ScenarioContext, notes: string[]): Promise<void> {
  const { page, viewport } = ctx;
  const narrow = viewport === 'narrow';
  const near = (label: string, got: number, want: number) => expectStyle(notes, `${label} (${Math.round(got * 10) / 10}px, tokens.md ${want}px)`, Math.abs(got - want) <= 1, true);
  const sidebar = page.locator('#sidebar');
  const close = page.getByRole('button', { name: 'Close sidebar' });
  const trigger = page.getByRole('button', { name: 'Panels', exact: true });
  const openers = { 'Objects': 'Layers: Objects', Watchlist: 'Watchlist' } as const;
  const opener = (name: keyof typeof openers) => page.locator('header.topbar-om').getByRole('button', { name: openers[name], exact: true });
  const focused = () => page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.tagName ?? '');
  const noSideScroll = async (label: string) => {
    const s = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
    expectStyle(notes, `${label}: no horizontal scroll (scrollWidth ${s.sw} <= ${s.iw})`, s.sw <= s.iw, true);
  };

  expectStyle(notes, 'no "Side panel" rail', await page.getByRole('toolbar', { name: 'Side panel' }).count(), 0);
  if (await sidebar.count()) {
    await close.click();
    await sidebar.waitFor({ state: 'detached' });
    if (!narrow) expectStyle(notes, 'Close moves focus to the Panels button', await focused(), 'Panels');
  }

  // The Panels menu and the toolbar buttons against "Chart toolbar".
  const t = await boxOf(page, '.tb-panels > button');
  near('Panels trigger height', t.h, 32);
  expectStyle(notes, 'Panels trigger radius', t.radius, '8px');
  if (narrow) near('Panels trigger width (compact)', t.w, 32);
  else {
    expectStyle(notes, 'Panels trigger padding', t.pad, '0px 10px 0px 10px');
    expectStyle(notes, 'Panels trigger gap', t.gap, '6px');
    expectStyle(notes, 'Panels trigger font', t.font, '11px / 500');
  }
  for (const [label, sel] of [['Indicators', '.tb-opener-indicators'], ['Layers', '.tb-opener-objects'], ['Watchlist', '.tb-opener-watchlist']]) {
    const b = await boxOf(page, sel);
    near(`${label} button height`, b.h, 32);
    expectStyle(notes, `${label} button radius`, b.radius, '8px');
    if (narrow) near(`${label} button width (compact)`, b.w, 32);
  }
  if (!narrow) {
    const l = await boxOf(page, '.tb-opener-objects');
    expectStyle(notes, 'Layers padding', l.pad, '0px 10px 0px 10px');
    expectStyle(notes, 'Layers gap', l.gap, '6px');
    expectStyle(notes, 'Layers font', l.font, '11px / 600');
  }
  // Indicators opens the indicator browser, not the panel.
  const indicators = page.locator('header.topbar-om').getByRole('button', { name: 'Indicators', exact: true });
  await indicators.click();
  await indicatorBrowser(page).waitFor();
  expectStyle(notes, 'Indicators opens the indicator browser, not the panel', await sidebar.count(), 0);
  await page.keyboard.press('Escape');
  await indicatorBrowser(page).waitFor({ state: 'detached' });
  expectStyle(notes, 'Escape on the browser returns focus to Indicators', await focused(), 'Indicators');
  await trigger.click();
  const menu = page.getByRole('dialog', { name: 'Panels' });
  await menu.waitFor();
  const rows = (await menu.getByRole('button').allInnerTexts()).join(', ');
  expectStyle(notes, 'Panels menu rows', rows, 'Watchlist, Options, Orderbook, Data and library, Assistant, Indicators, Objects, Alerts');
  // textContent: the headings as written; CSS upper-cases them.
  const headings = (await menu.locator('.tb-panels-heading').allTextContents()).join(', ');
  expectStyle(notes, 'Panels menu headings', headings, 'Lists, Order flow, Stats, News & chat, Yours');
  expectStyle(notes, 'Panels heading case', await menu.locator('.tb-panels-heading').first().evaluate((el) => getComputedStyle(el).textTransform), 'uppercase');
  for (const name of ['Lists', 'Order flow', 'Stats', 'News & chat', 'Yours']) {
    expectStyle(notes, `Panels group "${name}" is named by its heading`, await menu.getByRole('group', { name, exact: true }).count(), 1);
  }
  const left = (await menu.getByRole('button', { name: 'Watchlist', exact: true }).boundingBox())!;
  const right = (await menu.getByRole('button', { name: 'Assistant', exact: true }).boundingBox())!;
  if (narrow) near('Panels menu is one column: Assistant under Watchlist, left edge', right.x, left.x);
  else {
    expectStyle(notes, `Panels menu is two columns: Assistant (x ${right.x}) is right of Watchlist (x ${left.x})`, right.x >= left.x + left.width, true);
    near('Panels columns are equal', right.width, left.width);
    near('Panels columns start level', right.y, left.y);
  }
  const m = await boxOf(page, '.tb-panels-menu');
  near('Panels menu width (capped to the viewport less 16px)', m.w, Math.min(508, page.viewportSize()!.width - 16));
  const row = await boxOf(page, '.tb-panels-row');
  near('Panels row height', row.h, 32);
  expectStyle(notes, 'Panels row padding', row.pad, '0px 6px 0px 6px');
  expectStyle(notes, 'Panels row radius', row.radius, '6px');
  expectStyle(notes, 'Panels row font', row.font, '12.5px / 500');
  const glyph = await boxOf(page, '.tb-panels-glyph');
  expectStyle(notes, `Panels menu right edge ${m.right} is within the viewport`, m.right <= page.viewportSize()!.width, true);
  await noSideScroll('Panels menu open');
  near('Panels glyph width', glyph.w, 24);
  near('Panels glyph height', glyph.h, 24);
  expectStyle(notes, 'Panels glyph radius', glyph.radius, '6px');
  await ctx.screenshot('openmarket-panels-menu');
  await page.keyboard.press('Escape');
  await menu.waitFor({ state: 'detached' });
  expectStyle(notes, 'Escape on the menu returns focus to Panels', await focused(), 'Panels');
  if (narrow) {
    // Too short a window for the one column: the menu scrolls inside itself. (A resize closes the menu, so resize first.)
    const full = page.viewportSize()!;
    await page.setViewportSize({ width: full.width, height: 420 });
    await trigger.click();
    await menu.waitFor();
    const s = await page.locator('.tb-panels-menu').evaluate((el) => ({ bottom: el.getBoundingClientRect().bottom, sh: el.scrollHeight, ch: el.clientHeight }));
    expectStyle(notes, `short window: the menu ends inside it (bottom ${s.bottom} <= 420)`, s.bottom <= 420, true);
    expectStyle(notes, `short window: the menu scrolls inside itself (${s.sh} > ${s.ch})`, s.sh > s.ch, true);
    await page.keyboard.press('Escape');
    await menu.waitFor({ state: 'detached' });
    await page.setViewportSize(full);
  }

  const title = page.locator('.drawer-title');
  const openFromMenu = async (name: string) => {
    await trigger.click();
    await menu.getByRole('button', { name, exact: true }).click();
    await sidebar.waitFor();
  };

  if (narrow) {
    const vp = page.viewportSize()!;
    for (const name of Object.keys(openers) as (keyof typeof openers)[]) {
      await opener(name).click();
      await sidebar.waitFor();
      expectStyle(notes, `${name} opener: drawer title`, await title.innerText(), name);
      expectStyle(notes, `${name} opener: focus on Close`, await focused(), 'Close sidebar');
      await page.keyboard.press('Escape');
      await sidebar.waitFor({ state: 'detached' });
      expectStyle(notes, `${name}: Escape returns focus to the opener`, await focused(), openers[name]);
    }
    await openFromMenu('Data and library');
    expectStyle(notes, 'menu row: drawer title', await title.innerText(), 'Data and library');
    const sheet = await boxOf(page, '#sidebar');
    const top = await boxOf(page, 'header.topbar-om');
    near('sheet left', sheet.x, 0);
    near('sheet width (the viewport)', sheet.w, vp.width);
    near('sheet bottom (the viewport)', sheet.bottom, vp.height);
    expectStyle(notes, `sheet top ${Math.round(sheet.y)} is under the top area ${top.bottom}`, sheet.y >= top.bottom, true);
    expectStyle(notes, 'sheet top corners (chosen 12px; no reference value)', sheet.radius, '12px');
    notes.push(`sheet height ${Math.round(sheet.h)}px (chosen: min(70dvh, 100dvh - 110px)); padding: none but the bottom safe area (chosen)`);
    near('sheet header close width', (await boxOf(page, '#sidebar .drawer-close')).w, 44);
    await noSideScroll('sheet open');
    await ctx.screenshot('openmarket-drawer');
    await close.click();
    await sidebar.waitFor({ state: 'detached' });
    expectStyle(notes, 'Close returns focus to the Panels button', await focused(), 'Panels');
    await openFromMenu('Watchlist');
    await page.mouse.click(vp.width / 2, top.bottom + 20);
    await sidebar.waitFor({ state: 'detached' });
    notes.push('backdrop click closes the sheet');
  } else {
    for (const name of Object.keys(openers) as (keyof typeof openers)[]) {
      await opener(name).click();
      await sidebar.waitFor();
      expectStyle(notes, `${name} opener: drawer title`, await title.innerText(), name);
      expectStyle(notes, `${name} opener: pressed`, await opener(name).getAttribute('aria-pressed') ?? '', 'true');
      await opener(name).click();
      await sidebar.waitFor({ state: 'detached' });
      notes.push(`${name} opener again: collapses the panel`);
    }
    await openFromMenu('Data and library');
    expectStyle(notes, 'menu row: drawer title', await title.innerText(), 'Data and library');
    await ctx.screenshot('openmarket-drawer-data');
    await openFromMenu('Watchlist');

    const d = await boxOf(page, '#sidebar');
    const body = await boxOf(page, '.app-body');
    expectStyle(notes, 'drawer background', d.bg, 'rgb(23, 23, 23)');
    expectStyle(notes, 'drawer left edge', d.borderLeft, '1px rgb(46, 46, 46)');
    expectStyle(notes, 'drawer overflow', d.overflow, 'hidden');
    near('drawer height (the body less its top border)', d.h, body.h - 1);
    const head = await boxOf(page, '#sidebar .drawer-head');
    near('header height', head.h, 44);
    expectStyle(notes, 'header min-height', head.minH, '44px');
    expectStyle(notes, 'header padding', head.pad, '0px 4px 0px 12px');
    expectStyle(notes, 'header gap', head.gap, '4px');
    expectStyle(notes, 'header bottom border', head.borderBottom, '1px rgb(46, 46, 46)');
    expectStyle(notes, 'title font (0.875rem of a 16px root / 600)', (await boxOf(page, '#sidebar .drawer-title')).font, '14px / 600');
    const c = await boxOf(page, '#sidebar .drawer-close');
    near('close width (eight sections sit beside the title)', c.w, 36);
    near('close height', c.h, 44);
    expectStyle(notes, 'close radius', c.radius, '4px');
    near('close sits 4px from the right edge', d.right - c.right, 4);
    const grip = page.getByRole('separator', { name: 'Resize sidebar' });
    const edge = await boxOf(page, '[aria-label="Resize sidebar"]');
    near('resize hit area width', edge.w, 8);
    near('resize hit area is centred on the left edge', edge.x + edge.w / 2, d.x);
    expectStyle(notes, 'resize line', (await afterOf(page, '[aria-label="Resize sidebar"]')).split(' x ')[0], '1px');
    notes.push('resize handle dots (3px, optional): left out');
    await grip.focus();
    await page.keyboard.press('ArrowLeft');
    near('ArrowLeft on the edge widens the drawer by 16px', (await boxOf(page, '#sidebar')).w, d.w + 16);
    await page.keyboard.press('ArrowRight');
    await grip.blur();
    await noSideScroll('drawer open');
    await ctx.screenshot('openmarket-drawer');
  }

  // The dock, under the chart.
  const collapsed = await boxOf(page, '.dock');
  near('collapsed dock height', collapsed.h, 42);
  await page.getByRole('tab', { name: /Backtest/ }).click();
  await page.locator('#dock-panel').waitFor();
  // The tab's colour and rule fade in (button transition).
  await page.waitForTimeout(300);
  const dock = await boxOf(page, '.dock');
  const chart = await boxOf(page, '.chart-area');
  near('dock left is the chart column left', dock.x, chart.x);
  near('dock width is the chart column width', dock.w, chart.w);
  near('dock starts where the chart ends', dock.y, chart.bottom);
  if (!narrow) near('the drawer runs full height beside the dock', (await boxOf(page, '#sidebar')).bottom, dock.bottom);
  near('grip height', (await boxOf(page, '.dock > [role="separator"]')).h, 8);
  expectStyle(notes, 'grip pill', await afterOf(page, '.dock > [role="separator"]'), '48px x 3px, radius 2px');
  expectStyle(notes, 'idle tab text (--muted)', (await boxOf(page, '#dock-tab-optimizer')).color, 'rgb(154, 154, 154)');
  const active = await boxOf(page, '#dock-tab-backtest');
  expectStyle(notes, 'active tab text (--text)', active.color, 'rgb(219, 219, 219)');
  expectStyle(notes, 'active tab rule', active.borderBottom, '2px rgb(242, 242, 242)');
  const collapse = await boxOf(page, '.dock-tabs > button[title="Collapse"]');
  expectStyle(notes, `Collapse at the right end of the tab row (${Math.round(dock.right - collapse.right)}px in)`, dock.right - collapse.right <= 10, true);
  const sep = page.getByRole('separator', { name: 'Resize bottom panel' });
  await sep.focus();
  await page.keyboard.press('ArrowUp');
  near('ArrowUp on the grip raises the dock by 16px', (await boxOf(page, '.dock')).h, dock.h + 16);
  await page.keyboard.press('End');
  const max = await boxOf(page, '.chart-area');
  expectStyle(notes, `at the dock's largest the chart area keeps ${Math.round(max.h)}px (>= 200 + the range bar)`, max.h >= 200, true);
  await sep.dblclick();
  await sep.blur();
  await noSideScroll('dock open');
  await ctx.screenshot('openmarket-dock');
  await page.locator('.dock-tabs > button[title="Collapse"]').click();
  near('collapsed again', (await boxOf(page, '.dock')).h, 42);
  await ctx.screenshot('openmarket-dock-collapsed');

  const vp = page.viewportSize()!;
  if (narrow) {
    for (const width of [360, 600]) {
      await page.setViewportSize({ width, height: vp.height });
      await page.waitForTimeout(300);
      await noSideScroll(`${width}px wide`);
    }
  } else {
    for (const width of [1024, 901, 601]) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForTimeout(300);
      await noSideScroll(`${width}px wide`);
    }
    await page.setViewportSize({ width: 800, height: 900 });
    await page.waitForTimeout(300);
    await opener('Objects').click();
    await sidebar.waitFor();
    const d = await boxOf(page, '#sidebar');
    const top = await boxOf(page, 'header.topbar-om');
    near('800x900: the overlay drawer starts at the top area bottom', d.y, top.bottom);
    near('800x900: the drawer is at the right edge', d.right, 800);
    await ctx.screenshot('openmarket-drawer-800');
    await page.keyboard.press('Escape');
    await sidebar.waitFor({ state: 'detached' });
  }
  await page.setViewportSize(vp);
  await page.waitForTimeout(300);
}

export const theme: Scenario = {
  name: 'theme',
  description: 'Settings > Appearance > Mode: Dark is the default; picking Light repaints the app and the chart at once, and Cream repaints the Pine editor and is kept after a reload; the checks record the computed --bg, --accent, --font-ui and the body font, that the Vost Inter face loaded and that no request left the Vost server; in Dark the chart (with a trend line and a hovered crosshair) is read for its ground pixel #121214, the legend title and value colours and the Vost Barlow Semi Condensed face; in Dark the left toolbar, a pop-out list and the favourites bar (desktop) or the drawing-tools button and its menu (phone) are measured against the reference, and so are the toolbar\'s panel openers and Panels menu, the right drawer (a bottom sheet on a phone) and the bottom dock under the chart, and the footer (each box, its order, its pop-ups and controls)',
  viewports: ['desktop', 'narrow'],
  async run(ctx) {
    const { page, viewport } = ctx;
    const narrow = viewport === 'narrow';
    const notes: string[] = [];
    const dialog = settingsDialog(page);
    const vars = () => page.evaluate(() => {
      const cs = getComputedStyle(document.documentElement);
      return {
        id: document.documentElement.getAttribute('data-theme'),
        mode: document.documentElement.getAttribute('data-mode'),
        bg: cs.getPropertyValue('--bg').trim(), accent: cs.getPropertyValue('--accent').trim(), onAccent: cs.getPropertyValue('--on-accent').trim(),
        mono: cs.getPropertyValue('--mono').trim(), body: getComputedStyle(document.body).fontFamily, bodyBg: getComputedStyle(document.body).backgroundColor,
        interLoaded: document.fonts.check('14px "Vost Inter"'), monoLoaded: document.fonts.check('14px "Vost Roboto Mono"'),
      };
    });
    const record = async (label: string, want: { mode: string; bg: string; accent: string }) => {
      const v = await vars();
      notes.push(`${label}: ${JSON.stringify(v)}`);
      if (v.id !== 'openmarket' || v.mode !== want.mode || v.bg !== want.bg || v.accent !== want.accent) throw new Error(`${label}: ${JSON.stringify(v)}`);
      return v;
    };
    // Settings (and Import CSV) are in the profile menu.
    const openMenuItem = async (name: string) => {
      await page.getByRole('button', { name: 'Menu', exact: true }).click();
      await page.getByRole('button', { name: new RegExp(name) }).first().click();
    };
    const closeSettings = async () => {
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'detached' });
    };

    await ctx.step('open app', () => page.goto('/'));
    await ctx.waitForChart();
    const DARK = { mode: 'dark', bg: '#0f0f0f', accent: '#e0e0e0' };
    const pick = async (mode: string, label: RegExp) => {
      await dialog.getByLabel(label).check();
      await page.waitForFunction((m) => document.documentElement.getAttribute('data-mode') === m, mode);
    };
    await ctx.step('Dark is the default and Classic is not offered', async () => {
      await page.evaluate(() => document.fonts.load('14px "Vost Inter"'));
      const v = await record('default', DARK);
      if (!v.body.includes('Vost Inter')) throw new Error(`body font ${v.body}`);
      if (!v.interLoaded) throw new Error('the Vost Inter face did not load');
      await openSettings(page);
      if (!(await dialog.getByLabel(/^Dark/).isChecked())) throw new Error('Dark is not checked');
      if (await dialog.getByRole('radiogroup', { name: 'Mode' }).getByLabel(/^(Classic|OpenMarket)/).count()) throw new Error('a retired theme is still offered');
    });
    await ctx.screenshot('openmarket-settings');
    await ctx.step('pick Light: the page and the chart repaint at once', async () => {
      await pick('light', /^Light/);
      await record('light', { mode: 'light', bg: '#ffffff', accent: '#17181c' });
      await page.waitForTimeout(400);
      const ground = await groundPixel(page);
      notes.push(`light chart ground ${ground}`);
      if (ground !== '#ffffff') throw new Error(`light chart ground ${ground}`);
    });
    await ctx.screenshot('light-settings');
    await ctx.step('pick Dark again', () => pick('dark', /^Dark/));
    await closeSettings();
    await ctx.screenshot('openmarket-chart');
    await ctx.step('the chart wears the OpenMarket colours and legend', async () => {
      // The demo chart already lists Volume and SMA 20; add a trend line and hover a candle for the crosshair.
      await openSettings(page, 'Charts');
      const hl = dialog.getByLabel(/High and low price labels/);
      if (!(await hl.isChecked())) await hl.check();
      await closeSettings();
      const b = await page.locator('.chart-container').first().boundingBox();
      if (!b) throw new Error('no chart box');
      const lineUp = async () => {
        if (narrow) return;
        await clickChevron(page.getByRole('toolbar', { name: 'Drawing tools' }).getByRole('button', { name: 'Open Lines tools', exact: true }));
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
      await addIndicatorFromBrowser(page, 'pine', narrow);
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
    await ctx.step('a chosen mode is kept after a reload', async () => {
      await openSettings(page);
      await pick('cream', /^Cream/);
      const cream = await page.evaluate(() => getComputedStyle(document.querySelector('.pine-editor .cm-editor')!).backgroundColor);
      notes.push(`cream pine editor background: ${cream}`);
      if (cream !== 'rgb(243, 238, 221)') throw new Error(`the Pine editor did not repaint: ${cream}`);
      await page.waitForTimeout(700);
      const saved = ((await ctx.settings.get('prefs.v1')) as { mode?: string } | null)?.mode;
      notes.push(`prefs.v1 mode: ${saved}`);
      if (saved !== 'cream') throw new Error(`saved ${saved}`);
      await page.reload();
      await ctx.waitForChart();
      await record('after reload', { mode: 'cream', bg: '#fdf6e3', accent: '#073642' });
      await openSettings(page);
      if (!(await dialog.getByLabel(/^Cream/).isChecked())) throw new Error('Cream is not still checked');
      const ground = await groundPixel(page);
      notes.push(`cream chart ground ${ground}`);
      if (ground !== '#fdf6e3') throw new Error(`cream chart ground ${ground}`);
    });
    await ctx.screenshot('cream-kept');
    await pick('dark', /^Dark/);
    await record('back to dark', DARK);
    await ctx.step('OpenMarket dialog: surface, border, radius, shadow, a hovered button and a focused input', async () => {
      const modal = dialog;
      const m = await readStyles(modal);
      expectStyle(notes, 'dialog background', m.background, OM.dialogBg);
      expectStyle(notes, 'dialog border', m.border, Array(4).fill(OM.floatingBorder).join('|'));
      expectStyle(notes, 'dialog radius', m.radius, OM.radiusLg);
      expectStyle(notes, 'dialog shadow', m.shadow.split(') ')[0] + ') ' + m.shadow.split(') ')[1], OM.dialogShadow);
      const scrim = await page.locator('.modal-overlay').first().evaluate((el) => getComputedStyle(el).backgroundColor);
      expectStyle(notes, 'scrim', scrim, 'rgba(0, 0, 0, 0.5)');
      const close = dialog.getByTitle('Close (Esc)');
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
    await ctx.step('OpenMarket top area: two rows, each box against tokens.md, the placement order, the profile menu', async () => {
      const topbar = page.locator('header.topbar.topbar-om');
      await topbar.waitFor();
      /** A box measured in the page: its rect and the computed style values the tokens name. */
      const read = (sel: string) =>
        page.locator(sel).first().evaluate((el) => {
          const r = el.getBoundingClientRect();
          const cs = getComputedStyle(el);
          return { x: r.x, y: r.y, w: r.width, h: r.height, radius: cs.borderTopLeftRadius, gap: cs.columnGap, pad: cs.padding, mLeft: cs.marginLeft };
        });
      const near = (label: string, got: number, want: number) => {
        const ok = Math.abs(got - want) <= 1;
        notes.push(`${label}: ${Math.round(got * 10) / 10}px (tokens.md ${want}px)${ok ? '' : ' MISMATCH'}`);
        if (!ok) throw new Error(`${label}: got ${got}, want ${want}`);
      };
      const same = (label: string, got: string, want: string) => {
        notes.push(`${label}: ${got} (tokens.md ${want})${got === want ? '' : ' MISMATCH'}`);
        if (got !== want) throw new Error(`${label}: got ${got}, want ${want}`);
      };
      // The phone values apply at <= 600px; the narrow viewport is 390px wide.
      const v = narrow
        ? { nav: 54, tool: 48, navBtn: 38, toolGap: '3px', toolPad: '0px 8px' }
        : { nav: 40, tool: 44, navBtn: 28, toolGap: '12px', toolPad: '0px 16px 0px 8px' };
      const top = await read('header.topbar-om');
      near('top area height', top.h, v.nav + v.tool);
      const nav = await read('.topbar-nav');
      near('global nav height', nav.h, v.nav);
      same('global nav padding', nav.pad, '0px 16px');
      same('global nav gap', nav.gap, '10px');
      const tool = await read('.topbar-toolbar');
      near('chart toolbar height', tool.h, v.tool);
      same('chart toolbar padding', tool.pad, v.toolPad);
      same('chart toolbar gap', tool.gap, v.toolGap);
      near('chart toolbar top (under the nav row)', tool.y - nav.y, v.nav);
      near('logo mark height', (await read('.topbar-nav .brand-logo svg')).h, 20);
      const lm = await read('.topbar-nav .layout-name-btn');
      near('Layout menu height', lm.h, v.navBtn);
      same('Layout menu radius', lm.radius, '8px');
      same('Layout menu left margin', (await read('.topbar-nav .layout-name-wrap')).mLeft, '6px');
      // A phone has no tab strip. The tab and "+" against "Workspace tab" and "Tab strip".
      if (!narrow) {
        const tab = await read('.topbar-nav .layout-tab.selected');
        near('Workspace tab height', tab.h, 32);
        same('Workspace tab radius', tab.radius, '8px');
        same('Workspace tab padding', tab.pad, '0px 5px 0px 9px');
        same('Workspace tab gap', tab.gap, '8px');
        near('Workspace tab foot on the nav row', tab.y + tab.h - (nav.y + nav.h), 0);
        const name = await boxOf(page, '.topbar-nav .layout-tab-btn');
        same('Workspace tab font', name.font, '11.5px / 400');
        const plus = await read('.topbar-nav .layout-tab-new');
        near('New tab width', plus.w, 26);
        near('New tab height', plus.h, 26);
        same('New tab radius', plus.radius, '6px');
        // The selected tab is the toolbar's colour with the nav row's rule round it; the row behind is a shade apart.
        const paint = await boxOf(page, '.topbar-nav .layout-tab.selected');
        const bar = await boxOf(page, '.topbar-nav');
        const token = (v: string) =>
          page.evaluate((name) => {
            const probe = document.body.appendChild(document.createElement('div'));
            probe.style.color = `var(${name})`;
            const c = getComputedStyle(probe).color;
            probe.remove();
            return c;
          }, v);
        same('Workspace tab background', paint.bg, await token('--bg-2'));
        same('Workspace tab ink', paint.color, await token('--text'));
        same('Workspace tab border', paint.borderTop, `1px ${await token('--border')}`);
        same('global nav background', bar.bg, await token('--bg'));
      }
      const bell = await read('.topbar-nav-right button[aria-label="Inbox"]');
      near('Inbox bell width', bell.w, v.navBtn);
      near('Inbox bell height', bell.h, v.navBtn);
      same('Inbox bell radius', bell.radius, '8px');
      const right = await read('.topbar-nav-right');
      same('nav right group gap', right.gap, '6px');
      near('nav right group is pushed right', page.viewportSize()!.width - 16 - (right.x + right.w), 0);
      const av = await read('.topbar-nav-right button[aria-label="Menu"]');
      near('profile avatar width', av.w, 26);
      near('profile avatar height', av.h, 26);
      const pinned = await read('.topbar-pinned');
      same('pinned right group gap', pinned.gap, '4px');
      same('pinned right group padding', pinned.pad, narrow ? '0px 4px' : '0px 8px');
      for (const name of ['Chart data', 'Pine Editor', 'Alerts']) near(`${name} height`, (await read(`.topbar-pinned button[aria-label="${name}"]`)).h, 32);
      same('Chart data radius', (await read('.topbar-pinned button[aria-label="Chart data"]')).radius, '8px');
      if (!narrow) {
        const replay = await read('.topbar-pinned button[aria-label="Replay"]');
        near('Replay width', replay.w, 32);
        near('Replay height', replay.h, 32);
        same('Replay radius', replay.radius, '8px');
        if (await page.locator('.topbar-pinned button[data-live-status]').count()) near('Live height', (await read('.topbar-pinned button[data-live-status]')).h, 32);
        else notes.push('Live: the demo provider has no live feed, not measured');
      }
      const cc = await read('.topbar-chart-controls');
      same('chart-controls cluster gap', cc.gap, '2px');
      const lp = await read('.topbar-chart-controls button[aria-label="Select layout"]');
      near('Layout picker height', lp.h, 28);
      same('Layout picker radius', lp.radius, '6px');
      // The top row's text and the toolbar's order, left to right, then the tab order (the DOM order) of the same controls.
      const seq = await topbar.evaluate((root) => {
        const scroll = root.querySelector('.topbar-scroll')!.getBoundingClientRect();
        // What the sideways-scrolling part holds beyond its edge is clipped, not on screen: left out of the visual order.
        const els = [...root.querySelectorAll<HTMLElement>('a[href], button, select, input')].filter((e) => {
          const r = e.getBoundingClientRect();
          return r.width > 0 && (!e.closest('.topbar-scroll') || r.right <= scroll.right + 1);
        });
        return els.map((e) => {
          const r = e.getBoundingClientRect();
          const name = e.getAttribute('aria-label') ?? e.getAttribute('title') ?? e.textContent?.trim() ?? e.tagName;
          return { name: name.slice(0, 40), row: e.closest('.topbar-nav') ? 0 : 1, x: r.x };
        });
      });
      notes.push(`visual and tab order: ${seq.map((e) => e.name).join(' > ')}`);
      for (let i = 1; i < seq.length; i++) {
        const a = seq[i - 1];
        const b = seq[i];
        if (b.row < a.row || (b.row === a.row && b.x < a.x - 1)) throw new Error(`tab order differs from the visual order at ${a.name} > ${b.name}`);
      }
      const iw = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, inner: window.innerWidth, body: document.body.scrollWidth }));
      notes.push(`page width: scrollWidth ${iw.scroll}, body ${iw.body}, innerWidth ${iw.inner}`);
      if (iw.scroll > iw.inner || iw.body > iw.inner) throw new Error(`page scrolls sideways: ${JSON.stringify(iw)}`);
      await ctx.screenshot('openmarket-top-area');
      await page.getByRole('button', { name: 'Menu', exact: true }).click();
      const pop = page.getByRole('dialog', { name: 'Menu' });
      await pop.waitFor();
      for (const n of ['Settings', 'Import CSV', /^Mode/, /^Color Theme/]) await pop.getByRole('button', { name: n }).waitFor();
      notes.push('profile menu holds: Settings, Import CSV, Mode, Color Theme');
      await ctx.screenshot('openmarket-profile-menu');
      await page.keyboard.press('Escape');
      await pop.waitFor({ state: 'detached' });
      if (!narrow) {
        // The picker sits in the sideways-scrolling part: its menu must still open whole under the row, not be clipped by the scroll box.
        await page.getByRole('button', { name: 'Select layout', exact: true }).click();
        const menu = page.getByRole('dialog', { name: 'Select layout' });
        await menu.waitFor();
        const m = (await menu.boundingBox())!;
        notes.push(`layout picker menu: top ${Math.round(m.y)}, left ${Math.round(m.x)}, ${Math.round(m.width)}x${Math.round(m.height)} (picker button bottom ${Math.round(lp.y + lp.h)})`);
        if (m.y < lp.y + lp.h || m.y > lp.y + lp.h + 12 || m.height < 100) throw new Error(`layout picker menu is clipped or misplaced: ${notes[notes.length - 1]}`);
        await ctx.screenshot('openmarket-layout-picker');
        await page.keyboard.press('Escape');
      }
      if (await page.getByRole('button', { name: 'More', exact: true }).count()) {
        await page.getByRole('button', { name: 'More', exact: true }).click();
        await page.getByRole('dialog', { name: 'More' }).waitFor();
        notes.push(`More rows: ${(await page.getByRole('dialog', { name: 'More' }).locator('.more-row').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim()).join(' | ')}`);
        await ctx.screenshot('openmarket-more-menu');
        await page.keyboard.press('Escape');
      }
    });
    await ctx.step('OpenMarket indicator settings: tabs, a checkbox, a focused number input, a hovered button', async () => {
      await addIndicatorFromBrowser(page, 'ema', narrow);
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
      // A dropdown inside the dialog: its list wears the menu look, and Escape closes the list only.
      await dlg.getByRole('tab', { name: 'Style' }).click();
      const source = dlg.getByRole('combobox', { name: 'Precision' });
      const chosen = await source.inputValue();
      await openSelectList(page, source, notes, 'dialog list');
      await ctx.screenshot('openmarket-select-list');
      await page.keyboard.press('Escape');
      expectStyle(notes, 'Escape closes the list', String(await isListOpen(source)), 'false');
      expectStyle(notes, 'the dialog is still open', String(await dlg.isVisible()), 'true');
      await source.click();
      const other = source.locator('option:not(:checked)').first();
      const picked = (await other.getAttribute('value')) ?? (await other.innerText());
      await other.click();
      expectStyle(notes, 'a click picks the choice', await source.inputValue(), picked);
      expectStyle(notes, 'and closes the list', String(await isListOpen(source)), 'false');
      expectStyle(notes, 'the dialog is still open', String(await dlg.isVisible()), 'true');
      await source.selectOption(chosen);
      await dlg.getByRole('tab', { name: 'Visibility' }).click();
      // The checkboxes are in the Intervals list, which shows once "All intervals" is off.
      const all = dlg.getByRole('switch', { name: 'All intervals' });
      await all.click();
      await dlg.getByRole('button', { name: /^Intervals:/ }).click();
      const list = page.getByRole('dialog', { name: 'Intervals' });
      const check = list.locator('input[type="checkbox"]').first();
      await check.waitFor();
      // The checkbox is drawn by the theme: ticked, it is filled with the primary colour.
      await check.check();
      await page.mouse.move(0, 0); // a hovered checkbox wears the hover fill
      expectStyle(notes, 'checkbox fill', (await readStyles(check)).background, OM.primaryBg);
      await page.keyboard.press('Escape');
      await list.waitFor({ state: 'detached' });
      await all.click();
      const pop = dlg.getByRole('button', { name: 'Pop out' });
      await pop.hover();
      await page.waitForTimeout(250);
      const h = await readStyles(pop);
      expectStyle(notes, 'header button hover wash', h.background, OM.hover);
      expectStyle(notes, 'header button hover ink', h.color, OM.white);
      await ctx.screenshot('openmarket-indicator-settings');
      await dlg.getByTitle('Close (Esc)').click();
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
      // A dialog with a plain button: the Rename dialog's Cancel.
      await menu.getByRole('menuitem', { name: 'Rename...' }).click();
      const rename = page.getByRole('dialog').filter({ has: page.getByRole('textbox', { name: 'Layout name' }) });
      const cancel = rename.getByRole('button', { name: 'Cancel' });
      await cancel.hover();
      await page.waitForTimeout(250);
      const b = await readStyles(cancel);
      expectStyle(notes, 'button hover border', b.border.split('|')[0], OM.buttonHoverBorder);
      expectStyle(notes, 'button hover ink', b.color, OM.white);
      expectStyle(notes, 'button radius', b.radius, OM.radiusSm);
      await cancel.click();
      await rename.waitFor({ state: 'detached' });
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
      expectStyle(notes, 'rail padding (ref 8px 0)', r.pad, '8px 0px 8px 0px');
      expectStyle(notes, 'rail right border (ref 1px)', r.border, '1px');
      // The selected tool (the cursor after a drawing) keeps its highlight: --accent ink on the --active wash.
      const picked = rail.locator('.rail-btn.active').first();
      await page.mouse.move(0, 0);
      await page.waitForTimeout(300);
      const on = await readStyles(picked);
      expectStyle(notes, 'selected tool ink (ref accent)', on.color, 'rgb(224, 224, 224)');
      expectStyle(notes, 'selected tool background (ref rgba(219,219,219,.1))', on.background, 'rgba(219, 219, 219, 0.1)');
      const row = page.locator('.drawing-rail .rail-group').first();
      const chevronAtRest = await row.locator('.rail-chevron').evaluate((n) => getComputedStyle(n).opacity);
      expectStyle(notes, 'arrow is hidden at rest', chevronAtRest, '0');
      await row.hover();
      const m = await row.evaluate((n) => {
        const rect = (e: Element) => e.getBoundingClientRect();
        const btn = n.querySelector('.rail-btn')!;
        const chev = n.querySelector('.rail-chevron')!;
        const svg = btn.querySelector('svg')!;
        const glyph = chev.querySelector('svg')!;
        return {
          row: rect(n).height, rail: rect(n.parentElement!), chevOpacity: getComputedStyle(chev).opacity,
          mark: (({ width, height, right, bottom }) => `${width} x ${height} at ${right} ${bottom}`)(getComputedStyle(btn, '::after')),
          btn: rect(btn), btnRadius: getComputedStyle(btn).borderTopLeftRadius, svg: rect(svg), chev: rect(chev),
          chevRadius: getComputedStyle(chev).borderTopLeftRadius, glyph: rect(glyph),
        };
      });
      const size = (b: { width: number; height: number }) => `${px(b.width)} x ${px(b.height)}`;
      expectStyle(notes, 'family row height (ref 36px)', m.row, OM.railRowH);
      expectStyle(notes, 'rail button (ref 36 x 36px)', size(m.btn), '36px x 36px');
      expectStyle(notes, 'rail button radius (ref 8px)', m.btnRadius, OM.radius);
      expectStyle(notes, 'rail icon (ref 24 x 24px)', size(m.svg), '24px x 24px');
      expectStyle(notes, 'arrow (ref 16 x 24px)', size(m.chev), '16px x 24px');
      expectStyle(notes, 'arrow radius (ref 6px)', m.chevRadius, OM.radiusSm);
      expectStyle(notes, 'arrow glyph (ref 4 x 8px)', size(m.glyph), '4px x 8px');
      expectStyle(notes, 'arrow shows on row hover', m.chevOpacity, '1');
      expectStyle(notes, 'button left edge (ref 8px)', px(m.btn.left - m.rail.left), '8px');
      expectStyle(notes, 'first button top (ref 8px)', px(m.btn.top - m.rail.top), '8px');
      expectStyle(notes, 'arrow offset from its button (ref 4px)', px(m.chev.left - m.btn.right), '4px');
      expectStyle(notes, 'arrow centred on its button', px(m.chev.top + m.chev.height / 2 - (m.btn.top + m.btn.height / 2)), '0px');
      expectStyle(notes, 'flyout mark (ref 4 x 4px, 3px in)', m.mark, '4px x 4px at 3px 3px');
      expectStyle(notes, 'arrow sits right of its button, not over it', m.chev.left >= m.btn.right - 0.5, true);
      const column = await page.locator('.drawing-rail').first().evaluate((n) => {
        const pitches: number[] = [];
        const across: number[] = [];
        let last: number | null = null;
        let divided = false;
        for (const child of n.children) {
          if (child.classList.contains('rail-divider')) {
            divided = true;
            continue;
          }
          const button = child.matches('.rail-btn') ? child : child.querySelector(':scope > .rail-btn');
          if (!button) continue;
          const r = button.getBoundingClientRect();
          const mid = r.top + r.height / 2;
          if (last !== null) (divided ? across : pitches).push(Math.round(mid - last));
          last = mid;
          divided = false;
        }
        return { pitches: [...new Set(pitches)].join(','), across: [...new Set(across)].join(','), divider: n.querySelector('.rail-divider')!.getBoundingClientRect().height };
      });
      expectStyle(notes, 'button centres are 44px apart', column.pitches, '44');
      expectStyle(notes, 'button centres across a divider (ref 56-58px)', column.across, '57');
      expectStyle(notes, 'divider height (ref 1px)', column.divider, 1);
      expectStyle(notes, 'rail has no horizontal scroll', await rail.evaluate((n) => n.scrollWidth <= n.clientWidth), true);

      const rail2 = page.getByRole('toolbar', { name: 'Drawing tools', exact: true });
      await clickChevron(rail2.getByRole('button', { name: 'Open Lines tools', exact: true }));
      const fly = page.getByRole('menu', { name: 'Lines tools' });
      await fly.waitFor();
      const f = await fly.evaluate((n) => {
        const cs = getComputedStyle(n);
        const g = document.querySelector('[data-rail-group="lines"]')!;
        const rail = g.parentElement!.getBoundingClientRect();
        const box = n.getBoundingClientRect();
        return { minW: cs.minWidth, radius: cs.borderTopLeftRadius, border: cs.borderTopWidth, pad: cs.paddingTop, gap: box.left - rail.right, level: box.top - g.getBoundingClientRect().top };
      });
      expectStyle(notes, 'flyout min-width (ref 160px)', f.minW, '160px');
      expectStyle(notes, 'flyout radius (ref 8px)', f.radius, OM.radius);
      expectStyle(notes, 'flyout border (ref 1px)', f.border, '1px');
      expectStyle(notes, 'flyout padding (ref 4px)', f.pad, '4px');
      expectStyle(notes, 'flyout gap to the rail border (ref 2px)', px(f.gap), '2px');
      expectStyle(notes, 'flyout top level with its button', px(f.level), '0px');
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
      // A tool picked from the favourites bar shows there as selected, the same way.
      const favourite = bar.getByRole('button', { name: 'Trend line', exact: true });
      await favourite.click();
      await page.mouse.move(0, 0);
      await page.waitForTimeout(300);
      const chosen = await readStyles(favourite);
      expectStyle(notes, 'selected favourite ink (ref accent)', chosen.color, 'rgb(224, 224, 224)');
      expectStyle(notes, 'selected favourite background (ref rgba(219,219,219,.1))', chosen.background, 'rgba(219, 219, 219, 0.1)');
      await page.keyboard.press('Escape');
    });
    await ctx.step('OpenMarket right drawer and dock', () => drawerAndDock(ctx, notes));
    await ctx.step('OpenMarket footer', () => openMarketFooter(ctx, notes));
    await ctx.step('OpenMarket toast (Load demo dataset)', async () => {
      await openMenuItem('Import CSV');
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
    const outside = ctx.requests.filter((u) => !u.startsWith('http://127.0.0.1') && !u.startsWith('http://localhost') && !u.startsWith('ws://127.0.0.1') && !u.startsWith('ws://localhost'));
    notes.push(`requests outside the Vost server: ${outside.length}`);
    if (outside.length) throw new Error(`outside requests: ${outside.join(', ')}`);
    await ctx.writeText('checks', [...notes, ''].join('\n'));
  },
};
