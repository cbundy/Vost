import type { Scenario } from '../scenario.ts';
import { storedDrawings } from '../saved.ts';
import { pickTimeframe } from '../topbar.ts';
import { clickChevron } from '../rail.ts';

type Anchor = { time: number; price: number };
type Stored = { id: string; tool: string; anchors: Anchor[]; style?: Record<string, unknown>; locked?: boolean; scope?: { layout: string; chart?: string } };

/** Where (canvas fractions) each drawing goes; x is scaled to stay in the plot, clear of the price axis. */
const TREND = [{ x: 0.2, y: 0.6 }, { x: 0.6, y: 0.35 }];
const TOP = [{ x: 0.3, y: 0.02 }, { x: 0.7, y: 0.05 }];

export const drawingToolbar: Scenario = {
  name: 'drawing-toolbar',
  keepPrefs: true,
  description:
    'The floating drawing toolbar: it shows above the one selected drawing (below it near the top of the chart) and follows a pan and a price-scale drag; recent colour swatches with add and remove, a typed and stepped width, line style, each as one undo step; the style template saves and applies the tool default; the gear opens the settings dialog and hides the toolbar; lock keeps quick edits working; the grip moves it, inside the chart; the more menu duplicates, orders, hides and sets which timeframes and which charts show the drawing; delete removes it; a horizontal line and a note get only their own pickers; two selected drawings show none; a press on it neither draws nor pans; brush, highlighter and path strokes; at 360 px it fits inside the chart',
  viewports: ['desktop', 'narrow'],
  async run(ctx) {
    const { page } = ctx;
    const checks: string[] = [];
    const check = (label: string, ok: boolean, detail = '') => {
      checks.push(`${ok ? 'ok  ' : 'FAIL'} ${label}${detail ? ` - ${detail}` : ''}`);
      if (!ok) throw new Error(`check failed: ${label} ${detail}`);
    };
    const narrow = ctx.viewport === 'narrow';
    const stored = async () => {
      await page.waitForTimeout(700);
      return (await storedDrawings(ctx)) as Stored[];
    };
    const cell = () => page.locator('.chart-container').first();
    const at = async (f: { x: number; y: number }) => {
      const b = await cell().boundingBox();
      if (!b) throw new Error('chart container has no box');
      return { x: b.x + b.width * f.x * 0.7, y: b.y + b.height * f.y };
    };
    const mid = (a: { x: number; y: number }, b: { x: number; y: number }) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    const drag = async (from: { x: number; y: number }, to: { x: number; y: number }) => {
      await page.mouse.move(from.x, from.y);
      await page.waitForTimeout(120);
      await page.mouse.down();
      await page.mouse.move(to.x, to.y, { steps: 12 });
      await page.mouse.up();
    };
    const rail = page.getByRole('toolbar', { name: 'Drawing tools', exact: true });
    const menuBtn = page.getByRole('button', { name: 'Drawing tools', exact: true });
    const toolMenu = page.getByRole('group', { name: 'Drawing tools menu' });
    const pickTool = async (group: string, label: string) => {
      if (narrow) {
        await menuBtn.click();
        const btn = toolMenu.locator('.fly-row').getByRole('button', { name: label, exact: true });
        if (!(await btn.isVisible())) await toolMenu.locator('button.menu-group-head', { hasText: group }).click();
        await btn.click();
        return;
      }
      await clickChevron(rail.getByRole('button', { name: `Open ${group} tools`, exact: true }));
      await page.getByRole('menuitemradio', { name: label, exact: true }).click();
    };
    const draw = async (group: string, label: string, pts: { x: number; y: number }[]) => {
      await pickTool(group, label);
      const [a, b] = await Promise.all(pts.map(at));
      await drag(a, b);
      await page.waitForTimeout(250);
    };
    /** Deletes every drawing through the rail's Remove menu (the phone menu's items on narrow). */
    const clearDrawings = async () => {
      if (narrow) await menuBtn.click();
      else await rail.getByRole('button', { name: 'Delete', exact: true }).click();
      page.once('dialog', (d) => void d.accept());
      await page.getByRole(narrow ? 'button' : 'menuitem', { name: /^Remove \d+ Tools?$/ }).click();
      await page.waitForTimeout(300);
    };
    const toolbar = (title: string) => page.getByRole('toolbar', { name: `${title} tools`, exact: true });
    const anyToolbar = () => page.locator('.drawing-toolbar');
    const undo = async () => {
      await page.keyboard.press('Control+z');
      await page.waitForTimeout(300);
    };
    const bounds = async (title: string) => {
      const b = await toolbar(title).boundingBox();
      if (!b) throw new Error('no toolbar box');
      return b;
    };
    const inside = async (title: string) => {
      const b = await bounds(title);
      const main = await page.locator('.chart-main').boundingBox();
      if (!main) throw new Error('no chart-main box');
      return b.x >= main.x && b.y >= main.y && b.x + b.width <= main.x + main.width && b.y + b.height <= main.y + main.height;
    };

    await ctx.step('open app', () => page.goto('/'));
    await ctx.waitForChart();
    // hourly bars: an anchor lands on a bar, and on daily bars that moves the line far enough off the clicked middle to miss it
    await pickTimeframe(page, '1h');
    await page.waitForTimeout(800);
    // and the fit-all view, which the press-drag step comes back to with Reset view
    await page.locator('button[title="Show all loaded bars"]').click();
    await page.waitForTimeout(500);

    const [ta, tb] = await Promise.all(TREND.map(at));
    const body = mid(ta, tb);

    await ctx.step('select a trend line: the toolbar shows above it, centred and inside the chart', async () => {
      await draw('Lines', 'Trend line', TREND);
      await page.mouse.click(body.x, body.y);
      await toolbar('Trend line').waitFor();
      const b = await bounds('Trend line');
      check('above the drawing', b.y + b.height < Math.min(ta.y, tb.y));
      check('centred over its box', Math.abs(b.x + b.width / 2 - body.x) < 12 || narrow, `${b.x + b.width / 2} vs ${body.x}`);
      check('inside the chart area', await inside('Trend line'));
      const names = await toolbar('Trend line').locator('button, input:not([type="color"]), [role="img"]').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
      check(
        'grip, minus, swatches, plus, width, line style, lock, template, settings, more, delete',
        names.join(',') === 'Move toolbar,Remove colour,Text,Muted,Accent,Green,Red,Amber,Add colour,Width,Line style,Lock,Style template,Settings,More,Delete',
        names.join(','),
      );
      await ctx.screenshot('selected');
    });

    const recent = () => toolbar('Trend line').locator('.dt-swatch').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
    const style = async () => (await stored())[0].style;

    await ctx.step('colour: a swatch is stored and pressed and one undo reverts it; plus adds a colour, minus removes it', async () => {
      const tb1 = toolbar('Trend line');
      await tb1.getByRole('button', { name: 'Green', exact: true }).click();
      check('stored green', (await style())?.color === 'green', JSON.stringify(await style()));
      check('the swatch is pressed', (await tb1.getByRole('button', { name: 'Green', exact: true }).getAttribute('aria-pressed')) === 'true');
      await undo();
      check('one undo reverts it', (await style())?.color === undefined);
      // The system colour picker cannot be driven: set the input's value and send the `change` a pick sends.
      await tb1.getByLabel('Custom colour').evaluate((el: HTMLInputElement) => {
        el.value = '#e0506c';
        el.dispatchEvent(new Event('change'));
      });
      check('the picked colour is applied', (await style())?.color === '#e0506c', JSON.stringify(await style()));
      check('and listed first', (await recent())[0] === '#E0506C', (await recent()).join(','));
      await ctx.screenshot('colour');
      await tb1.getByRole('button', { name: 'Remove colour', exact: true }).click();
      check('minus removes its swatch', !(await recent()).includes('#E0506C'), (await recent()).join(','));
      check('and leaves the drawing', (await style())?.color === '#e0506c');
      check('minus is off with no matching swatch', await tb1.getByRole('button', { name: 'Remove colour', exact: true }).isDisabled());
      await undo();
      check('one undo reverts the pick', (await style())?.color === undefined);
    });

    await ctx.step('width: typed, stepped by arrows and wheel, a bad entry restores; line style: each one undo step', async () => {
      const tb1 = toolbar('Trend line');
      const width = tb1.getByRole('spinbutton', { name: 'Width', exact: true });
      await width.fill('3');
      await width.press('Enter');
      check('3 stored', (await style())?.width === 3, JSON.stringify(await style()));
      await width.press('ArrowUp');
      check('arrow up steps to 3.5', (await style())?.width === 3.5);
      await width.hover();
      await page.mouse.wheel(0, 100);
      check('the wheel steps back to 3', (await style())?.width === 3, JSON.stringify(await style()));
      await width.fill('wide');
      await width.press('Enter');
      check('a bad entry restores the width', (await width.inputValue()) === '3' && (await style())?.width === 3);
      await width.fill('99');
      await width.press('Enter');
      check('clamped to the tool maximum', (await style())?.width === 10);
      check('Enter leaves the field', !(await width.evaluate((el) => el === document.activeElement)));
      await undo();
      check('one undo reverts one change', (await style())?.width === 3, JSON.stringify(await style()));
      await tb1.getByRole('button', { name: 'Line style', exact: true }).click();
      await page.getByRole('menuitemradio', { name: /Dashed/ }).click();
      check('dashed stored', (await style())?.lineStyle === 'dashed');
      await ctx.screenshot('dashed');
      await page.keyboard.press('Escape');
      await undo();
      check('one undo reverts the line style only', (await style())?.width === 3 && (await style())?.lineStyle === undefined);
    });

    await ctx.step('style template: save the drawing style as the default, change the drawing, apply the default', async () => {
      const tb1 = toolbar('Trend line');
      const template = tb1.getByRole('button', { name: 'Style template', exact: true });
      await template.click();
      check('nothing to apply yet', await page.getByRole('menuitem', { name: 'Apply default' }).isDisabled());
      await ctx.screenshot('template');
      await page.getByRole('menuitem', { name: 'Save as default' }).click();
      await tb1.getByRole('button', { name: 'Red', exact: true }).click();
      await template.click();
      await page.getByRole('menuitem', { name: 'Apply default' }).click();
      const s = await style();
      check('the saved default is applied', s?.width === 3 && s?.color !== 'red', JSON.stringify(s));
    });

    await ctx.step('the gear opens the settings dialog and the toolbar hides; Cancel brings it back', async () => {
      await toolbar('Trend line').getByRole('button', { name: 'Settings', exact: true }).click();
      await page.getByRole('dialog').waitFor();
      check('toolbar hidden', (await anyToolbar().count()) === 0);
      await page.getByRole('button', { name: 'Cancel', exact: true }).click();
      await toolbar('Trend line').waitFor();
      check('toolbar back after Cancel', true);
    });

    await ctx.step('lock: the button is pressed and a quick colour still applies', async () => {
      const lock = toolbar('Trend line').getByRole('button', { name: 'Lock', exact: true });
      await lock.click();
      check('stored locked', (await stored())[0].locked === true);
      check('aria-pressed', (await lock.getAttribute('aria-pressed')) === 'true');
      await toolbar('Trend line').getByRole('button', { name: 'Red', exact: true }).click();
      check('colour applied to the locked drawing', (await stored())[0].style?.color === 'red');
      await ctx.screenshot('locked');
      await lock.click();
      check('unlocked', (await stored())[0].locked === undefined);
    });

    await ctx.step('the more menu: Duplicate, Copy, order, Show on and Hide; Escape returns focus to More', async () => {
      const more = toolbar('Trend line').getByRole('button', { name: 'More', exact: true });
      await more.click();
      const names = (await page.getByRole('menu').locator('button').allTextContents()).join(',');
      check('every item listed', names === 'Duplicate,Copy,Bring to front,Send to back,All intervals,This and above,This and below,Only this,This chart only,All charts in this layout,All my layouts,Hide', names);
      check('All intervals is checked', (await page.getByRole('menuitemradio', { name: 'All intervals' }).getAttribute('aria-checked')) === 'true');
      // the line was drawn with the default "This chart only"
      const sync = (name: string) => page.getByRole('menuitemradio', { name, exact: true });
      check('This chart only is checked', (await sync('This chart only').getAttribute('aria-checked')) === 'true');
      await ctx.screenshot('more');
      await sync('All my layouts').click();
      check('All my layouts drops the scope', (await stored())[0].scope === undefined);
      await undo();
      check('one undo brings the scope back', (await stored())[0].scope?.chart === 'chart-1', JSON.stringify((await stored())[0].scope));
      await more.click();
      await page.keyboard.press('Escape');
      check('Escape closes it', (await page.getByRole('menu').count()) === 0);
      check('focus returns to More', await more.evaluate((el) => el === document.activeElement));
    });

    await ctx.step('the grip drags the toolbar, kept inside the chart, without touching the chart or the drawing', async () => {
      const before = await bounds('Trend line');
      const anchors = JSON.stringify((await stored())[0].anchors);
      const gripOf = async () => {
        const g = await toolbar('Trend line').getByRole('img', { name: 'Move toolbar' }).boundingBox();
        if (!g) throw new Error('no grip');
        return { x: g.x + g.width / 2, y: g.y + g.height / 2 };
      };
      let grip = await gripOf();
      await drag(grip, { x: grip.x + 5, y: grip.y + 90 });
      await page.waitForTimeout(300);
      const moved = await bounds('Trend line');
      check('moved down with the grip', Math.abs(moved.y - before.y - 90) < 2, `${before.y} -> ${moved.y}`);
      await ctx.screenshot('moved');
      grip = await gripOf();
      await drag(grip, { x: 2000, y: 2000 });
      await page.waitForTimeout(300);
      check('clamped inside the chart area', await inside('Trend line'));
      grip = await gripOf();
      await drag(grip, { x: grip.x - 60, y: grip.y - 60 });
      await page.waitForTimeout(300);
      const kept = await bounds('Trend line');
      // deselect and select again: the offset is kept
      await page.mouse.click(...(Object.values(await at({ x: 0.9, y: 0.85 })) as [number, number]));
      await page.waitForTimeout(300);
      await page.mouse.click(body.x, body.y);
      await toolbar('Trend line').waitFor();
      await page.waitForTimeout(300);
      const again = await bounds('Trend line');
      check('the offset is kept', Math.abs(again.x - kept.x) < 2 && Math.abs(again.y - kept.y) < 2, `${kept.x},${kept.y} -> ${again.x},${again.y}`);
      check('the drawing is unchanged', (await stored()).length === 1 && JSON.stringify((await stored())[0].anchors) === anchors);
      grip = await gripOf();
      await drag(grip, { x: grip.x + before.x - again.x, y: grip.y + before.y - again.y });
      await page.waitForTimeout(300);
    });

    await ctx.step('the toolbar follows a pan and a price-scale drag', async () => {
      const before = await bounds('Trend line');
      const b = await cell().boundingBox();
      if (!b) throw new Error('no box');
      const y = b.y + b.height * 0.9;
      await drag({ x: b.x + b.width * 0.3, y }, { x: b.x + b.width * 0.4, y });
      await page.waitForTimeout(300);
      check('the pan kept the selection', (await anyToolbar().count()) === 1);
      const panned = await bounds('Trend line');
      check('moved with the pan', Math.abs(panned.x - before.x) > 5 || Math.abs(panned.y - before.y) > 5, `${before.x},${before.y} -> ${panned.x},${panned.y}`);
      const axisX = b.x + b.width - 25;
      await drag({ x: axisX, y: b.y + b.height * 0.5 }, { x: axisX, y: b.y + b.height * 0.7 });
      await page.waitForTimeout(300);
      const scaled = await bounds('Trend line');
      check('moved with a price-scale drag', Math.abs(scaled.y - panned.y) > 3, `${panned.y} -> ${scaled.y}`);
      await ctx.screenshot('followed');
    });

    await ctx.step('duplicate: the toolbar is on the copy; delete: no toolbar', async () => {
      await toolbar('Trend line').getByRole('button', { name: 'More', exact: true }).click();
      await page.getByRole('menuitem', { name: 'Duplicate' }).click();
      await page.waitForTimeout(300);
      check('two trend lines', (await stored()).length === 2);
      await toolbar('Trend line').waitFor();
      check('the toolbar follows the selected copy', (await anyToolbar().count()) === 1);
      await toolbar('Trend line').getByRole('button', { name: 'Delete', exact: true }).click();
      await page.waitForTimeout(300);
      check('one left', (await stored()).length === 1);
      check('no toolbar after delete', (await anyToolbar().count()) === 0);
    });

    await ctx.step('a drawing at the top of the chart gets the toolbar below it', async () => {
      await draw('Lines', 'Trend line', TOP);
      const [a, b] = await Promise.all(TOP.map(at));
      await page.mouse.click((a.x + b.x) / 2, (a.y + b.y) / 2);
      const t = await toolbar('Trend line').waitFor().then(() => bounds('Trend line'));
      check('below the drawing', t.y > Math.max(a.y, b.y));
      check('inside the chart area', await inside('Trend line'));
      await ctx.screenshot('below');
    });

    await ctx.step('Shift-selecting a second drawing shows no toolbar', async () => {
      await page.keyboard.down('Shift');
      await page.mouse.click(body.x, body.y);
      await page.keyboard.up('Shift');
      await page.waitForTimeout(300);
      check('no toolbar for two', (await anyToolbar().count()) === 0);
      await page.mouse.click(...(Object.values(await at({ x: 0.9, y: 0.85 })) as [number, number]));
    });

    await ctx.step('a horizontal line shows only its own pickers; a note shows no line style', async () => {
      await pickTool('Lines', 'Horizontal line');
      const p = await at({ x: 0.5, y: 0.75 });
      await page.mouse.click(p.x, p.y);
      await page.waitForTimeout(300);
      await page.mouse.click(p.x + 40, p.y);
      await toolbar('Horizontal line').waitFor();
      const names = await toolbar('Horizontal line').getByRole('button').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
      const width = await toolbar('Horizontal line').getByRole('spinbutton', { name: 'Width' }).count();
      check('a horizontal line has its colour, width and line style', names.includes('Add colour') && width === 1 && names.includes('Line style'), names.join(','));
      await ctx.screenshot('horizontal');
      await pickTool('Text', 'Text');
      const q = await at({ x: 0.15, y: 0.15 });
      await page.mouse.click(q.x, q.y);
      await page.getByLabel('Note text').waitFor();
      await page.keyboard.type('note');
      await page.keyboard.press('Control+Enter');
      await page.waitForTimeout(300);
      await page.mouse.click(q.x + 10, q.y + 8);
      await page.waitForTimeout(300);
      const note = anyToolbar();
      if ((await note.count()) === 1) {
        const labels = await note.getByRole('button').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
        check('a note has no line style picker', !labels.includes('Line style'), labels.join(','));
        await ctx.screenshot('note');
      }
    });

    await ctx.step('a press-drag on the toolbar neither draws nor pans the chart', async () => {
      await page.locator('button[title="Reset view"]').click();
      // Reset view shows a timeframe window now; the trend line coordinates assume the fit-all view
      await page.locator('button[title="Show all loaded bars"]').click();
      await page.waitForTimeout(500);
      // the pan above loaded more history, so the first line is elsewhere now: draw it afresh
      await clearDrawings();
      await draw('Lines', 'Trend line', TREND);
      await page.mouse.click(...(Object.values(mid(await at(TREND[0]), await at(TREND[1]))) as [number, number]));
      await anyToolbar().first().waitFor();
      const count = (await stored()).length;
      const tbBox = await anyToolbar().first().boundingBox();
      if (!tbBox) throw new Error('no toolbar');
      // the strip above the buttons: not the grip, which would move the toolbar
      await page.mouse.move(tbBox.x + 40, tbBox.y + 2);
      await page.mouse.down();
      await page.mouse.move(tbBox.x + 80, tbBox.y + 40, { steps: 6 });
      await page.mouse.up();
      await page.waitForTimeout(300);
      check('no drawing was added', (await stored()).length === count);
      const after = await anyToolbar().first().boundingBox();
      check('the chart did not pan: the toolbar that follows the drawing has not moved', !!after && after.x === tbBox.x && after.y === tbBox.y, JSON.stringify(after));
    });

    await ctx.step('Show on: This and above on 1h hides the drawing on 1m', async () => {
      await page.locator('button[title="Show all loaded bars"]').click();
      await clearDrawings();
      await draw('Lines', 'Trend line', TREND);
      await page.mouse.click(body.x, body.y);
      await toolbar('Trend line').getByRole('button', { name: 'More', exact: true }).click();
      await page.getByRole('menuitemradio', { name: 'This and above' }).click();
      const s = (await stored())[0].style;
      check('the six switches stored', s?.showMinutes === false && s?.showSeconds === false && s?.showHours === true && s?.showDays === true && s?.showWeeks === true && s?.showMonths === true, JSON.stringify(s));
      await pickTimeframe(page, '1m');
      await page.waitForTimeout(1200);
      check('hidden on 1m: no toolbar', (await anyToolbar().count()) === 0);
      await ctx.screenshot('hidden-on-1m');
      await pickTimeframe(page, '1h');
      await page.waitForTimeout(1200);
    });

    await ctx.step('brush and highlighter strokes and a path, beside stills 1954, 2008, 2022 and 2028', async () => {
      await clearDrawings();
      const stroke = async (label: string, pts: { x: number; y: number }[]) => {
        await pickTool('Brush', label);
        const [first, ...rest] = await Promise.all(pts.map(at));
        await page.mouse.move(first.x, first.y);
        await page.mouse.down();
        for (const p of rest) await page.mouse.move(p.x, p.y, { steps: 10 });
        await page.mouse.up();
        await page.waitForTimeout(300);
      };
      await stroke('Brush', [{ x: 0.1, y: 0.35 }, { x: 0.2, y: 0.22 }, { x: 0.3, y: 0.3 }, { x: 0.42, y: 0.18 }, { x: 0.5, y: 0.25 }]);
      await stroke('Highlighter', [{ x: 0.55, y: 0.45 }, { x: 0.65, y: 0.3 }, { x: 0.8, y: 0.25 }]);
      const points = [{ x: 0.1, y: 0.75 }, { x: 0.22, y: 0.68 }, { x: 0.38, y: 0.82 }, { x: 0.52, y: 0.62 }, { x: 0.68, y: 0.7 }];
      await pickTool('Brush', 'Path');
      for (const f of points) {
        const p = await at(f);
        await page.mouse.click(p.x, p.y);
        await page.waitForTimeout(450);
      }
      const last = await at({ x: 0.82, y: 0.52 });
      await page.mouse.move(last.x, last.y, { steps: 8 });
      await ctx.screenshot('path-drawing');
      await page.keyboard.press('Enter');
      await page.waitForTimeout(400);
      check('a brush, a highlighter and a path', (await stored()).map((d) => d.tool).join(',') === 'brush,highlighter,path', (await stored()).map((d) => d.tool).join(','));
      const select = async (f: { x: number; y: number }, title: string) => {
        // deselect first: the last drawing's toolbar can lie over this one, on a narrow screen most of all
        await page.mouse.click(...(Object.values(await at({ x: 0.9, y: 0.92 })) as [number, number]));
        await page.waitForTimeout(400);
        const p = await at(f);
        await page.mouse.click(p.x, p.y);
        await toolbar(title).waitFor();
        await page.waitForTimeout(300);
      };
      await select(points[1], 'Path');
      await ctx.screenshot('path');
      await select({ x: 0.55, y: 0.45 }, 'Highlighter');
      await ctx.screenshot('highlighter');
      await select({ x: 0.1, y: 0.35 }, 'Brush');
      await ctx.screenshot('brush');
      for (const [i, title, f] of [[0, 'Brush', { x: 0.1, y: 0.35 }], [1, 'Highlighter', { x: 0.55, y: 0.45 }], [2, 'Path', points[1]]] as const) {
        await select(f, title);
        await toolbar(title).getByRole('button', { name: 'Red', exact: true }).click();
        check(`${title} restyled`, (await stored())[i].style?.color === 'red');
        const before = JSON.stringify((await stored())[i].anchors);
        // the body, a little along from a marked point: a point of a path has its own handle
        const from = await at(f);
        const to = await at({ x: f.x, y: f.y + 0.08 });
        await drag(from, to);
        await page.waitForTimeout(300);
        check(`${title} moved`, JSON.stringify((await stored())[i].anchors) !== before);
        await undo();
        check(`${title} move undone`, JSON.stringify((await stored())[i].anchors) === before);
      }
      const p = await at(points[1]);
      await page.mouse.click(p.x, p.y, { button: 'right' });
      const items = (await page.getByRole('menu').getByRole('menuitem').allTextContents()).join(',');
      check('the right-click menu keeps its items', ['Rename', 'Clone', 'Lock', 'Bring forward', 'Send backward'].every((n) => items.includes(n)), items);
      await page.keyboard.press('Escape');
    });

    await ctx.step('at 360 px the toolbar fits inside the chart', async () => {
      await page.setViewportSize({ width: 360, height: 740 });
      await page.waitForTimeout(500);
      await anyToolbar().first().waitFor();
      const t = await anyToolbar().first().boundingBox();
      const main = await page.locator('.chart-main').boundingBox();
      check('inside the chart area with no horizontal overflow', !!t && !!main && t.x >= main.x && t.x + t.width <= main.x + main.width, JSON.stringify({ t, main }));
      await ctx.screenshot('narrow-360');
    });

    await ctx.writeText('checks', checks.join('\n') + '\n');
  },
};
