import type { Page } from 'playwright';
import type { Scenario, ScenarioContext } from '../scenario.ts';
import { openSettings, settingsDialog, settingsPage } from '../settings-dialog.ts';
import { showSideSection } from '../side-panel.ts';
import { expectStyle, readStyles } from '../theme-checks.ts';

/**
 * The one scale of the Flat look (docs/spikes/flat-look-consistency/README.md). Every part measured has a kind, and its
 * kind says what it must measure. What differs on purpose is in `ALLOW`, with the reason.
 */
const SCALE = {
  /** A button of the top bar's nav row, and an icon button in a panel, dock or dialog head. */
  nav: { height: 28, radius: '6px', icon: 16 },
  /** A button of the chart toolbar row. */
  bar: { height: 32, radius: '6px', icon: 16 },
  /** A tool of the drawing rail. */
  rail: { height: 36, radius: '6px', icon: 24 },
  /** A segment of a segmented control, 2px inside a `--control-h` strip. */
  segment: { height: 30, radius: '6px' },
  /** A menu row or a list row. */
  row: { height: 32, radius: '6px', icon: 16 },
  /** A text button, select or input of a form (`--control-h`). */
  field: { height: 34, radius: '6px' },
  /** A tab of the dock's strip. */
  tab: { height: 32, radius: '0px', font: '12px / 500' },
  /** A list of rows that opens over the page. */
  menu: { radius: '8px', padding: '6px' },
  /** A popover that holds a form or readings. */
  popover: { radius: '8px', padding: '12px' },
  card: { radius: '8px' },
  dialog: { radius: '12px' },
  /** The head of a group of rows or of a column. */
  head: { font: '11px / 600' },
  /** The title of a dialog or of a popover. */
  title: { font: '15px / 600' },
} as const;

type Prop = 'height' | 'radius' | 'icon' | 'padding' | 'font' | 'hover' | 'selected';

interface Part {
  /** `<screen>: <part>`, the key of `ALLOW`. */
  name: string;
  kind: keyof typeof SCALE;
  sel: string;
  /** Hovering it must paint `--hover`. */
  hover?: boolean;
  /** Hovered before it is measured: the part shows only on hover. */
  reveal?: string;
  /** It is in its pressed or selected state: it must paint `--active`. */
  selected?: boolean;
  /** Its padding, where its kind does not say. */
  padding?: string;
  only?: 'desktop' | 'narrow';
}

/** `<screen>: <part> <prop>` that differs from the scale on purpose. */
const ALLOW: Record<string, string> = {
  'nav row: layout tab radius': 'a folder tab: round at the top only, and it joins the toolbar with the same 8px curve',
  'nav row: trade radius': 'the left half of a split button',
  'nav row: avatar radius': 'the account avatar is a circle',
  'drawing rail: arrow height': 'a 16 by 24 arrow beside its 36px tool',
  'drawing rail: arrow icon': 'a 4 by 8 arrow glyph, not an icon',
  'toolbar: layout picker icon': 'a diagram of the layout (24 by 18), not an icon',
  'layout picker: chosen layout height': 'a 30 by 24 tile of the picker grid, five to a row',
  'layout picker: chosen layout icon': 'a diagram of the layout (24 by 18), not an icon',
  'dock: account button icon': 'the 12px chevron of a drop-down, not an icon',
  'dock: row radius': 'a table row spans the table: square',
  'side panel: close height': 'the 44px touch target of the drawer and phone sheet',
};

/** What a phone alone does differently: its touch targets (tokens.md "Phone"). */
const PHONE_ALLOW: Record<string, string> = {
  'nav row: layout button height': "a phone's 38px nav button",
  'nav row: search height': "a phone's 38px nav button",
  'nav row: connection height': "a phone's 38px nav button",
  'nav row: inbox height': "a phone's 38px nav button",
  'side panel: section button height': "a phone sheet's 34 by 36 touch target",
  'side panel: chosen section height': "a phone sheet's 34 by 36 touch target",
};

interface Measure {
  height: number;
  radius: string;
  padding: string;
  gap: string;
  font: string;
  icon: string;
  background: string;
}

