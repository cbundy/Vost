import { openSettings, settingsDialog } from '../settings-dialog.ts';
import { readFileSync } from 'node:fs';
import type { Page } from 'playwright';
import type { Scenario, ScenarioContext } from '../scenario.ts';
import { addIndicatorFromBrowser } from '../indicator-browser.ts';
import { showSideSection } from '../side-panel.ts';
import { setPineSource } from '../pine-editor.ts';
import { BIG_BARS, BIG_NAME, bigSet } from './strategy-maker.ts';
import { openSelectList } from '../select-list.ts';
import { expectStyle } from '../theme-checks.ts';
import { pickTimeframe } from '../topbar.ts';

/**
 * Every place the palette check does not look, and why: only content colours are left out (data the user or the
 * market picks, not the app's own look). `props` narrows an entry to those properties; without it the element and
 * everything inside it is left out.
 */
const SKIP: { selector: string; reason: string; props?: string[] }[] = [
  { selector: 'canvas', reason: 'chart canvases: plot, series and drawing colours' },
  { selector: 'input[type=color]', reason: 'colour pickers show the picked colour' },
  { selector: '.pine-swatch', reason: "an indicator's plot colour swatch" },
  { selector: '.equity-swatch', reason: "an equity curve's series colour swatch" },
  { selector: '.sm-key', reason: "the key of the strategy maker chart's marks (drawing colours)" },
  { selector: '.wl-tag', reason: 'the watchlist tag colour the user picked' },
  { selector: '.hm-cell:not(.hm-head)', reason: "the heatmap's data scale between downColor() and upColor()", props: ['background-color'] },
  { selector: '.pine-editor .cm-line span[class*="ͼ"]', reason: 'Pine syntax-highlight tokens', props: ['color'] },
];

/** The sizes these screens follow (docs/spikes/openmarket-theme/tokens.md). */
const SIZE = {
  /** Table and list rows: the list row height is a gap in "Right panel", so the 32px row of "Chart toolbar" (Panels row). */
  row: 32,
  /** "Page ground and text", radius scale: --radius-sm for list rows and controls, --radius for tiles and cards. */
  radiusSm: '6px',
  radius: '8px',
  /** "Inputs and buttons": control height. */
  control: 34,
  /** The dock's tab strip under its grip ("Frame layout": the collapsed dock's 42px). */
  tabH: 33,
};

/** The colours and font lists of the theme, as the browser prints them, read from the app page. */
interface Palette {
  /** `r,g,b` allowed at full opacity. */
  solid: string[];
  /** `r,g,b` allowed translucent. */
  wash: string[];
  fonts: string[];
}

const readPalette = (page: Page): Promise<Palette> =>
  page.evaluate(() => {
    const names = new Set<string>();
    for (const sheet of document.styleSheets) {
      for (const rule of sheet.cssRules) {
        if (rule instanceof CSSStyleRule && rule.selectorText === ':root[data-theme="openmarket"]') for (const p of rule.style) if (p.startsWith('--')) names.add(p);
      }
    }
    const probe = document.createElement('i');
    document.body.append(probe);
    const root = getComputedStyle(document.documentElement);
    const solid = new Set<string>();
    const wash = new Set<string>(['0,0,0', '255,255,255']);
    for (const name of names) {
      const raw = root.getPropertyValue(name).trim();
      if (name.endsWith('-rgb')) {
        wash.add(raw.replace(/\s/g, ''));
        continue;
      }
      if (!CSS.supports('color', raw)) continue;
      probe.style.color = '';
      probe.style.color = `var(${name})`;
      const m = getComputedStyle(probe).color.match(/[\d.]+/g)!;
      const rgb = m.slice(0, 3).join(',');
      wash.add(rgb);
      if (m.length < 4 || Number(m[3]) === 1) solid.add(rgb);
    }
    const fonts = ['--font-ui', '--mono', '--font-legend'].map((v) => {
      probe.style.fontFamily = `var(${v})`;
      return getComputedStyle(probe).fontFamily;
    });
    probe.remove();
    return { solid: [...solid], wash: [...wash], fonts };
  });

