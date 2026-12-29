import { readFileSync } from 'node:fs';
import type { Locator, Page } from 'playwright';
import type { Scenario } from '../scenario.ts';
import { showSideSection } from '../side-panel.ts';
import { setPineSource } from '../pine-editor.ts';
import { pickTimeframe } from '../topbar.ts';

const fixture = readFileSync(new URL('../../../client/src/lib/pine/fixtures/pane-legend.pine', import.meta.url), 'utf8');

interface Counts {
  /** Chart panes (the price pane plus every sub pane). */
  panes: number;
  /** Pane legends (one per sub pane). */
  legends: number;
  /** Pixels of the EMA's colour on the chart canvases: 0 when its series is not drawn. */
  emaPixels: number;
  legendTexts: string[];
}

/** What the chart draws, from the DOM and the canvases; `emaColor` is the EMA swatch's colour. */
async function count(page: Page, emaColor: string): Promise<Counts> {
  return page.evaluate((hex) => {
    const rgb = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    let emaPixels = 0;
    for (const c of document.querySelectorAll<HTMLCanvasElement>('.chart-container canvas')) {
      const ctx = c.getContext('2d');
      if (!ctx || c.width === 0 || c.height === 0) continue;
      const d = ctx.getImageData(0, 0, c.width, c.height).data;
      for (let i = 0; i < d.length; i += 4) if (d[i] === rgb[0] && d[i + 1] === rgb[1] && d[i + 2] === rgb[2] && d[i + 3] > 200) emaPixels++;
    }
    const rows = [...document.querySelectorAll('.chart-container table tr')].filter((tr) => tr.querySelector('canvas'));
    const legendTexts = [...document.querySelectorAll('.pane-legend')].map((l) => (l.textContent ?? '').replace(/\s+/g, ' ').trim());
    return { panes: rows.length, legends: legendTexts.length, emaPixels, legendTexts };
  }, emaColor);
}

/** The colour of an indicator's swatch in the sidebar, as `#rrggbb`. */
const swatchColor = (item: Locator) =>
  item.locator('.indicator-color').evaluate((el) => {
    const m = /rgb\((\d+), (\d+), (\d+)\)/.exec(getComputedStyle(el).backgroundColor)!;
    return '#' + [m[1], m[2], m[3]].map((n) => Number(n).toString(16).padStart(2, '0')).join('');
  });

/** The pixels of `hex` on the price pane: how many, where (a hash), the widest run of empty columns and the fullest row. */
async function lineShape(page: Page, hex: string): Promise<{ count: number; hash: number; gap: number; longestRow: number }> {
  return page.evaluate((h) => {
    const rgb = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
    const canvases = [...document.querySelectorAll<HTMLCanvasElement>('.chart-container canvas')].filter((c) => c.width > 0 && c.height > 0);
    const widest = Math.max(...canvases.map((c) => c.width));
    const columns = new Set<number>();
    let count = 0;
    let hash = 0;
    let longestRow = 0;
    for (const c of canvases.filter((x) => x.width === widest)) {
      const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
      const rows = new Map<number, number>();
      for (let i = 0; i < d.length; i += 4) {
        if (d[i] !== rgb[0] || d[i + 1] !== rgb[1] || d[i + 2] !== rgb[2] || d[i + 3] <= 200) continue;
        const [x, y] = [(i / 4) % c.width, Math.floor(i / 4 / c.width)];
        count++;
        hash = (hash * 31 + i) | 0;
        columns.add(x);
        rows.set(y, (rows.get(y) ?? 0) + 1);
      }
      longestRow = Math.max(longestRow, ...rows.values());
    }
    const xs = [...columns].sort((a, b) => a - b);
    const gap = xs.reduce((most, x, i) => (i === 0 ? 0 : Math.max(most, x - xs[i - 1] - 1)), 0);
    return { count, hash, gap, longestRow };
  }, hex);
}