const measure = (page: Page, sel: string): Promise<Measure> =>
  page.locator(sel).filter({ visible: true }).first().evaluate((el) => {
    const cs = getComputedStyle(el);
    const svg = el.querySelector(':scope > svg, :scope > span > svg')?.getBoundingClientRect();
    return {
      height: Math.round(el.getBoundingClientRect().height),
      radius: cs.borderRadius,
      padding: cs.padding,
      gap: cs.gap,
      font: `${cs.fontSize} / ${cs.fontWeight}`,
      icon: svg ? `${Math.round(svg.width)}x${Math.round(svg.height)}` : '-',
      background: cs.backgroundColor,
    };
  });

/** What `var(<name>)` paints on the page. */
const tokenColor = (page: Page, name: string): Promise<string> =>
  page.evaluate((n) => {
    const probe = document.createElement('i');
    probe.style.background = `var(${n})`;
    document.body.append(probe);
    const color = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return color;
  }, name);

function walker(ctx: ScenarioContext) {
  const { page, viewport } = ctx;
  const notes: string[] = [];
  const mismatches: string[] = [];
  const allow = { ...ALLOW, ...(viewport === 'narrow' ? PHONE_ALLOW : {}) };
  let mode = '';

  const allowed = (name: string, prop: Prop): string | undefined => {
    return allow[`${name} ${prop}`];
  };

  const check = (name: string, prop: Prop, got: string | number, want: string | number) => {
    const ok = String(got) === String(want);
    if (ok) return;
    const reason = allowed(name, prop);
    if (reason) notes.push(`    allowed: ${prop} ${got}, not ${want} - ${reason}`);
    else mismatches.push(`${mode} ${name} ${prop}: ${got} (want ${want})`);
  };

  return {
    notes,
    mismatches,
    allow,
    setMode: (m: string) => {
      mode = m;
      notes.push('', `== Flat ${m}`);
    },
    /** Measures each part, then takes the screen's picture. */
    async screen(shot: string, parts: Part[]) {
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      await page.mouse.move(1, 1);
      // Colours fade in (buttons and tabs transition for 0.12s).
      await page.waitForTimeout(300);
      await ctx.screenshot(`${mode}-${shot}`);
      const hover = await tokenColor(page, '--hover');
      const active = await tokenColor(page, '--active');
      for (const p of parts) {
        if (p.only && p.only !== viewport) continue;
        await ctx.step(`${mode} ${p.name}`, async () => {
          if (p.reveal) await page.locator(p.reveal).filter({ visible: true }).first().hover();
          const m = await measure(page, p.sel);
          const want: { height?: number; radius?: string; icon?: number; padding?: string; font?: string } = { ...SCALE[p.kind], ...(p.padding === undefined ? {} : { padding: p.padding }) };
          let hovered = '-';
          if (p.hover) {
            await page.locator(p.sel).filter({ visible: true }).first().hover();
            await page.waitForTimeout(200);
            hovered = (await readStyles(page.locator(p.sel).filter({ visible: true }))).background;
            await page.mouse.move(1, 1);
            await page.waitForTimeout(200);
          }
          notes.push(`${p.name} [${p.kind}] h=${m.height} radius=${m.radius} padding=${m.padding} gap=${m.gap} icon=${m.icon} font=${m.font} bg=${m.background} hover=${hovered}`);
          if (want.height !== undefined) check(p.name, 'height', m.height, want.height);
          if (want.radius !== undefined) check(p.name, 'radius', m.radius, want.radius);
          if (want.padding !== undefined) check(p.name, 'padding', m.padding, want.padding);
          if (want.font !== undefined) check(p.name, 'font', m.font, want.font);
          if (want.icon !== undefined && m.icon !== '-') check(p.name, 'icon', Number(m.icon.split('x')[1]), want.icon);
          if (p.hover) check(p.name, 'hover', hovered, hover);
          if (p.selected) check(p.name, 'selected', m.background, active);
        });
      }
    },
  };
}