/** Every visible element under `root` whose colour or font is outside the theme. */
const findStrays = (page: Page, root: string, palette: Palette) =>
  page.evaluate(
    ({ root, palette, skip }) => {
      /** `[r, g, b, alpha]` of a computed colour (`rgb()`, `rgba()` or `color(srgb ...)`). */
      const parse = (v: string): number[] | null => {
        const n = v.match(/-?[\d.]+(e-?\d+)?/g)?.map(Number);
        if (!n) return null;
        if (v.startsWith('color(srgb')) return [...n.slice(0, 3).map((x) => Math.round(x * 255)), n[3] ?? 1];
        return v.startsWith('rgb') ? [n[0], n[1], n[2], n[3] ?? 1] : null;
      };
      const allowed = (v: string): boolean => {
        const c = parse(v);
        if (!c) return false;
        if (c[3] === 0) return true;
        const list = c[3] < 1 ? palette.wash : palette.solid;
        // color-mix() rounds through floating point: allow one step per channel.
        return list.some((s) => s.split(',').every((x, i) => Math.abs(Number(x) - c[i]) <= 1));
      };
      const name = (el: Element) => `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}${[...el.classList].map((c) => `.${c}`).join('')}`;
      const strays = new Set<string>();
      let checked = 0;
      for (const top of document.querySelectorAll(root)) {
        for (const el of [top, ...top.querySelectorAll('*')]) {
          if (!el.getClientRects().length) continue;
          if (skip.some((s) => !s.props && el.closest(s.selector))) continue;
          const skipped = new Set(skip.filter((s) => s.props && el.matches(s.selector)).flatMap((s) => s.props!));
          const cs = getComputedStyle(el);
          if (cs.visibility === 'hidden') continue;
          checked++;
          const look: [string, string][] = [['color', cs.color], ['background-color', cs.backgroundColor]];
          for (const side of ['top', 'right', 'bottom', 'left']) {
            if (parseFloat(cs.getPropertyValue(`border-${side}-width`)) > 0 && cs.getPropertyValue(`border-${side}-style`) !== 'none') look.push([`border-${side}-color`, cs.getPropertyValue(`border-${side}-color`)]);
          }
          const at = `${el.parentElement ? `${name(el.parentElement)} > ` : ''}${name(el)}`;
          if (el.matches('input[type=file]')) {
            const button = getComputedStyle(el, '::file-selector-button');
            look.push(['background-color', button.backgroundColor], ['color', button.color], ['border-top-color', button.borderTopColor]);
          }
          for (const [prop, value] of look) if (!skipped.has(prop) && !allowed(value)) strays.add(`${at}: ${prop} ${value}`);
          const text = el.matches('input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=color]), select, textarea') || [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim() !== '');
          if (text && !(el instanceof SVGElement) && !palette.fonts.includes(cs.fontFamily)) strays.add(`${at}: font-family ${cs.fontFamily}`);
        }
      }
      return { checked, strays: [...strays] };
    },
    { root, palette, skip: SKIP },
  );

const box = (page: Page, sel: string) =>
  page.locator(sel).first().evaluate((el) => {
    const cs = getComputedStyle(el);
    return {
      h: el.getBoundingClientRect().height,
      radius: cs.borderTopLeftRadius,
      border: `${cs.borderTopWidth} ${cs.borderTopColor}`,
      pad: `${cs.paddingTop} ${cs.paddingRight} ${cs.paddingBottom} ${cs.paddingLeft}`,
      font: `${cs.fontSize} / ${cs.fontWeight}`,
    };
  });

interface Walk {
  notes: string[];
  strays: string[];
  /** Runs the palette check on `root`, takes the screen's picture. */
  screen(name: string, root: string, of?: Page): Promise<void>;
  near(label: string, got: number, want: number): void;
  /** A table or list row: 32px; a list row also has the small radius. */
  row(page: Page, screen: string, sel: string, radius?: string): Promise<void>;
  /** A metric tile or card: the 8px radius and a 1px hairline. */
  tile(page: Page, screen: string, sel: string): Promise<void>;
  tab(page: Page, screen: string, sel: string): Promise<void>;
  control(page: Page, screen: string, sel: string): Promise<void>;
}