export const indicatorSettings: Scenario = {
  name: 'indicator-settings',
  description:
    'Indicator settings: the gear opens a dialog with a Template row and Source, Style and Visibility tabs; edits are live and closing keeps them; search filters rows, a help popover opens and closes, the dialog pops out, drags and leaves the chart usable; a template is saved, applied, overwritten after a confirm and deleted; the Style tab restyles each plot; a length edit shows on the chart, an out-of-range value is refused, All intervals is switched off and the interval checklist opens, scrolls and closes alone, an EMA shown on 1h only is gone on a minute chart, an RSI shown on 1d only drops its pane there; Use these settings for new ones starts a new EMA and Reset to original settings goes back; VWAP and a Pine script; desktop and 360 px',
  viewports: ['desktop', 'narrow'],
  async run(ctx) {
    const { page, viewport } = ctx;
    const narrow = viewport === 'narrow';
    const log: string[] = [];
    const check = (label: string, ok: boolean, detail = '') => {
      log.push(`${ok ? 'ok  ' : 'FAIL'} ${label}${detail ? ` - ${detail}` : ''}`);
      if (!ok) throw new Error(`check failed: ${label} ${detail} :: ${log.slice(-3).join(' // ')}`);
    };
    const dlg = page.locator('.modal').filter({ has: page.getByRole('tab', { name: 'Visibility' }) });
    const row = (name: string) => page.locator('.indicator-item').filter({ hasText: name });
    const gear = (name: string) => page.getByRole('button', { name: `Settings ${name}` });
    const closeDialog = async () => {
      await dlg.getByTitle('Close (Esc)').click();
      await dlg.waitFor({ state: 'detached' });
    };
    const templateRow = () => dlg.getByRole('button', { name: /^Template: / });
    const templateMenu = page.getByRole('menu', { name: 'Templates' });
    const menuItem = async (name: string) => {
      await templateRow().click();
      await templateMenu.getByRole('menuitem', { name, exact: true }).click();
    };
    const timeframe = async (tf: string) => {
      await pickTimeframe(page, tf);
      await page.waitForTimeout(1500);
    };
    const allIntervals = dlg.getByRole('switch', { name: 'All intervals', exact: true });
    const intervalsButton = dlg.getByRole('button', { name: /^Intervals: / });
    const checklist = page.getByRole('dialog', { name: 'Intervals', exact: true });
    const box = (label: string) => checklist.getByRole('checkbox', { name: label, exact: true });
    const ticked = () => checklist.locator('label').filter({ has: page.locator('input:checked') }).allTextContents();
    let emaColor = '';
    let basePanes = 0;
    const counts = async (label: string) => {
      await page.waitForTimeout(400);
      const c = await count(page, emaColor);
      log.push(`${label}: panes=${c.panes} legends=${c.legends} emaPixels=${c.emaPixels} [${c.legendTexts.join(' | ')}]`);
      return c;
    };

    await ctx.step('open app', async () => {
      if ((await ctx.settings.get('prefs.v1')) === null) {
        await ctx.settings.put('prefs.v1', { providerId: 'demo', symbol: 'DEMO', timeframe: '1d', dockHeight: 120, indicators: [] });
      }
      await page.goto('/');
    });
    await ctx.waitForChart();

    if (narrow) {
      await page.setViewportSize({ width: 360, height: 740 });
      await ctx.step('the dialog fits 360 px', async () => {
        await showSideSection(page, 'Indicators', true);
        await page.locator('#add-indicator-select').selectOption('ema');
        await gear('Exponential moving average').click();
        await dlg.waitFor();
        const d = await dlg.boundingBox();
        check('the dialog fits 360 px', !!d && d.x >= 0 && d.x + d.width <= 360, `x=${d?.x} width=${d?.width}`);
        check('nothing overflows sideways', await dlg.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
        await ctx.screenshot('inputs');
        await dlg.getByRole('button', { name: 'Help: Length' }).click();
        const pop = page.getByRole('dialog', { name: 'Length' });
        await pop.waitFor();
        const pb = await pop.boundingBox();
        check('the help popover fits 360 px', !!pb && pb.x >= 0 && pb.x + pb.width <= 360, `x=${pb?.x} width=${pb?.width}`);
        await ctx.screenshot('help');
        await page.keyboard.press('Escape');
        await pop.waitFor({ state: 'detached' });
        await dlg.getByRole('tab', { name: 'Style' }).click();
        await page.waitForTimeout(400);
        await ctx.screenshot('style');
        await dlg.getByRole('button', { name: 'EMA colour' }).click();
        check('the colour popover fits 360 px', await dlg.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
        await ctx.screenshot('style-color');
        await dlg.getByRole('tab', { name: 'Visibility' }).click();
        await ctx.screenshot('visibility');
        await allIntervals.click();
        await intervalsButton.click();
        await checklist.waitFor();
        const lb = await checklist.boundingBox();
        check('the interval checklist fits 360 px', !!lb && lb.x >= 0 && lb.x + lb.width <= 360 && lb.y >= 0 && lb.y + lb.height <= 740, JSON.stringify(lb));
        await ctx.screenshot('visibility-list');
        await page.keyboard.press('Escape');
        await checklist.waitFor({ state: 'detached' });
        check('Escape closed the checklist alone', await dlg.isVisible());
        await allIntervals.click();
        await templateRow().click();
        await templateMenu.waitFor();
        const mb = await templateMenu.boundingBox();
        check('the Template menu fits 360 px', !!mb && mb.x >= 0 && mb.x + mb.width <= 360, `x=${mb?.x} width=${mb?.width}`);
        await ctx.screenshot('template-menu');
        await page.keyboard.press('Escape');
        await templateMenu.waitFor({ state: 'detached' });
        check('Escape closed the menu alone', await dlg.isVisible());
        await page.keyboard.press('Escape');
        await dlg.waitFor({ state: 'detached' });
      });
      await ctx.writeText('checks', log.join('\n') + '\n');
      return;
    }

    const closeEditor = async () => {
      await setPineSource(page, fixture);
      await page.locator('.pine-error').waitFor({ state: 'detached' });
      await page.getByRole('button', { name: 'Close Pine editor' }).click();
      await page.getByRole('region', { name: 'Pine editor' }).waitFor({ state: 'detached' });
    };
    await ctx.step('add an EMA, an RSI and a Pine script with a sub pane', async () => {
      await showSideSection(page, 'Indicators', false);
      for (const kind of ['ema', 'rsi']) await page.locator('#add-indicator-select').selectOption(kind);
      emaColor = await swatchColor(row('Exponential moving average'));
      await page.locator('#add-indicator-select').selectOption('pine');
      await closeEditor();
      await page.locator('.pane-legend').nth(1).waitFor();
      await page.waitForTimeout(800);
      const c = await counts('baseline on 1d');
      basePanes = c.panes;
      check('baseline: RSI and Pine legends, the EMA drawn', c.legends === 2 && c.panes >= 3 && c.emaPixels > 0);
    });
    await ctx.screenshot('chart');

    await ctx.step('the gear opens the dialog titled EMA with a Template row and Source, Style and Visibility tabs', async () => {
      const g = gear('Exponential moving average');
      check('gear title is Settings', (await g.getAttribute('title')) === 'Settings');
      await g.click();
      await dlg.waitFor();
      check('titled EMA', (await dlg.locator('.modal-head h2').textContent()) === 'EMA');
      const tabs = await dlg.getByRole('tab').allTextContents();
      check('tabs Source, Style, Visibility', tabs.join(',') === 'Source,Style,Visibility', tabs.join(','));
      check('no template', (await templateRow().textContent())?.startsWith('No template') === true);
      check('no OK or Cancel', (await dlg.getByRole('button', { name: /^(OK|Cancel)$/ }).count()) === 0);
    });

    await ctx.step('a length edit shows on the chart and in the row; an out-of-range value is refused', async () => {
      const before = (await counts('before length edit')).emaPixels;
      await dlg.getByLabel('Length', { exact: true }).fill('20');
      await page.waitForTimeout(500);
      const rowLen = await row('Exponential moving average').getByLabel('Length').inputValue();
      check('the row follows the dialog', rowLen === '20', rowLen);
      const after = (await counts('after length 20')).emaPixels;
      check('the chart redrew the EMA', after > 0 && after !== before, `${before} -> ${after}`);
      await dlg.getByLabel('Length', { exact: true }).fill('0');
      const msg = await dlg.getByRole('alert').textContent();
      check('0 is refused in place', /Enter a number from 1 to 2000/.test(msg ?? ''), msg ?? '');
      check('the row keeps 20', (await row('Exponential moving average').getByLabel('Length').inputValue()) === '20');
      await ctx.screenshot('inputs-refused');
      await dlg.getByLabel('Length', { exact: true }).fill('20');
      await ctx.screenshot('inputs');
    });

    const rowLength = () => row('Exponential moving average').getByLabel('Length').inputValue();
    await ctx.step('closing and Escape keep the edits', async () => {
      await dlg.getByLabel('Length', { exact: true }).fill('77');
      await closeDialog();
      check('the close button kept 77', (await rowLength()) === '77', await rowLength());
      await gear('Exponential moving average').click();
      await dlg.getByLabel('Length', { exact: true }).fill('55');
      await page.keyboard.press('Escape');
      await dlg.waitFor({ state: 'detached' });
      check('Escape kept 55', (await rowLength()) === '55', await rowLength());
    });

    await ctx.step('a help popover opens from the keyboard, links to the guide and closes alone', async () => {
      await gear('Exponential moving average').click();
      const help = dlg.getByRole('button', { name: 'Help: Length' });
      const pop = page.getByRole('dialog', { name: 'Length' });
      await help.focus();
      await page.keyboard.press('Enter');
      await pop.waitFor();
      const href = await pop.getByRole('link', { name: 'Learn more' }).getAttribute('href');
      check('Learn more links the guide', href === '/docs/charts.html#moving-average-length', href ?? '');
      await ctx.screenshot('help');
      await page.keyboard.press('Escape');
      await pop.waitFor({ state: 'detached' });
      check('Escape closed the popover, not the dialog', await dlg.isVisible());
      check('focus is back on the ?', await help.evaluate((el) => el === document.activeElement));
      await page.keyboard.press('Space');
      await pop.waitFor();
      await dlg.locator('.modal-head h2').click();
      await pop.waitFor({ state: 'detached' });
      check('a click outside closed it', await dlg.isVisible());
    });

    await ctx.step('search filters the rows of the open tab', async () => {
      await dlg.getByRole('button', { name: 'Search settings' }).click();
      const field = dlg.getByRole('textbox', { name: 'Search settings' });
      await field.fill('LEN');
      check('Length stays, whatever the case', (await dlg.getByLabel('Length', { exact: true }).count()) === 1);
      await dlg.getByRole('tab', { name: 'Style' }).click();
      check('no Style row matches', (await dlg.getByText('No settings on this tab match the search.').count()) === 1);
      await field.fill('in legend');
      check('the two legend rows', (await dlg.locator('.ds-panel .ds-row').count()) === 2);
      await ctx.screenshot('search');
      await field.press('Escape');
      await field.waitFor({ state: 'detached' });
      check('Escape closed the search alone', await dlg.isVisible());
      check('all rows are back', (await dlg.locator('.ds-panel .ds-row').count()) === 11);
      await dlg.getByRole('tab', { name: 'Source' }).click();
    });

    await ctx.step('a template is saved, applied, overwritten after a confirm and deleted', async () => {
      await dlg.getByLabel('Length', { exact: true }).fill('34');
      await menuItem('+ Save as template...');
      await page.getByRole('textbox', { name: 'Template name' }).fill('Swing');
      await page.keyboard.press('Enter');
      check('the row names it', (await templateRow().textContent())?.startsWith('Swing') === true);
      await dlg.getByLabel('Length', { exact: true }).fill('55');
      check('an edit leaves no template', (await templateRow().textContent())?.startsWith('No template') === true);
      await templateRow().click();
      await ctx.screenshot('template-menu');
      await templateMenu.getByRole('menuitem', { name: 'Swing', exact: true }).click();
      await page.waitForTimeout(300);
      check('applying brings back 34', (await dlg.getByLabel('Length', { exact: true }).inputValue()) === '34' && (await rowLength()) === '34');
      await ctx.screenshot('template-applied');
      await dlg.getByLabel('Length', { exact: true }).fill('89');
      await menuItem('+ Save as template...');
      await page.getByRole('textbox', { name: 'Template name' }).fill('Swing');
      await page.keyboard.press('Enter');
      await ctx.screenshot('template-overwrite');
      await page.getByRole('button', { name: 'Overwrite' }).click();
      check('overwritten and named', (await templateRow().textContent())?.startsWith('Swing') === true);
      await page.waitForTimeout(600);
      const stored = ((await ctx.settings.get('prefs.v1')) as { indicatorTemplates?: any }).indicatorTemplates;
      check('the template is stored once, with 89', stored?.ema?.length === 1 && stored.ema[0].params.length === 89, JSON.stringify(stored));
      await templateRow().click();
      await templateMenu.getByRole('menuitem', { name: 'Delete template Swing' }).click();
      check('deleted', (await templateMenu.getByText('No saved templates').count()) === 1);
      await page.keyboard.press('Escape');
      await templateMenu.waitFor({ state: 'detached' });
    });

    await ctx.step('popped out, the panel is dragged, stays in the window and leaves the chart usable', async () => {
      await dlg.getByRole('button', { name: 'Pop out' }).click();
      check('not modal', (await dlg.getAttribute('aria-modal')) === 'false' && (await page.locator('.modal-overlay').count()) === 0);
      const head = (await dlg.locator('.modal-head h2').boundingBox())!;
      await page.mouse.move(head.x + 5, head.y + head.height / 2);
      await page.mouse.down();
      await page.mouse.move(5000, -500, { steps: 4 });
      await page.mouse.up();
      const size = page.viewportSize()!;
      const b = (await dlg.boundingBox())!;
      check('kept inside the window', b.x >= 0 && b.y >= 0 && b.x + b.width <= size.width + 1 && b.y + b.height <= size.height + 1, JSON.stringify(b));
      const chart = (await page.locator('.chart-container').boundingBox())!;
      const hit = await page.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest('.chart-container'), [chart.x + 60, chart.y + chart.height / 2]);
      check('the chart takes the pointer', hit);
      await page.mouse.move(chart.x + 60, chart.y + chart.height / 2);
      await page.mouse.down();
      await page.mouse.move(chart.x + 260, chart.y + chart.height / 2, { steps: 4 });
      await page.mouse.up();
      check('the panel stays open while the chart is dragged', await dlg.isVisible());
      await ctx.screenshot('popped-out');
      await dlg.getByRole('button', { name: 'Dock dialog' }).click();
      check('back to a dialog', (await dlg.getAttribute('aria-modal')) === 'true' && (await page.locator('.modal-overlay').count()) === 1);
      await dlg.getByLabel('Length', { exact: true }).fill('20');
      await closeDialog();
    });

    const choose = async (name: string, option: string | RegExp) => {
      await dlg.getByRole('combobox', { name, exact: true }).click();
      await page.getByRole('listbox', { name, exact: true }).getByRole('option', { name: option }).click();
    };
    const openVwap = async () => {
      await page.getByRole('button', { name: 'Settings VWAP' }).click();
      await dlg.waitFor();
    };
    const sectionHeads = () => dlg.locator('.ds-panel .ds-section').evaluateAll((els) => els.map((e) => (e.firstChild?.textContent ?? '').trim()));
    const vwapRows = (name: string) => dlg.getByRole('spinbutton', { name, exact: true }).count();
    const vwapLegend = async () => (await page.locator('.legend-row').allTextContents()).find((r) => r.startsWith('VWAP'))?.replace(/\s+/g, ' ').trim() ?? '';

    /** Hides or shows every indicator but the VWAP, so that its captures show it alone. */
    const others = async (title: 'Hide' | 'Show') => {
      for (const item of await page.locator('.indicator-item').filter({ hasNotText: 'VWAP' }).all()) await item.getByTitle(title, { exact: true }).click();
    };
    await ctx.step('the Source tab of VWAP', async () => {
      await timeframe('1h');
      await page.locator('#add-indicator-select').selectOption('vwap');
      await others('Hide');
      await page.getByRole('button', { name: '5D', exact: true }).click();
      await openVwap();
      const heads = await sectionHeads();
      check('the four sections', heads.join(',') === 'Calculation,Display,Bands', heads.join(','));
      check('no Momentum length in Line style with direction off', (await vwapRows('Momentum length')) === 0);
      check('no band multipliers with Bands off', (await vwapRows('Band 1')) === 0);
      check('a new VWAP reads Session Typical', /^VWAP Session Typical/.test(await vwapLegend()), await vwapLegend());
      await choose('Style', 'Momentum fill');
      await dlg.getByRole('switch', { name: 'Color by direction', exact: true }).click();
      const all = await sectionHeads();
      check('Calculation, Display, Colors, Bands', all.join(',') === 'Calculation,Display,Colors,Bands', all.join(','));
      check('Momentum length 9', (await dlg.getByRole('spinbutton', { name: 'Momentum length' }).inputValue()) === '9');
      await page.waitForTimeout(500);
      await ctx.screenshot('vwap-source');
    });

    await ctx.step('the Source and Anchor period lists', async () => {
      await dlg.getByRole('combobox', { name: 'Source', exact: true }).click();
      const sources = page.getByRole('listbox', { name: 'Source', exact: true });
      check('five sources', (await sources.getByRole('option').count()) === 5);
      check('Typical is described and ticked', (await sources.getByRole('option', { selected: true }).textContent()) === 'TypicalAverage of the high, low and close✓');
      await ctx.screenshot('vwap-source-list');
      await page.keyboard.press('Escape');
      await sources.waitFor({ state: 'detached' });
      check('Escape closed the list alone', await dlg.isVisible());
      await dlg.getByRole('combobox', { name: 'Anchor period', exact: true }).click();
      const anchors = page.getByRole('listbox', { name: 'Anchor period', exact: true });
      check('ten anchor periods', (await anchors.getByRole('option').count()) === 10);
      await page.keyboard.press('End');
      await page.waitForTimeout(300);
      const box = (await anchors.boundingBox())!;
      check('the list is inside the window', box.y >= 0 && box.y + box.height <= page.viewportSize()!.height, JSON.stringify(box));
      await ctx.screenshot('vwap-anchor-list');
      await page.keyboard.press('Escape');
      await anchors.waitFor({ state: 'detached' });
    });

    await ctx.step('the Style tab while the colour follows the direction', async () => {
      await dlg.getByRole('tab', { name: 'Style' }).click();
      check('the note', (await dlg.getByText('Line color follows color by direction').count()) === 1);
      check('no colour button', (await dlg.getByRole('button', { name: 'VWAP colour' }).count()) === 0);
      await page.waitForTimeout(400);
      await ctx.screenshot('vwap-style-direction');
      await closeDialog();
      await page.mouse.move(0, 0);
      await page.waitForTimeout(800);
      await ctx.screenshot('vwap-momentum');
    });

    await ctx.step('the Line style with bands at 1 and 2', async () => {
      await openVwap();
      await choose('Style', 'Line');
      await dlg.getByRole('switch', { name: 'Color by direction', exact: true }).click();
      await dlg.getByRole('switch', { name: 'Show bands', exact: true }).click();
      check('band multipliers 1, 2, 0', (await Promise.all([1, 2, 3].map((k) => dlg.getByRole('spinbutton', { name: `Band ${k}` }).inputValue()))).join() === '1,2,0');
      await dlg.getByRole('button', { name: 'Help: Bands', exact: true }).click();
      const pop = page.getByRole('dialog', { name: 'Bands', exact: true });
      await pop.waitFor();
      await ctx.screenshot('vwap-bands-help');
      await page.keyboard.press('Escape');
      await pop.waitFor({ state: 'detached' });
      await closeDialog();
      await page.mouse.move(0, 0);
      await page.waitForTimeout(800);
      await ctx.screenshot('vwap-bands');
      await row('VWAP').getByTitle('Remove').click();
      await others('Show');
      await timeframe('1d');
    });

    const legendRows = () => page.locator('.legend-row').evaluateAll((els) => els.map((e) => (e.textContent ?? '').replace(/\s+/g, ' ').trim()));
    const emaRow = (rows: string[]) => rows.find((r) => /^EMA/.test(r)) ?? '';
    await ctx.step('the Style tab: colour popover, plot types, precision and the status line', async () => {
      await gear('Exponential moving average').click();
      await dlg.getByRole('tab', { name: 'Style' }).click();
      check('one row for the EMA plot', (await dlg.locator('.ind-plot').count()) === 1);
      const baseline = (await counts('EMA before styling')).emaPixels;
      const baseRow = emaRow(await legendRows());
      log.push(`legend row before: ${baseRow}`);
      await ctx.screenshot('style');
      await dlg.getByRole('button', { name: 'EMA colour' }).click();
      check('the popover has swatches, Opacity, Thickness and Line style', (await dlg.locator('.dt-swatch').count()) === 6 && (await dlg.getByLabel('EMA opacity').count()) === 1 && (await dlg.getByRole('radiogroup', { name: 'EMA thickness' }).count()) === 1 && (await dlg.getByRole('radiogroup', { name: 'EMA line style' }).count()) === 1);
      await ctx.screenshot('style-color');
      await dlg.getByRole('button', { name: 'EMA colour' }).click();
      await dlg.getByRole('button', { name: 'EMA plot type' }).click();
      check('six plot types', (await dlg.getByRole('listbox', { name: 'EMA plot type' }).getByRole('option').count()) === 6);
      await ctx.screenshot('style-types');
      await dlg.getByRole('listbox', { name: 'EMA plot type' }).getByRole('option', { name: 'Step line' }).click();
      const step = (await counts('EMA as a step line')).emaPixels;
      check('the step line is drawn', step > 0 && step !== baseline, `${baseline} -> ${step}`);
      await ctx.screenshot('style-step');
      await dlg.getByRole('button', { name: 'EMA plot type' }).click();
      await dlg.getByRole('listbox', { name: 'EMA plot type' }).getByRole('option', { name: 'Circles' }).click();
      const circles = (await counts('EMA as circles')).emaPixels;
      check('circles are drawn', circles > 0 && circles !== step, `${step} -> ${circles}`);
      await ctx.screenshot('style-circles');
      await dlg.getByLabel('Precision', { exact: true }).selectOption('4');
      await page.waitForTimeout(500);
      const precise = emaRow(await legendRows());
      log.push(`legend row at precision 4: ${precise}`);
      check('the legend value has four decimals', /\d\.\d{4}(?!\d)/.test(precise.replace(/^EMA \d+/, '')), precise);
      await ctx.screenshot('style-precision');
      await dlg.getByRole('switch', { name: 'Show indicator values in legend', exact: true }).click();
      await page.waitForTimeout(400);
      const noValues = emaRow(await legendRows());
      log.push(`legend row without values: ${noValues}`);
      check('the row keeps its name but shows no value', /^EMA/.test(noValues) && !/\d\.\d/.test(noValues), noValues);
      await dlg.getByLabel('Inputs in status line', { exact: true }).uncheck();
      await page.waitForTimeout(400);
      const noInputs = emaRow(await legendRows());
      log.push(`legend row without inputs: ${noInputs}`);
      check('the row is named EMA, without its length', /^EMA(?! \d)/.test(noInputs), noInputs);
      await ctx.screenshot('style-status-line');
      await dlg.getByLabel('EMA', { exact: true }).uncheck();
      const gone = (await counts('EMA plot turned off')).emaPixels;
      check('a plot turned off draws nothing', gone === 0, String(gone));
      await menuItem('Reset to original settings');
      const back = (await counts('after Reset')).emaPixels;
      check('Reset brought the original EMA back', back > 0 && Math.abs(back - baseline) < baseline * 0.2, `${baseline} -> ${back}`);
      await ctx.screenshot('style-reset');
      await closeDialog();
    });

    await ctx.step('the Visibility tab: All intervals on, then off with the chart interval ticked and a checklist that scrolls', async () => {
      await gear('Exponential moving average').click();
      await dlg.getByLabel('Length', { exact: true }).fill('20');
      await dlg.getByRole('tab', { name: 'Visibility' }).click();
      check('All intervals is on', (await allIntervals.getAttribute('aria-checked')) === 'true');
      check('no Intervals row while it is on', (await intervalsButton.count()) === 0);
      await page.waitForTimeout(400); // the tab underline and the switch slide into place
      await ctx.screenshot('visibility');
      await allIntervals.click();
      check('off', (await allIntervals.getAttribute('aria-checked')) === 'false');
      check('1 selected', (await intervalsButton.textContent())?.startsWith('1 selected') === true);
      await ctx.screenshot('visibility-off');
      await intervalsButton.click();
      await checklist.waitFor();
      const names = await checklist.locator('label').allTextContents();
      check('standard intervals, shortest first', names.join(' ') === '1m 2m 3m 5m 10m 15m 30m 45m 1h 90m 2h 4h 6h 8h 12h 1d 3d 1w 1M 3M 6M 1Y', names.join(' '));
      check('the current interval is ticked', (await ticked()).join() === '1d');
      check('the checklist scrolls', await checklist.evaluate((el) => el.scrollHeight > el.clientHeight));
      const [lb, cb] = [(await checklist.boundingBox())!, (await box('1d').boundingBox())!];
      check('it opens with the ticked interval in view', cb.y >= lb.y && cb.y + cb.height <= lb.y + lb.height, `${cb.y} in ${lb.y}+${lb.height}`);
      await ctx.screenshot('visibility-list');
      await page.keyboard.press('Escape');
      await checklist.waitFor({ state: 'detached' });
      check('Escape closed the checklist alone', await dlg.isVisible());
      await intervalsButton.click();
      await dlg.locator('.modal-head h2').click();
      await checklist.waitFor({ state: 'detached' });
      check('a click outside closed it', await dlg.isVisible());
      await dlg.getByRole('button', { name: 'Search settings' }).click();
      await dlg.getByRole('textbox', { name: 'Search settings' }).fill('all');
      check('search keeps All intervals alone', (await allIntervals.count()) === 1 && (await intervalsButton.count()) === 0);
      await dlg.getByRole('textbox', { name: 'Search settings' }).press('Escape');
    });

    await ctx.step('an EMA shown on 1h only is gone on a minute chart and is back on an hour chart', async () => {
      await intervalsButton.click();
      await box('1h').check();
      check('2 selected', (await intervalsButton.textContent())?.startsWith('2 selected') === true);
      await box('1d').uncheck();
      check('only 1h is ticked', (await ticked()).join() === '1h');
      await page.keyboard.press('Escape');
      await closeDialog();
      check('the EMA is gone on 1d at once', (await counts('EMA on 1h only, on 1d')).emaPixels === 0);
      await timeframe('1m');
      const m = await counts('EMA on 1h only, on 1m');
      check('the EMA is gone on 1m', m.emaPixels === 0);
      await ctx.screenshot('hidden-minutes');
      await timeframe('1h');
      const h = await counts('EMA on 1h');
      check('the EMA is drawn on 1h', h.emaPixels > 0);
      await timeframe('1d');
    });

    await ctx.step('an RSI shown on 1d only drops its pane on 1m; the Pine sub pane stays in place', async () => {
      await gear('RSI').click();
      await dlg.getByRole('tab', { name: 'Visibility' }).click();
      await allIntervals.click();
      await closeDialog();
      const d = await counts('RSI on 1d only, on 1d');
      check('on 1d: all panes, 2 legends', d.panes === basePanes && d.legends === 2);
      await timeframe('1m');
      const m = await counts('on 1m');
      check('on 1m: one pane fewer, 1 legend, the Pine pane left', m.panes === basePanes - 1 && m.legends === 1 && /Momentum pair/.test(m.legendTexts[0] ?? ''), m.legendTexts.join('|'));
      await ctx.screenshot('rsi-hidden');
      await timeframe('1d');
      const back = await counts('back on 1d');
      check('back on 1d: all panes', back.panes === basePanes && back.legends === 2);
    });

    await ctx.step('Use these settings for new ones starts a new EMA from them; Reset goes back to them', async () => {
      await gear('Exponential moving average').click();
      await menuItem('Use these settings for new ones');
      await closeDialog();
      await page.locator('#add-indicator-select').selectOption('ema');
      const second = page.locator('.indicator-item').filter({ hasText: 'Exponential moving average' }).nth(1);
      const v = await second.getByLabel('Length').inputValue();
      check('a new EMA starts from the saved length (20)', v === '20', v);
      await second.getByRole('button', { name: 'Settings Exponential moving average' }).click();
      await dlg.getByRole('tab', { name: 'Visibility' }).click();
      check('and starts with All intervals off', (await allIntervals.getAttribute('aria-checked')) === 'false');
      await intervalsButton.click();
      check('with the same tick', (await ticked()).join() === '1h');
      await page.keyboard.press('Escape');
      await dlg.getByRole('tab', { name: 'Source' }).click();
      await dlg.getByLabel('Length', { exact: true }).fill('99');
      await menuItem('Reset to original settings');
      check('Reset goes to the saved default (20)', (await dlg.getByLabel('Length', { exact: true }).inputValue()) === '20');
      await closeDialog();
      await page.waitForTimeout(600);
      const saved = ((await ctx.settings.get('prefs.v1')) as { indicatorDefaults?: any }).indicatorDefaults;
      check('the default is stored in the prefs', saved?.ema?.params?.length === 20 && saved.ema.showOn?.join() === '1h', JSON.stringify(saved));
      await ctx.screenshot('new-ema');
    });

    await ctx.step('a Pine script has its inputs on Source and no "for new ones"', async () => {
      await gear('Momentum pair').click();
      await dlg.locator('.pine-inputs').first().waitFor();
      await ctx.screenshot('pine');
      await templateRow().click();
      check('no Use for new ones for Pine', (await templateMenu.getByRole('menuitem', { name: 'Use these settings for new ones' }).count()) === 0);
      await page.keyboard.press('Escape');
      await templateMenu.waitFor({ state: 'detached' });
      await closeDialog();
    });

    await ctx.step('a Bollinger band turned off and a Pine plot restyled', async () => {
      await page.locator('#add-indicator-select').selectOption('bb');
      await page.getByRole('button', { name: /^Settings Bollinger/ }).click();
      await dlg.getByRole('tab', { name: 'Style' }).click();
      check('rows Upper, Middle, Lower', (await dlg.locator('.ind-plot-name').allTextContents()).join(',') === 'Upper,Middle,Lower');
      const bbRow = async () => (await legendRows()).find((r) => /^BB/.test(r)) ?? '';
      check('values before', ((await bbRow()).match(/\d/g) ?? []).length > 0);
      await dlg.getByLabel('Upper', { exact: true }).uncheck();
      await page.waitForTimeout(400);
      const row2 = await bbRow();
      log.push(`BB legend row without Upper: ${row2}`);
      check('the legend lists no Upper plot', !/Upper/.test(row2) && /Middle/.test(row2) && /Lower/.test(row2), row2);
      await ctx.screenshot('style-bb');
      await closeDialog();

      await gear('Momentum pair').click();
      await dlg.getByRole('tab', { name: 'Style' }).click();
      check('rows Fast, Slow and the Zero hline', (await dlg.locator('.ind-plot-name').allTextContents()).join(',') === 'Fast,Slow,Zero');
      check('the hline has no plot type', (await dlg.getByRole('button', { name: 'Zero plot type' }).count()) === 0);
      const pineColor = () => page.locator('.pane-legend-entry').first().evaluate((el) => getComputedStyle(el).color);
      const before = await pineColor();
      await dlg.getByRole('button', { name: 'Fast colour' }).click();
      await dlg.getByLabel('Custom Fast colour').fill('#ff0000');
      await dlg.getByRole('radio', { name: '3', exact: true }).click();
      await dlg.getByRole('radio', { name: 'Dashed' }).click();
      await page.waitForTimeout(500);
      const after = await pineColor();
      log.push(`Fast colour ${before} -> ${after}`);
      check('the legend shows the plot in red', after === 'rgb(255, 0, 0)' && after !== before, after);
      await ctx.screenshot('style-pine');
      await menuItem('Reset to original settings');
      await page.waitForTimeout(500);
      check('Reset put the colour back', (await pineColor()) === before);
      await closeDialog();
    });

    const toggle = (name: string) => dlg.getByRole('switch', { name, exact: true });
    const smoothing = (name: 'Smooth' | 'Raw') => dlg.getByRole('radio', { name, exact: true });
    let vwapColor = '';
    const drawn = async () => {
      await page.waitForTimeout(600);
      return lineShape(page, vwapColor);
    };
    await ctx.step('the Style tab of VWAP on 1h: Line, Plot settings and Price marker', async () => {
      // A clean chart: the VWAP alone, a month of hours so that several weekends are in view.
      for (let n = await page.locator('.indicator-item').count(); n > 0; n--) await page.locator('.indicator-item').first().getByTitle('Remove').click();
      await timeframe('1h');
      await page.locator('#add-indicator-select').selectOption('vwap');
      vwapColor = await swatchColor(row('VWAP'));
      await page.getByRole('button', { name: '1M', exact: true }).click();
      await page.getByRole('button', { name: 'Settings VWAP' }).click();
      await dlg.waitFor();
      await dlg.getByRole('tab', { name: 'Style' }).click();
      const heads = await dlg.locator('.ds-panel .ds-section').allTextContents();
      check('sections in order', heads.join(',') === 'Line,Plots,Plot settings,Price marker,Output values,Input values', heads.join(','));
      check('Width 2 and Raw', (await dlg.getByLabel('Width', { exact: true }).inputValue()) === '2' && (await smoothing('Raw').getAttribute('aria-checked')) === 'true');
      check('the defaults', (await toggle('Hide weekends').getAttribute('aria-checked')) === 'false' && (await toggle('Show indicator name in legend').getAttribute('aria-checked')) === 'true' && (await toggle('Axis label').getAttribute('aria-checked')) === 'true' && (await toggle('Name label').getAttribute('aria-checked')) === 'false');
      await page.waitForTimeout(400); // the tab underline slides into place
      await ctx.screenshot('style-vwap');
    });

    await ctx.step('Width sets the line, Smooth changes the drawn pixels and Reset brings both back', async () => {
      const raw = await drawn();
      await smoothing('Smooth').click();
      const smooth = await drawn();
      check('Smooth draws other pixels', smooth.hash !== raw.hash, `${raw.hash} -> ${smooth.hash}`);
      await dlg.getByLabel('Width', { exact: true }).fill('4');
      const wide = await drawn();
      check('Width 4 draws a thicker line', wide.count > smooth.count * 1.3, `${smooth.count} -> ${wide.count}`);
      await dlg.getByRole('button', { name: 'Reset Line' }).click();
      const back = await drawn();
      check('Reset: Raw, width 2, the first pixels', back.hash === raw.hash && (await dlg.getByLabel('Width', { exact: true }).inputValue()) === '2', `${raw.hash} -> ${back.hash}`);
    });

    await ctx.step('Hide weekends leaves the line with gaps, smoothed or not', async () => {
      const before = await drawn();
      check('the line is unbroken before', before.gap < 6, String(before.gap));
      await toggle('Hide weekends').click();
      const raw = await drawn();
      check('gaps over the weekends', raw.gap > 20, `${before.gap} -> ${raw.gap}`);
      await smoothing('Smooth').click();
      const smooth = await drawn();
      check('the smoothed line has them too', smooth.gap > 20, String(smooth.gap));
      await smoothing('Raw').click();
      await closeDialog();
      await ctx.screenshot('hide-weekends');
      await page.getByRole('button', { name: 'Settings VWAP' }).click();
      await dlg.getByRole('tab', { name: 'Style' }).click();
      // An area draws its edge with other options than a line: it breaks too.
      await dlg.getByRole('button', { name: 'VWAP plot type' }).click();
      await dlg.getByRole('option', { name: 'Area' }).click();
      const area = await drawn();
      check('an area plot has the gaps', area.gap > 20, String(area.gap));
      await dlg.getByRole('button', { name: 'VWAP plot type' }).click();
      await dlg.getByRole('option', { name: 'Line', exact: true }).click();
      await toggle('Hide weekends').click();
      check('off again: unbroken', (await drawn()).gap < 6);
    });

    await ctx.step('Name label and the section Price line add to the price scale; Name label needs the Axis label', async () => {
      const before = await drawn();
      await toggle('Name label').click();
      const named = await drawn();
      check('the name is drawn beside the value', named.count > before.count + 200, `${before.count} -> ${named.count}`);
      await toggle('Price line').click();
      const lined = await drawn();
      check('a price line runs across the pane', lined.longestRow > named.longestRow + 100, `${named.longestRow} -> ${lined.longestRow}`);
      check('the plot row switch follows', await dlg.getByLabel('VWAP price line', { exact: true }).isChecked());
      await closeDialog();
      await ctx.screenshot('price-marker');
      await page.getByRole('button', { name: 'Settings VWAP' }).click();
      await dlg.getByRole('tab', { name: 'Style' }).click();
      await toggle('Axis label').click();
      check('Name label is disabled without the Axis label', await toggle('Name label').isDisabled());
      await toggle('Axis label').click();
      await closeDialog();
    });

    await ctx.step('Hide weekends breaks a Pine plot too', async () => {
      await row('VWAP').getByTitle('Remove').click();
      await page.locator('#add-indicator-select').selectOption('pine');
      await page.getByRole('button', { name: 'Close Pine editor' }).click();
      await page.getByRole('region', { name: 'Pine editor' }).waitFor({ state: 'detached' });
      const value = page.locator('.legend-row-entry').first();
      await value.waitFor();
      vwapColor = await value.evaluate((el) => {
        const m = /rgb\((\d+), (\d+), (\d+)\)/.exec(getComputedStyle(el).color)!;
        return '#' + [m[1], m[2], m[3]].map((n) => Number(n).toString(16).padStart(2, '0')).join('');
      });
      await page.locator('.legend-row-name').first().dblclick();
      await dlg.getByRole('tab', { name: 'Style' }).click();
      // The script's lines are 1 px: too thin to leave a solid pixel in every column.
      await dlg.getByLabel('Width', { exact: true }).fill('3');
      const before = await drawn();
      await toggle('Hide weekends').click();
      const after = await drawn();
      check('the Pine line has gaps over the weekends', before.gap < 20 && after.gap > 40, `${before.gap} -> ${after.gap}`);
      await closeDialog();
    });

    await ctx.writeText('checks', log.join('\n') + '\n');
  },
};
