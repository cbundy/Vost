import type { Scenario } from '../scenario.ts';
import { storedDrawings } from '../saved.ts';
import { clickChevron } from '../rail.ts';

const FAMILY = 'Forecasting and measurers';

export const drawingMeasure: Scenario = {
  name: 'drawing-measure',
  touch: ['narrow'],
  keepPrefs: true,
  description:
    'Measure in the Light look: placed up, down, leftwards and near the right edge, the one-point draft, moved by its box and reshaped by either point (the colour flips), Shift+drag on empty chart measuring without the tool, the Ctrl/Cmd+drag selection box, a press on a stored drawing and a click that clear it, nothing stored; at 390 px it is placed by taps and moved by a finger',
  viewports: ['desktop', 'narrow'],
  async run(ctx) {
    const { page } = ctx;
    const narrow = ctx.viewport === 'narrow';
    const checks: string[] = [];
    const check = (label: string, ok: boolean) => {
      checks.push(`${ok ? 'ok  ' : 'FAIL'} ${label}`);
      if (!ok) throw new Error(`check failed: ${label}`);
    };
    const stored = async () => {
      await page.waitForTimeout(700);
      return (await storedDrawings(ctx)) as { id: string; tool: string; anchors: { time: number; price: number }[] }[];
    };
    const cont = page.locator('.chart-container');
    const at = async (fx: number, fy: number) => {
      const b = await cont.boundingBox();
      if (!b) throw new Error('chart container has no box');
      return { x: b.x + b.width * fx, y: b.y + b.height * fy };
    };
    const rail = page.getByRole('toolbar', { name: 'Drawing tools' });
    const menu = page.getByRole('group', { name: 'Drawing tools menu' });
    const pickTool = async (name: string, family = FAMILY) => {
      if (narrow) {
        await page.getByRole('button', { name: 'Drawing tools', exact: true }).tap();
        const item = menu.getByRole('button', { name, exact: true });
        if (!(await item.isVisible())) await menu.getByRole('button', { name: family, exact: true }).tap();
        await item.tap();
        return;
      }
      await clickChevron(rail.getByRole('button', { name: `Open ${family} tools`, exact: true }));
      await page.getByRole('menuitemradio', { name, exact: true }).click();
    };
    /** The Light look, without the bar countdown: its ticking changes the price axis, so no two shots would compare. */
    const lightLook = async () => {
      await ctx.settings.put('prefs.v1', { ...((await ctx.settings.get('prefs.v1')) as object), mode: 'light', barCountdown: false });
      await page.reload();
      await ctx.waitForChart();
      await page.waitForTimeout(500);
    };
    /** A drag from one fraction of the chart to another, released unless `hold`. */
    const dragOn = async (from: readonly [number, number], to: readonly [number, number], hold = false) => {
      const a = await at(...from);
      const b = await at(...to);
      await page.mouse.move(a.x, a.y);
      await page.mouse.down();
      await page.mouse.move(b.x, b.y, { steps: 15 });
      if (!hold) await page.mouse.up();
      await page.waitForTimeout(300);
    };
    const placeMeasure = async (from: readonly [number, number], to: readonly [number, number]) => {
      await pickTool('Measure');
      await dragOn(from, to);
    };
    /** The chart with the pointer away from it, so no crosshair covers the measure's marks. */
    const away = async () => {
      await page.mouse.move(2, 2);
      await page.waitForTimeout(200);
      return cont.screenshot();
    };
    const cursorAt = async (fx: number, fy: number) => {
      const p = await at(fx, fy);
      // The chart takes its cursor from a move inside it, so the pointer arrives in two.
      await page.mouse.move(p.x - 1, p.y);
      await page.mouse.move(p.x, p.y);
      await page.waitForTimeout(150);
      return page.evaluate(([x, y]) => getComputedStyle(document.elementFromPoint(x, y)!).cursor, [p.x, p.y]);
    };

    await ctx.step('open app', () => page.goto('/'));
    await ctx.waitForChart();
    await lightLook();

    if (narrow) {
      await ctx.step('tap twice to place it, drag inside the box with a finger to move it', async () => {
        const base = await cont.screenshot();
        await pickTool('Measure');
        const a = await at(0.3, 0.65);
        const b = await at(0.6, 0.35);
        await page.touchscreen.tap(a.x, a.y);
        await page.waitForTimeout(150);
        await page.touchscreen.tap(b.x, b.y);
        await page.waitForTimeout(300);
        const placed = await cont.screenshot();
        check('the measure is painted', !base.equals(placed));
        await ctx.screenshot('touch-placed');
        const cdp = await page.context().newCDPSession(page);
        const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', p?: { x: number; y: number }) =>
          cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [{ x: p.x, y: p.y, id: 1 }] : [] });
        const from = await at(0.45, 0.55);
        const to = await at(0.4, 0.45);
        await touch('touchStart', from);
        for (let i = 1; i <= 8; i++) await touch('touchMove', { x: from.x + ((to.x - from.x) * i) / 8, y: from.y + ((to.y - from.y) * i) / 8 });
        await touch('touchEnd');
        await page.waitForTimeout(300);
        check('a touch drag inside the box moved it', !placed.equals(await cont.screenshot()));
        check('nothing stored', (await stored()).length === 0);
        await ctx.screenshot('touch-moved');
      });
      await ctx.writeText('checks', checks.join('\n') + '\n');
      return;
    }

    await ctx.step('drag up: it stays, nothing is stored, Escape clears it', async () => {
      const base = await away();
      await placeMeasure([0.4, 0.6], [0.6, 0.4]);
      const shown = await away();
      check('the measure is painted', !base.equals(shown));
      check('it stays while the pointer is elsewhere', shown.equals(await away()));
      check('nothing stored', (await stored()).length === 0);
      await ctx.screenshot('up');
      await page.keyboard.press('Escape');
      check('Escape cleared it', !shown.equals(await away()));
    });

    await ctx.step('the first point alone shows a 0 bars card', async () => {
      await pickTool('Measure');
      const a = await at(0.4, 0.6);
      await page.mouse.click(a.x, a.y);
      await page.waitForTimeout(300);
      await ctx.screenshot('first-point');
      await page.keyboard.press('Escape');
    });

    await ctx.step('drag down', async () => {
      await placeMeasure([0.4, 0.3], [0.6, 0.55]);
      await away();
      await ctx.screenshot('down');
    });

    await ctx.step('a drag inside the box moves it, with a move cursor, and stores nothing', async () => {
      const shown = await away();
      check('a move cursor over the box', (await cursorAt(0.5, 0.42)) === 'move');
      check('and on the end point', (await cursorAt(0.6, 0.55)) === 'move');
      check('but not outside it', (await cursorAt(0.8, 0.9)) !== 'move');
      await dragOn([0.5, 0.42], [0.42, 0.55]);
      await ctx.screenshot('moved');
      check('the measure moved', !shown.equals(await away()));
      await page.keyboard.press('Control+z');
      check('nothing stored after Ctrl+Z', (await stored()).length === 0);
      check('the cursor follows it', (await cursorAt(0.42, 0.55)) === 'move');
    });

    await ctx.step('the end point dragged across the start price flips the colour', async () => {
      // Moved by (-0.08, +0.13): the start is at (0.32, 0.43) and the end at (0.52, 0.68).
      const shown = await away();
      await dragOn([0.52, 0.68], [0.62, 0.2]);
      await ctx.screenshot('reshaped');
      check('the measure was reshaped', !shown.equals(await away()));
      check('the box reaches where the end was dragged', (await cursorAt(0.62, 0.21)) === 'move');
      // The points sit on bar centres: the start's at 0.308 of the width, the end's now at 0.631.
      const reshaped = await away();
      await dragOn([0.308, 0.43], [0.25, 0.5]);
      check('the start point is dragged alone, the end stays', !reshaped.equals(await away()) && (await cursorAt(0.631, 0.2)) === 'move');
      await ctx.screenshot('start-dragged');
    });

    await ctx.step('drawn leftwards, and near the right edge, the card is on the left', async () => {
      await placeMeasure([0.6, 0.6], [0.4, 0.35]);
      await away();
      await ctx.screenshot('leftwards');
      await placeMeasure([0.7, 0.6], [0.93, 0.35]);
      await away();
      await ctx.screenshot('right-edge');
    });

    await ctx.step('Shift+drag on empty chart draws a Measure that stays after release', async () => {
      await page.keyboard.press('Escape');
      /** The legend of the bar at a fixed spot: its date changes if the chart pans. Not a screenshot, as the price axis's width varies by a few pixels. */
      const barThere = async () => {
        await cursorAt(0.49, 0.9);
        return page.locator('.legend-head').first().innerText();
      };
      const before = await barThere();
      await page.keyboard.down('Shift');
      await dragOn([0.4, 0.6], [0.6, 0.4], true);
      await ctx.screenshot('shift-drag');
      await page.mouse.up();
      await page.keyboard.up('Shift');
      check('a move cursor over its box, after the release', (await cursorAt(0.5, 0.5)) === 'move');
      check('nothing stored', (await stored()).length === 0);
      await page.keyboard.press('Escape');
      check('Escape cleared it', (await cursorAt(0.5, 0.5)) !== 'move');
      check('the chart did not pan', (await barThere()) === before);
    });

    await ctx.step('a Shift press released without a drag leaves no measure and no draft', async () => {
      const p = await at(0.4, 0.6);
      await page.keyboard.down('Shift');
      await page.mouse.click(p.x, p.y);
      await page.keyboard.up('Shift');
      // A draft left waiting would end wherever the pointer last was on the chart, so these two shots would differ.
      await cursorAt(0.6, 0.4);
      const first = await away();
      await cursorAt(0.8, 0.2);
      check('nothing follows the pointer afterwards', first.equals(await away()));
    });

    await ctx.step('Ctrl+drag (Cmd on a Mac) on empty chart draws the selection box', async () => {
      await page.keyboard.down('Shift');
      await dragOn([0.4, 0.6], [0.6, 0.4]);
      await page.keyboard.up('Shift');
      check('the measure is shown', (await cursorAt(0.5, 0.5)) === 'move');
      await page.keyboard.down('ControlOrMeta');
      await dragOn([0.08, 0.2], [0.25, 0.35], true);
      await ctx.screenshot('selection-box');
      await page.mouse.up();
      await page.keyboard.up('ControlOrMeta');
      check('nothing stored by it', (await stored()).length === 0);
      check('the measure is gone', (await cursorAt(0.5, 0.5)) !== 'move');
    });

    await ctx.step('a press on a stored drawing clears it and drags the drawing', async () => {
      await pickTool('Horizontal line', 'Lines');
      const p = await at(0.3, 0.8);
      await page.mouse.click(p.x, p.y);
      const line = (await stored()).at(-1)!;
      await placeMeasure([0.4, 0.6], [0.6, 0.4]);
      await dragOn([0.2, 0.8], [0.2, 0.85]);
      const moved = (await stored()).find((d) => d.id === line.id)!;
      check('the line was dragged', moved.anchors[0].price !== line.anchors[0].price);
      check('the measure is gone', (await cursorAt(0.5, 0.5)) !== 'move');
    });

    await ctx.step('a click on the chart clears it, a reload keeps no measure', async () => {
      await placeMeasure([0.4, 0.4], [0.6, 0.6]);
      const shown = await away();
      const empty = await at(0.8, 0.85);
      await page.mouse.click(empty.x, empty.y);
      check('a click on the chart cleared it', !shown.equals(await away()));
      await page.reload();
      await ctx.waitForChart();
      check('no measure is stored', (await stored()).every((d) => d.tool !== 'measure'));
    });

    await ctx.writeText('checks', checks.join('\n') + '\n');
  },
};