function walker(ctx: ScenarioContext, palette: () => Palette): Walk {
  const notes: string[] = [];
  const strays: string[] = [];
  const near = (label: string, got: number, want: number) => expectStyle(notes, `${label} (${Math.round(got * 10) / 10}px, want ${want}px)`, Math.abs(got - want) <= 1, true);
  return {
    notes,
    strays,
    near,
    async screen(name, root, of) {
      const p = of ?? ctx.page;
      await p.evaluate(() => document.fonts.ready.then(() => undefined));
      // Colours fade in (buttons and tabs transition for 0.12s).
      await p.waitForTimeout(300);
      const found = await findStrays(p, root, palette());
      notes.push(`${name}: ${found.checked} elements checked under ${root}, ${found.strays.length} outside the theme`);
      if (!found.checked) throw new Error(`${name}: nothing visible under ${root}`);
      strays.push(...found.strays.map((s) => `${name}: ${s}`));
      await ctx.screenshot(name, of);
    },
    async row(page, screen, sel, radius) {
      const b = await box(page, sel);
      near(`${screen}: row ${sel} height`, b.h, SIZE.row);
      if (radius) expectStyle(notes, `${screen}: row ${sel} radius`, b.radius, radius);
    },
    async tile(page, screen, sel) {
      const b = await box(page, sel);
      expectStyle(notes, `${screen}: tile ${sel} radius`, b.radius, SIZE.radius);
      expectStyle(notes, `${screen}: tile ${sel} border`, b.border, '1px rgb(46, 46, 46)');
    },
    async tab(page, screen, sel) {
      const b = await box(page, sel);
      near(`${screen}: tab ${sel} height`, b.h, SIZE.tabH);
      expectStyle(notes, `${screen}: tab ${sel} font`, b.font, '12px / 500');
    },
    async control(page, screen, sel) {
      const b = await box(page, sel);
      near(`${screen}: control ${sel} height`, b.h, SIZE.control);
      expectStyle(notes, `${screen}: control ${sel} radius`, b.radius, SIZE.radiusSm);
    },
  };
}

const inputsScript = readFileSync(new URL('../../../client/src/lib/pine/fixtures/inputs.pine', import.meta.url), 'utf8');

const COMPARE_A = '//@version=6\nindicator("Demo", overlay=false)\nlen = input.int(14, "Length")\n// a comment\nplot(ta.sma(close, len), "Basis", color=color.orange)\n';
const COMPARE_B = COMPARE_A.replace('input.int(14,', 'input.int(21,').replace('// a comment\n', 'plot(ta.ema(close, len), "EMA")\n');

const MESSAGES_SCRIPT = [
  '//@version=6',
  'indicator("Messages", overlay=true)',
  'len = input.int(8, "Length")',
  'src = input.source(close, "Source")',
  'on = input.bool(true, "Show")',
  'tint = input.color(color.orange, "Colour")',
  'fast = ta.sma(src, 3)',
  'slow = ta.sma(src, len)',
  'if ta.crossover(fast, slow)',
  '    alert("fast crossed above slow", alert.freq_once_per_bar_close)',
  '    log.info("cross at bar {0}", bar_index)',
  'if ta.crossunder(fast, slow)',
  '    log.warning("fast fell below slow")',
  'if bar_index == 30',
  '    log.error("bar 30 reached")',
  'plot(on ? fast : na, color=tint)',
].join('\n');