const TOPBAR: Part[] = [
  { name: 'nav row: layout button', kind: 'nav', sel: '.topbar-om .layout-name-btn', hover: true },
  { name: 'nav row: layout tab', kind: 'bar', sel: '.topbar-om .layout-tab.selected', only: 'desktop' },
  { name: 'nav row: new tab', kind: 'nav', sel: '.topbar-om .layout-tab-new', hover: true, only: 'desktop' },
  { name: 'nav row: search', kind: 'nav', sel: '.topbar-om .palette-box', hover: true },
  { name: 'nav row: connection', kind: 'nav', sel: '.topbar-om .topbar-nav .conn-btn', hover: true },
  { name: 'nav row: trade', kind: 'nav', sel: '.topbar-om .trade-split-main' },
  { name: 'nav row: inbox', kind: 'nav', sel: '.topbar-om .topbar-nav .inbox-btn', hover: true },
  { name: 'nav row: avatar', kind: 'nav', sel: '.topbar-om .topbar-profile > button' },
  { name: 'toolbar: symbol', kind: 'bar', sel: '.topbar-om .symbol-head > input' },
  { name: 'toolbar: provider', kind: 'bar', sel: '.topbar-om .topbar-scroll .field > select', only: 'desktop' },
  { name: 'toolbar: interval', kind: 'bar', sel: '.topbar-om .ip-quick[aria-pressed="false"]', hover: true, only: 'desktop' },
  { name: 'toolbar: chosen interval', kind: 'bar', sel: '.topbar-om .ip-quick[aria-pressed="true"]', selected: true },
  { name: 'toolbar: chart type', kind: 'bar', sel: '.topbar-om .chart-type-btn', hover: true, only: 'desktop' },
  { name: 'toolbar: layout picker', kind: 'bar', sel: '.topbar-om .layout-btn', hover: true, only: 'desktop' },
  { name: 'toolbar: indicators', kind: 'bar', sel: '.topbar-om .tb-opener-indicators', hover: true },
  { name: 'toolbar: options', kind: 'bar', sel: '.topbar-om .tb-opener-options', hover: true, only: 'desktop' },
  { name: 'toolbar: range', kind: 'bar', sel: '.topbar-om .chart-range-btn', hover: true, only: 'desktop' },
  { name: 'toolbar: pinned button', kind: 'bar', sel: '.topbar-om .topbar-pinned > .tb-panels button', hover: true },
  { name: 'toolbar: open panel', kind: 'bar', sel: '.topbar-om .topbar-pinned .tb-opener.active', selected: true, only: 'desktop' },
];

const RAIL: Part[] = [
  { name: 'drawing rail: tool', kind: 'rail', sel: '.drawing-rail .rail-group > .rail-btn:not(.active)', hover: true, only: 'desktop' },
  { name: 'drawing rail: chosen tool', kind: 'rail', sel: '.drawing-rail .rail-group > .rail-btn.active', selected: true, only: 'desktop' },
  { name: 'drawing rail: arrow', kind: 'rail', sel: '.drawing-rail .rail-chevron', reveal: '.drawing-rail .rail-group', only: 'desktop' },
];

const DRAWER_HEAD: Part[] = [
  { name: 'side panel: section button', kind: 'nav', sel: '#sidebar .drawer-sections .rail-btn:not(.active)', hover: true },
  { name: 'side panel: chosen section', kind: 'nav', sel: '#sidebar .drawer-sections .rail-btn.active', selected: true },
  { name: 'side panel: close', kind: 'nav', sel: '#sidebar .drawer-close', hover: true },
];