export const themeScreens: Scenario = {
  name: 'theme-screens',
  description:
    'In Dark: the watchlist, alerts, inbox, backtest results, optimizer (table, heatmap, walk-forward), Monte Carlo, Pine pane, compare page, strategy maker and the manual are each checked for a colour or font outside the theme and measured (rows, tiles, tabs, controls); then Gray, Light and Cream are picked in Settings and the manual, the watchlist and the compare page are checked and captured in each. The checks file lists what the colour check leaves out and why',
  viewports: ['desktop', 'narrow'],
  async run(ctx) {
    const { page, viewport } = ctx;
    const narrow = viewport === 'narrow';
    let palette: Palette | null = null;
    const w = walker(ctx, () => palette!);
    const dialogBox = settingsDialog(page);
    const report = () =>
      ctx.writeText(
        'checks',
        [
          'Left out of the colour check (content colours):',
          ...SKIP.map((s) => `  ${s.selector}${s.props ? ` [${s.props.join(', ')}]` : ''} - ${s.reason}`),
          '  border colours are read only where a border is drawn (width above 0)',
          '',
          ...w.notes,
          '',
          `outside the theme: ${w.strays.length}`,
          ...w.strays,
        ].join('\n') + '\n',
      );
    const dockTab = async (name: string) => {
      const tab = page.locator('.dock-tab', { hasText: name });
      if (!(await tab.evaluate((el) => el.classList.contains('active')))) await tab.click();
    };
    const tallDock = async () => {
      await page.getByRole('separator', { name: 'Resize bottom panel' }).focus();
      await page.keyboard.press('End');
      await page.getByRole('separator', { name: 'Resize bottom panel' }).blur();
    };
    const closeToasts = async () => {
      for (const b of await page.locator('.toast button').all()) await b.click({ timeout: 2000 }).catch(() => undefined);
    };
    const closeSidebar = async () => {
      const close = page.getByRole('button', { name: 'Close sidebar' });
      if (await close.count()) await close.click();
      await page.locator('#sidebar').waitFor({ state: 'detached' });
    };

    await ctx.step('Dark is the mode', async () => {
      await page.goto('/');
      // The server keeps its alerts between viewports: start from none, so no earlier popup covers the page.
      await page.evaluate(async () => {
        const list = (await (await fetch('/api/alerts')).json()) as { alerts: Array<{ id: string }> };
        for (const a of list.alerts) await fetch(`/api/alerts/${encodeURIComponent(a.id)}`, { method: 'DELETE', headers: { 'content-type': 'application/json' } });
      });
      await page.reload();
      await ctx.waitForChart();
      await openSettings(page);
      await dialogBox.getByLabel(/^Dark/).check();
      await page.waitForFunction(() => document.documentElement.getAttribute('data-mode') === 'dark');
      await page.keyboard.press('Escape');
      await dialogBox.waitFor({ state: 'detached' });
      palette = await readPalette(page);
      if (palette.solid.length < 15) throw new Error(`only ${palette.solid.length} theme colours found`);
      w.notes.push(`theme colours: ${palette.solid.join(' | ')}`, `translucent also: ${palette.wash.filter((c) => !palette!.solid.includes(c)).join(' | ')}`, `fonts: ${palette.fonts.join(' | ')}`);
    });

    await ctx.step('watchlist', async () => {
      await showSideSection(page, 'Watchlist', narrow);
      const panel = page.locator('.watchlist');
      await panel.locator('.wl-row:not(.wl-head) .wl-quote', { hasText: /\d/ }).first().waitFor();
      await page.locator('.symbol-card .sc-last').waitFor();
      page.once('dialog', (d) => void d.accept('Favourites'));
      await panel.getByTitle('Add section').click();
      await panel.locator('.wl-section-head', { hasText: 'Favourites' }).waitFor();
      await w.screen('watchlist', '#sidebar');
      const clipped = await page.locator('.wl-quote, .wl-change').evaluateAll((els) => els.filter((e) => e.scrollWidth > e.clientWidth).map((e) => e.textContent));
      expectStyle(w.notes, 'watchlist: prices and changes wider than their column', clipped.join(', '), '');
      await w.row(page, 'watchlist', '.wl-row:not(.wl-head)', SIZE.radiusSm);
      await w.tile(page, 'watchlist', '.symbol-card');
      const tab = await box(page, '#sidebar .drawer-sections .rail-btn');
      expectStyle(w.notes, 'watchlist: drawer section tab radius', tab.radius, SIZE.radiusSm);
      await closeSidebar();
    });

    await ctx.step('backtest results', async () => {
      await dockTab('Backtest');
      await page.getByLabel('Strategy').waitFor();
      await tallDock();
      await page.getByLabel('Shorts').selectOption('yes');
      await page.getByLabel('Stop loss (%)').fill('2');
      await page.getByLabel('Take profit (%)').fill('4');
      await w.screen('backtest-settings', '.dock');
      await w.control(page, 'backtest-settings', '.dock .form-field select');
      await page.getByRole('button', { name: /Run backtest/ }).click();
      await page.getByText(/Backtest finished/).waitFor();
      await closeToasts();
      await dockTab('Results');
      await page.getByText('Exit reasons', { exact: true }).waitFor();
      await page.locator('.equity-legend-item').first().waitFor();
      await w.screen('backtest-results', '.dock');
      await w.tab(page, 'backtest-results', '#dock-tab-results');
      await w.tile(page, 'backtest-results', '.dock .metric-card');
      await w.row(page, 'backtest-results', '.dock table.data-table tbody tr');
      await page.getByText('Long vs short', { exact: true }).evaluate((el) => el.scrollIntoView({ block: 'start' }));
      await w.screen('backtest-breakdown', '.dock');
      await page.locator('.dock table.data-table', { hasText: 'Reason' }).last().evaluate((el) => el.scrollIntoView({ block: 'end' }));
      await w.screen('backtest-trades', '.dock');
    });

    await ctx.step('Monte Carlo', async () => {
      await page.getByRole('button', { name: 'Run Monte Carlo' }).click();
      await page.getByRole('table', { name: 'Monte Carlo percentiles' }).waitFor();
      await page.getByText('Monte Carlo', { exact: true }).first().evaluate((el) => el.scrollIntoView({ block: 'start' }));
      await w.screen('monte-carlo', '.dock');
      await w.tab(page, 'monte-carlo', '#dock-tab-results');
      await w.row(page, 'monte-carlo', '.monte-carlo table.data-table tbody tr');
      await w.control(page, 'monte-carlo', '.monte-carlo .form-field select');
    });

    await ctx.step('optimizer', async () => {
      await dockTab('Optimizer');
      await page.getByText('Parameter 1', { exact: true }).waitFor();
      await page.getByRole('button', { name: /Optimize \d+ combinations/ }).click();
      await page.getByText(/Results ·/).waitFor({ timeout: 60_000 });
      await closeToasts();
      await page.locator('.heatmap').first().evaluate((el) => el.scrollIntoView({ block: 'start' }));
      await w.screen('optimizer-heatmap', '.dock');
      await w.tab(page, 'optimizer', '#dock-tab-optimizer');
      await page.getByText(/Results ·/).evaluate((el) => el.scrollIntoView({ block: 'start' }));
      await w.screen('optimizer-table', '.dock');
      await w.row(page, 'optimizer', '.dock table.data-table tbody tr');
      await page.getByLabel('Validation').selectOption('walk-forward');
      await page.getByRole('button', { name: /Optimize [\d,]+ backtests/ }).click();
      await page.getByText(/Combined held-out/).waitFor({ timeout: 30_000 });
      await closeToasts();
      await page.getByText(/Held-out equity, joined/).evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await w.screen('optimizer-walk-forward', '.dock');
      await page.locator('.dock-tabs > button[title="Collapse"]').click();
    });

    await ctx.step('Pine pane and editor', async () => {
      await addIndicatorFromBrowser(page, 'pine', narrow);
      await page.locator('.pine-pane .pine-editor .cm-content').waitFor();
      if (!narrow) await closeSidebar();
      await setPineSource(page, MESSAGES_SCRIPT);
      await page.locator('.pine-messages').getByText('Logs (').waitFor();
      await w.screen('pine', '.pine-pane');
      await w.row(page, 'pine', '.pine-msg-group li');
      await w.control(page, 'pine', '.pine-pane-head select');
      // Every input type a script can declare.
      await setPineSource(page, inputsScript);
      await page.locator('.pine-inputs textarea').waitFor();
      await w.screen('pine-inputs', '.pine-pane');
      await page.getByRole('button', { name: 'Close Pine editor' }).click();
    });

    await ctx.step('alerts', async () => {
      // Alerts need a server provider.
      const provider = page.getByRole('combobox', { name: 'Provider' });
      const inMore = !(await provider.count());
      if (inMore) await page.getByRole('button', { name: 'More', exact: true }).click();
      await provider.first().selectOption('binance');
      if (inMore) await page.keyboard.press('Escape');
      await page.locator('.chart-legend .legend-title', { hasText: 'BTCUSDT' }).waitFor();
      await pickTimeframe(page, '1m');
      await page.locator('.chart-legend .legend-title', { hasText: 'Binance · BINANCE:BTCUSDT · 1m' }).waitFor();
      await page.waitForTimeout(500);
      // The panel's header and the drawer have a section button of the same name.
      await page.locator('.topbar-pinned button[aria-label="Alerts"]').click();
      const panel = page.locator('#sidebar .alerts-panel');
      await panel.getByText('No active alerts.').waitFor();
      const open = Number(/O\s*([\d,]+\.?\d*)/.exec(await page.locator('.chart-legend .legend-ohlc').innerText())?.[1]?.replace(/,/g, ''));
      await panel.getByRole('button', { name: 'Alert me when...' }).click();
      await w.control(page, 'alerts', '.alert-create-input');
      await panel.getByRole('combobox', { name: 'Condition', exact: true }).click();
      await page.getByRole('option', { name: /^Crosses above/ }).click();
      // 0.1% above the forming bar's open: the fake feed crosses it within a few seconds.
      await panel.getByRole('textbox', { name: 'Target price', exact: true }).fill((open * 1.001).toFixed(2));
      await panel.getByRole('button', { name: 'Notes (optional)' }).click();
      await panel.getByRole('combobox', { name: 'Message', exact: true }).click();
      await page.getByRole('option', { name: /^Custom message/ }).click();
      await panel.getByRole('textbox', { name: 'Note', exact: true }).fill('capture run');
      await panel.getByRole('button', { name: 'Create alert', exact: true }).click();
      await panel.getByTestId('alert-row').waitFor();
      await w.screen('alerts', '#sidebar');
      await w.tile(page, 'alerts', '.alerts-item');
      if (narrow) await page.keyboard.press('Escape');
      else await closeSidebar();
      await page.locator('.alert-popup[role="alert"]').first().waitFor({ timeout: 30_000 });
      await w.screen('alert-popup', '.alert-popups');
    });

    await ctx.step('inbox', async () => {
      await page.getByRole('button', { name: 'Inbox', exact: true }).click();
      await page.locator('.inbox-item.warning', { hasText: 'BTCUSDT crossed up' }).waitFor();
      await w.screen('inbox', '.modal-overlay');
      await w.tile(page, 'inbox', '.inbox-item');
      await page.keyboard.press('Escape');
    });

    await ctx.step('compare page', async () => {
      await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
      await page.goto('/compare');
      for (const [label, text] of [['Code A', COMPARE_A], ['Code B', COMPARE_B]]) {
        await page.evaluate((t) => navigator.clipboard.writeText(t), text);
        await page.getByRole('textbox', { name: label, exact: true }).click();
        await page.keyboard.press('Control+A');
        await page.keyboard.press('Control+V');
      }
      await page.getByRole('region', { name: 'Code B', exact: true }).getByText(/difference/).waitFor();
      await w.screen('compare', '.compare-page');
      await w.control(page, 'compare', '.compare-head select');
      expectStyle(w.notes, 'compare: pane radius', (await box(page, '.compare-pane')).radius, SIZE.radius);
    });

    await ctx.step('strategy maker', async () => {
      const big = bigSet();
      await ctx.strategyMaker.putSet({ id: `csv|${BIG_NAME}`, version: 1, source: { kind: 'csv', name: BIG_NAME }, trades: big.trades, candles: big.candles, updatedAt: Date.now() } as { id: string });
      await page.goto('/strategy-maker');
      await page.getByRole('heading', { name: 'Strategy maker' }).waitFor();
      await page.getByLabel('CSV file').setInputFiles({ name: BIG_NAME, mimeType: 'text/csv', buffer: Buffer.from(big.csv) });
      await page.getByText(`${BIG_NAME} - ${BIG_BARS} candles`).waitFor({ timeout: 30_000 });
      await page.getByRole('heading', { name: 'Find a strategy' }).waitFor();
      await page.getByRole('button', { name: 'Brush long' }).click();
      await w.screen('strategy-maker', '.sm-page');
      await w.control(page, 'strategy-maker', '.sm-picker select');
      expectStyle(w.notes, 'strategy maker: card radius', (await box(page, '.sm-card')).radius, SIZE.radius);
      w.near('strategy maker: header height', (await box(page, '.sm-head')).h, 48);
      await page.keyboard.press('Escape');
      await page.getByRole('button', { name: 'Find a strategy' }).click();
      await page.getByRole('region', { name: 'Results' }).waitFor({ timeout: 60_000 });
      await page.getByRole('heading', { name: 'What explains your trades' }).evaluate((el) => el.scrollIntoView({ block: 'start' }));
      await w.screen('strategy-maker-results', '.sm-page');
      await w.row(page, 'strategy-maker', '.sm-table thead tr:first-child'); // its body rows hold two lines
      await page.getByRole('heading', { name: 'Sets' }).evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await w.screen('strategy-maker-sets', '.sm-page');
    });

    await ctx.step('manual', async () => {
      await page.goto('/docs/');
      expectStyle(w.notes, 'manual: data-theme', String(await page.locator('html').getAttribute('data-theme')), 'openmarket');
      expectStyle(w.notes, 'manual: data-mode', String(await page.locator('html').getAttribute('data-mode')), 'dark');
      await w.screen('manual', 'body');
      await w.row(page, 'manual', 'nav.doc-nav a', SIZE.radiusSm);
      // The guide's cells hold sentences that wrap, so its rows are read for the cell's type and spacing instead.
      const cell = await box(page, 'main table td');
      expectStyle(w.notes, 'manual: table cell type', cell.font, '12px / 400');
      expectStyle(w.notes, 'manual: table cell padding', cell.pad, '4px 10px 4px 10px');
      expectStyle(w.notes, `manual: table row at least ${SIZE.row}px`, (await box(page, 'main table tbody tr')).h >= SIZE.row - 1, true);
      await page.goto('/docs/ref/DEPLOYMENT.html');
      await page.locator('main pre').first().evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      await w.screen('manual-code', 'body');
      const faces = await page.evaluate(() => [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family.replace(/["']/g, '')));
      w.notes.push(`manual: loaded faces ${[...new Set(faces)].join(', ')}`);
      for (const face of ['Vost Inter', 'Vost Roboto Mono']) if (!faces.includes(face)) throw new Error(`the manual did not load ${face}`);
    });

    await report();
    if (w.strays.length) throw new Error(`${w.strays.length} colours or fonts outside the theme, first: ${w.strays.slice(0, 5).join('; ')}`);

    for (const [mode, label, bg] of [['gray', /^Gray/, '#1a1c21'], ['light', /^Light/, '#ffffff'], ['cream', /^Cream/, '#fdf6e3']] as const) {
      await ctx.step(`${mode}: the manual and two screens`, async () => {
        await page.goto('/');
        await page.locator('.chart-legend .legend-title').first().waitFor();
        await openSettings(page);
        await dialogBox.getByLabel(label).check();
        await page.waitForFunction((m) => document.documentElement.getAttribute('data-mode') === m, mode);
        await page.keyboard.press('Escape');
        await dialogBox.waitFor({ state: 'detached' });
        await page.waitForTimeout(900);
        const screen = async (name: string, root: string) => {
          palette = await readPalette(page);
          // a white wash on a light ground is dark mode's ink left behind
          if (mode !== 'gray') palette.wash = palette.wash.filter((c) => c !== '255,255,255' || palette!.solid.includes(c));
          expectStyle(w.notes, `${mode} ${name}: --bg`, await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--bg').trim()), bg);
          await w.screen(`${mode}-${name}`, root);
        };
        await page.goto('/docs/');
        expectStyle(w.notes, `${mode} manual: data-mode`, String(await page.locator('html').getAttribute('data-mode')), mode);
        await screen('manual', 'body');
        await page.goto('/');
        await page.locator('.chart-legend .legend-title').first().waitFor();
        await showSideSection(page, 'Watchlist', narrow);
        await screen('watchlist', '#sidebar');
        await page.goto('/');
        await page.locator('.chart-legend .legend-title').first().waitFor();
        const provider = page.getByRole('combobox', { name: 'Provider' });
        if (!(await provider.count())) await page.getByRole('button', { name: 'More', exact: true }).click();
        await openSelectList(page, provider, w.notes, `${mode} list`);
        await ctx.screenshot(`${mode}-select-list`);
        await page.keyboard.press('Escape');
        await page.goto('/compare');
        await page.getByRole('textbox', { name: 'Code A', exact: true }).waitFor();
        await screen('compare', '.compare-page');
      });
    }
    if (w.strays.length) throw new Error(`${w.strays.length} colours or fonts outside the theme, first: ${w.strays.slice(0, 5).join('; ')}`);
    await report();
  },
};