export const flatScreens: Scenario = {
  name: 'flat-screens',
  description:
    'The Flat look, picked from the profile menu, measured in Dark and Light: the top bar rows, drawing rail, side panel sections, dock, menus and popovers, Settings and its Backup page, CSV import and Inbox. Each part\'s height, corner, padding, gap, icon box, hover and selected ground and head type go in the checks file, and any that leaves the one scale outside the written allow-list fails the run',
  viewports: ['desktop', 'narrow'],
  async run(ctx) {
    const { page, viewport } = ctx;
    const narrow = viewport === 'narrow';
    const w = walker(ctx);
    const menuButton = page.getByRole('button', { name: 'Menu', exact: true });
    const menu = page.getByRole('dialog', { name: 'Menu' });
    const dialog = settingsDialog(page);
    const closeSidebar = async () => {
      if (narrow) await page.keyboard.press('Escape');
      else await page.getByRole('button', { name: 'Close sidebar' }).click();
      await page.locator('#sidebar').waitFor({ state: 'detached' });
    };

    await ctx.step('open the app with no alerts', async () => {
      await page.goto('/');
      // The server keeps alerts between viewports and scenarios: a popup would cover the page.
      await page.evaluate(async () => {
        const list = (await (await fetch('/api/alerts')).json()) as { alerts: Array<{ id: string }> };
        for (const a of list.alerts) await fetch(`/api/alerts/${encodeURIComponent(a.id)}`, { method: 'DELETE', headers: { 'content-type': 'application/json' } });
      });
      await page.reload();
      await ctx.waitForChart();
    });
    await ctx.step('pick the Flat look from the profile menu', async () => {
      await menuButton.click();
      await menu.getByRole('button', { name: /^Look/ }).click();
      await page.getByRole('menuitemradio', { name: 'Flat', exact: true }).click();
      await page.waitForFunction(() => document.documentElement.getAttribute('data-look') === 'flat');
    });

    for (const mode of ['dark', 'light'] as const) {
      w.setMode(mode);
      await ctx.step(`pick ${mode}`, async () => {
        await openSettings(page);
        await dialog.getByLabel(mode === 'dark' ? /^Dark/ : /^Light/).check();
        await page.waitForFunction((m) => document.documentElement.getAttribute('data-mode') === m, mode);
        await page.keyboard.press('Escape');
        await dialog.waitFor({ state: 'detached' });
      });

      await w.screen('chart', [...TOPBAR.filter((p) => p.name !== 'toolbar: open panel'), ...RAIL]);

      await ctx.step('profile menu and Look', async () => {
        await menuButton.click();
        await menu.getByRole('button', { name: /^Look/ }).click();
        await page.locator('.profile-submenu').waitFor();
      });
      await w.screen('menu-look', [
        { name: 'profile menu: popover', kind: 'menu', sel: '.profile-menu' },
        { name: 'profile menu: Settings row', kind: 'row', padding: '0px 8px', sel: '.profile-menu .more-row > button', hover: true },
        { name: 'profile menu: Import row', kind: 'row', padding: '0px 8px', sel: '.profile-menu .more-row:nth-child(2) > button', hover: true },
        { name: 'profile menu: Help row', kind: 'row', padding: '0px 8px', sel: '.profile-menu .more-row > a.help-link', hover: true },
        { name: 'profile menu: GitHub row', kind: 'row', padding: '0px 8px', sel: '.profile-menu .more-row > a.footer-community', hover: true },
        { name: 'profile menu: group head', kind: 'head', sel: '.profile-menu .profile-heading' },
        { name: 'profile menu: Appearance row', kind: 'row', padding: '0px 8px', sel: '.profile-menu .profile-appearance .profile-item', hover: true },
        { name: 'look submenu: popover', kind: 'menu', sel: '.profile-submenu' },
        { name: 'look submenu: row', kind: 'row', padding: '0px 8px', sel: '.profile-submenu .profile-item', hover: true },
      ]);
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
      await menu.waitFor({ state: 'detached' });

      await ctx.step('layout menu', () => page.locator('.topbar-om .layout-name-btn').click());
      await w.screen('layout-menu', [
        { name: 'layout menu: popover', kind: 'menu', sel: '.lm-menu' },
        { name: 'layout menu: row', kind: 'row', padding: '0px 8px', sel: '.lm-menu button.lm-item:not(.lm-current)', hover: true },
        { name: 'layout menu: current layout', kind: 'row', padding: '0px 8px', sel: '.lm-menu .lm-current', selected: true },
        { name: 'layout menu: switch row', kind: 'row', padding: '0px 8px', sel: '.lm-menu .lm-row' },
        { name: 'layout menu: group head', kind: 'head', sel: '.lm-menu .lm-heading' },
      ]);
      await page.keyboard.press('Escape');

      // A phone has no chart type button on its toolbar.
      if (!narrow) {
        await ctx.step('chart type menu', () => page.locator('.topbar-om .chart-type-btn').click());
        await w.screen('chart-type', [
          { name: 'chart type menu: popover', kind: 'menu', sel: '.chart-type-pop' },
          { name: 'chart type menu: row', kind: 'row', padding: '0px 8px', sel: '.chart-type-pop [aria-checked="false"]', hover: true },
          { name: 'chart type menu: chosen row', kind: 'row', sel: '.chart-type-pop [aria-checked="true"]', selected: true },
        ]);
        await page.keyboard.press('Escape');
      }

      await ctx.step('Panels menu', () => page.locator('.topbar-om .tb-panels > button').click());
      await w.screen('panels', [
        { name: 'Panels menu: popover', kind: 'menu', sel: '.tb-panels-menu' },
        { name: 'Panels menu: row', kind: 'row', padding: '0px 8px', sel: '.tb-panels-row[aria-pressed="false"]', hover: true },
        { name: 'Panels menu: group head', kind: 'head', sel: '.tb-panels-heading' },
      ]);
      await page.keyboard.press('Escape');

      if (!narrow) {
        await ctx.step('layout picker', () => page.locator('.topbar-om .layout-btn').click());
        await w.screen('layout-picker', [
          { name: 'layout picker: popover', kind: 'popover', sel: '.topbar-om .layout-menu' },
          { name: 'layout picker: group head', kind: 'head', sel: '.layout-menu .layout-heading' },
          { name: 'layout picker: chosen layout', kind: 'nav', sel: '.layout-menu .layout-option.selected', selected: true },
          { name: 'layout picker: button', kind: 'field', sel: '.layout-menu .layout-copy' },
        ]);
        await page.keyboard.press('Escape');
      } else {
        await ctx.step('More menu', () => page.getByRole('button', { name: 'More', exact: true }).click());
        await w.screen('more', [
          { name: 'More menu: popover', kind: 'menu', sel: '.topbar-more-pop' },
          { name: 'More menu: Range', kind: 'row', sel: '.topbar-more-pop .chart-range > button', hover: true },
        ]);
      }

      await ctx.step('Range panel', async () => {
        await page.getByRole('button', { name: 'Range', exact: true }).click();
        await page.getByRole('dialog', { name: 'Chart range' }).waitFor();
      });
      await w.screen('range', [
        { name: 'Range panel: popover', kind: 'popover', sel: '.chart-range-panel' },
        { name: 'Range panel: head', kind: 'head', sel: '.chart-range-panel .time-range-label' },
        { name: 'Range panel: date', kind: 'field', sel: '.chart-range-panel input' },
        { name: 'Range panel: preset', kind: 'field', sel: '.chart-range-panel .time-range-fields > button' },
        { name: 'Range panel: Cancel', kind: 'field', sel: '.chart-range-actions > button:not(.primary)' },
        { name: 'Range panel: Apply', kind: 'field', sel: '.chart-range-actions > button.primary' },
      ]);
      await page.keyboard.press('Escape');
      if (narrow) await page.keyboard.press('Escape');

      await ctx.step('connection list', () => page.locator('.topbar-om .topbar-nav .conn-btn').click());
      await w.screen('connections', [
        { name: 'connection list: popover', kind: 'popover', sel: '.conn-pop' },
        { name: 'connection list: title', kind: 'title', sel: '.conn-title' },
        { name: 'connection list: head button', kind: 'nav', sel: '.conn-head .conn-test' },
      ]);
      await page.keyboard.press('Escape');

      await ctx.step('watchlist', async () => {
        await showSideSection(page, 'Watchlist', narrow);
        await page.locator('.wl-row:not(.wl-head) .wl-quote', { hasText: /\d/ }).first().waitFor();
      });
      await w.screen('watchlist', [
        ...DRAWER_HEAD,
        ...TOPBAR.filter((p) => p.name === 'toolbar: open panel'),
        { name: 'watchlist: title', kind: 'head', sel: '.watchlist .sidebar-title' },
        { name: 'watchlist: title button', kind: 'nav', sel: '.watchlist .wl-actions > button', hover: true },
        { name: 'watchlist: list select', kind: 'field', sel: '.watchlist .form-row > select' },
        { name: 'watchlist: list button', kind: 'field', sel: '.watchlist .form-row > button', hover: true },
        { name: 'watchlist: column head', kind: 'head', sel: '.watchlist .wl-head' },
        { name: 'watchlist: section head', kind: 'head', sel: '.wl-section-head' },
        { name: 'watchlist: row', kind: 'row', sel: '.wl-section .wl-row:not(.active)', hover: true },
        { name: 'watchlist: chosen row', kind: 'row', sel: '.wl-section .wl-row.active', selected: true },
        { name: 'watchlist: symbol card', kind: 'card', sel: '.symbol-card' },
      ]);

      await ctx.step('data and library', () => showSideSection(page, 'Data and library', narrow));
      await w.screen('data', [
        { name: 'data: section head', kind: 'head', sel: '#sidebar .sidebar-title' },
        { name: 'data: button', kind: 'field', sel: '#sidebar .sidebar-section .form-row > button' },
        { name: 'data: quiet button', kind: 'field', sel: '#sidebar .sidebar-section .form-row > button.ghost', hover: true },
      ]);

      await ctx.step('indicators', () => showSideSection(page, 'Indicators', narrow));
      await w.screen('indicators', [
        { name: 'indicators: section head', kind: 'head', sel: '#sidebar .sidebar-title' },
        { name: 'indicators: card', kind: 'card', sel: '#sidebar .indicator-item' },
        { name: 'indicators: card button', kind: 'nav', sel: '#sidebar .indicator-head button.ghost', hover: true },
        { name: 'indicators: add button', kind: 'field', sel: '#sidebar .add-indicator-row > button' },
      ]);

      await ctx.step('objects', () => showSideSection(page, 'Objects', narrow));
      await w.screen('objects', [
        { name: 'objects: section head', kind: 'head', sel: '#sidebar .sidebar-title' },
        { name: 'objects: group head', kind: 'head', sel: '#sidebar h3.object-group' },
        { name: 'objects: row button', kind: 'nav', sel: '#sidebar .object-actions > button', hover: true },
      ]);

      await ctx.step('alerts', () => showSideSection(page, 'Alerts', narrow));
      await w.screen('alerts', [
        { name: 'alerts: create button', kind: 'field', sel: '#sidebar .alerts-when' },
        { name: 'alerts: search', kind: 'nav', sel: '#sidebar .alerts-search' },
        { name: 'alerts: tool button', kind: 'nav', sel: '#sidebar .alerts-tool', hover: true },
        { name: 'alerts: tab strip', kind: 'field', sel: '#sidebar .alerts-tabs' },
        { name: 'alerts: chosen tab', kind: 'segment', sel: '#sidebar .alerts-tabs > [aria-pressed="true"]', selected: true },
        { name: 'alerts: other tab', kind: 'segment', sel: '#sidebar .alerts-tabs > [aria-pressed="false"]', hover: true },
      ]);
      await closeSidebar();

      const dockTab = page.locator('.dock-tab', { hasText: 'Balances' });
      await ctx.step('dock', () => dockTab.click());
      await w.screen('dock', [
        { name: 'dock: tab', kind: 'tab', sel: '.dock-tab:not(.active)' },
        { name: 'dock: chosen tab', kind: 'tab', sel: '.dock-tab.active' },
        { name: 'dock: account button', kind: 'nav', sel: '.dock-tabs .paper-pill', hover: true },
        { name: 'dock: strip button', kind: 'nav', sel: '.dock-tabs > button.icon', hover: true },
        { name: 'dock: column head', kind: 'head', sel: '.dock table.data-table th' },
        { name: 'dock: row', kind: 'row', sel: '.dock table.data-table tbody tr' },
      ]);
      await ctx.step('backtest form', async () => {
        await page.locator('.dock-tab', { hasText: 'Backtest' }).click();
        await page.getByLabel('Strategy').waitFor();
      });
      await w.screen('backtest', [
        { name: 'backtest form: select', kind: 'field', sel: '.dock .form-field select' },
        { name: 'backtest form: input', kind: 'field', sel: '.dock .form-field input[type="number"]' },
        { name: 'backtest form: preset', kind: 'field', sel: '.dock .time-range-fields > button' },
        { name: 'backtest form: Run', kind: 'field', sel: '.dock button.primary' },
      ]);
      await page.locator('.dock-tabs > button[title="Collapse"]').click();

      await ctx.step('Settings', () => openSettings(page));
      await w.screen('settings', [
        { name: 'Settings: dialog', kind: 'dialog', sel: '.modal.settings-dialog' },
        { name: 'Settings: title', kind: 'title', sel: '.settings-page-head h2' },
        { name: 'Settings: close', kind: 'nav', sel: '.settings-page-head button.icon', hover: true },
        { name: 'Settings: group head', kind: 'head', sel: '.settings-nav-label', only: 'desktop' },
        { name: 'Settings: page', kind: 'row', padding: '0px 8px', sel: 'button.settings-nav-item:not([aria-current])', hover: true },
        { name: 'Settings: chosen page', kind: 'row', padding: '0px 8px', sel: '.settings-nav-item[aria-current]', selected: true },
        { name: 'Settings: card', kind: 'card', sel: '.settings-card' },
      ]);
      // The notice of a waiting restore is shown from a stubbed status: nothing is uploaded to the server.
      await ctx.step('Settings, Backup with a restore waiting', async () => {
        const waiting = { format: 1, app: 'vost', version: '0.0.0', created: '2026-01-01T00:00:00Z', files: 3, bytes: 1024 };
        await page.route('**/api/backup/status', (route) => route.fulfill({ json: { files: 3, bytes: 1024, pending: waiting } }));
        await settingsPage(page, 'Backup');
        await dialog.getByRole('button', { name: 'Cancel restore' }).waitFor();
      });
      await w.screen('settings-backup', [
        { name: 'Backup: notice', kind: 'card', sel: '.settings-notice' },
        { name: 'Backup: Cancel restore', kind: 'field', sel: '.settings-notice > button' },
        { name: 'Backup: card', kind: 'card', sel: '.settings-card' },
        { name: 'Backup: Download', kind: 'field', sel: '.settings-backup-row > a.settings-button' },
        { name: 'Backup: Restore', kind: 'field', sel: '.settings-backup-row > button' },
      ]);
      await page.unroute('**/api/backup/status');
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'detached' });

      await ctx.step('CSV import', async () => {
        await menuButton.click();
        await menu.getByRole('button', { name: /Import/ }).click();
        await page.locator('.modal .dropzone').waitFor();
      });
      await w.screen('csv-import', [
        { name: 'CSV import: dialog', kind: 'dialog', sel: '.modal' },
        { name: 'CSV import: title', kind: 'title', sel: '.modal-head h2' },
        { name: 'CSV import: close', kind: 'nav', sel: '.modal-head button.icon', hover: true },
        { name: 'CSV import: drop area', kind: 'card', sel: '.modal .dropzone' },
        { name: 'CSV import: footer button', kind: 'field', sel: '.modal-foot > button:not(.primary)' },
        { name: 'CSV import: confirm', kind: 'field', sel: '.modal-foot > button.primary' },
      ]);
      await ctx.step('close CSV import', async () => {
        await page.keyboard.press('Escape');
        await page.locator('.modal').waitFor({ state: 'detached' });
      });

      await ctx.step('Inbox', () => page.getByRole('button', { name: 'Inbox', exact: true }).click());
      await w.screen('inbox', [
        { name: 'Inbox: dialog', kind: 'dialog', sel: '.modal' },
        { name: 'Inbox: title', kind: 'title', sel: '.modal-head h2' },
        { name: 'Inbox: close', kind: 'nav', sel: '.modal-head button.icon', hover: true },
        { name: 'Inbox: footer button', kind: 'field', sel: '.modal-foot > button' },
      ]);
      await ctx.step('close Inbox', async () => {
        await page.keyboard.press('Escape');
        await page.locator('.modal').waitFor({ state: 'detached' });
      });
    }

    await ctx.writeText(
      'checks',
      [
        'The scale:',
        ...Object.entries(SCALE).map(([kind, want]) => `  ${kind}: ${Object.entries(want).map(([k, v]) => `${k} ${v}`).join(', ')}`),
        'Hover paints --hover and the pressed or selected state --active.',
        '',
        'Allow-list:',
        ...Object.entries(w.allow).map(([k, why]) => `  ${k} - ${why}`),
        ...w.notes,
        '',
        `mismatches: ${w.mismatches.length}`,
        ...w.mismatches,
      ].join('\n') + '\n',
    );
    await ctx.step('no mismatch outside the allow-list', async () => expectStyle([], `mismatches (see flat-screens-checks-${viewport}.txt)`, w.mismatches.length, 0));
  },
};
