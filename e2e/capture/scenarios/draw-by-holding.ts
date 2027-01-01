import type { Scenario } from '../scenario.ts';
import { storedDrawings } from '../saved.ts';
import { clickChevron } from '../rail.ts';

type Saved = { id: string; tool: string; anchors: { time: number; price: number }[] };
type Point = { x: number; y: number };

/** Longer than the app's 330 ms hold, and than the browser's long press on a touch screen. */
const HOLD = 450;
const LONG = 900;

export const drawByHolding: Scenario = {
  name: 'draw-by-holding',
  touch: ['narrow'],
  keepPrefs: true,
  video: true,
  description:
    'Draw by holding: hold still with the cursor and draw one stroke to get a trend line, a level line on a wick, a rectangle, an ellipse and a Fibonacci retracement; Tab takes the other reading, Escape removes it, a scribble deletes what it crosses, a quick drag still pans, and the two switches in Drawing options; at 390 px the same hold with a finger, without the long-press menu',
  viewports: ['desktop', 'narrow'],
  async run(ctx) {
    const { page } = ctx;
    const checks: string[] = [];
    const check = (label: string, ok: boolean, detail = '') => {
      checks.push(`${ok ? 'ok  ' : 'FAIL'} ${label}${detail ? ` (${detail})` : ''}`);
      if (!ok) throw new Error(`check failed: ${label} ${detail}`);
    };
    const stored = async () => {
      await page.waitForTimeout(700);
      return (await storedDrawings(ctx)) as Saved[];
    };
    const tools = async () => (await stored()).map((d) => d.tool).join();
    const cont = page.locator('.chart-container');
    const at = async (fx: number, fy: number): Promise<Point> => {
      const b = await cont.boundingBox();
      if (!b) throw new Error('chart container has no box');
      return { x: b.x + b.width * fx, y: b.y + b.height * fy };
    };
    /** The chart with the pointer away from it, so no crosshair is in the picture. */
    const away = async () => {
      await page.mouse.move(2, 2);
      await page.waitForTimeout(300);
      return cont.screenshot();
    };

    await ctx.step('open app', () => page.goto('/'));
    await ctx.waitForChart();
    await ctx.settings.put('prefs.v1', { ...((await ctx.settings.get('prefs.v1')) as object), barCountdown: false });
    await page.reload();
    await ctx.waitForChart();
    await page.waitForTimeout(500);

    if (ctx.viewport === 'narrow') {
      const cdp = await page.context().newCDPSession(page);
      const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', p?: Point) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [{ x: p.x, y: p.y, id: 1 }] : [] });
      const contextMenu = page.locator('.chart-context-menu');
      /** The event a touch browser sends for a long press; headless Chromium sends none for a synthetic finger. */
      const longPress = (p: Point) =>
        page.evaluate(({ x, y }) => void document.elementFromPoint(x, y)!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: x, clientY: y })), p);
      const swipe = async (from: Point, to: Point, hold: number) => {
        await touch('touchStart', from);
        await page.waitForTimeout(hold);
        if (hold > 0) await longPress(from);
        for (let i = 1; i <= 16; i++) await touch('touchMove', { x: from.x + ((to.x - from.x) * i) / 16, y: from.y + ((to.y - from.y) * i) / 16 });
        await touch('touchEnd');
        await page.waitForTimeout(400);
      };

      await ctx.step('a finger holds past the long press, then draws a line: no context menu', async () => {
        // The legend names the bar under the crosshair, and the latest bar when there is none.
        const legend = page.locator('.chart-legend');
        const latest = await legend.innerText();
        await swipe(await at(0.2, 0.65), await at(0.6, 0.35), LONG);
        check('a trend line was made', (await tools()) === 'trendLine', await tools());
        check('the long-press menu did not open', (await contextMenu.count()) === 0);
        check('lifting the finger leaves no crosshair behind', (await legend.innerText()) === latest);
        await ctx.screenshot('touch-line');
      });
      await ctx.step('a quick finger drag still pans, also after a stroke', async () => {
        const before = await cont.screenshot();
        await swipe(await at(0.3, 0.8), await at(0.7, 0.8), 0);
        check('the chart moved', !before.equals(await cont.screenshot()));
        check('nothing added', (await tools()) === 'trendLine', await tools());
      });
      await ctx.step('with Draw by holding off a long press opens the menu', async () => {
        await ctx.settings.put('prefs.v1', { ...((await ctx.settings.get('prefs.v1')) as object), drawingHoldStroke: false });
        await page.reload();
        await ctx.waitForChart();
        await page.waitForTimeout(500);
        const p = await at(0.3, 0.8);
        await touch('touchStart', p);
        await page.waitForTimeout(LONG);
        await longPress(p);
        await touch('touchEnd');
        await contextMenu.waitFor();
        check('the long-press menu opens', (await contextMenu.count()) === 1);
      });
      await ctx.writeText('checks', checks.join('\n') + '\n');
      return;
    }

    /** A still hold, then one stroke through the points. With `keep` the button stays down. */
    const holdDraw = async (points: Point[], keep = false) => {
      await page.mouse.move(points[0].x, points[0].y);
      await page.mouse.down();
      await page.waitForTimeout(HOLD);
      for (const p of points.slice(1)) await page.mouse.move(p.x, p.y, { steps: 16 });
      if (!keep) await page.mouse.up();
      await page.waitForTimeout(300);
    };
    const rail = page.getByRole('toolbar', { name: 'Drawing tools' });
    const optionsBtn = rail.getByRole('button', { name: 'Drawing options', exact: true });
    const options = page.getByRole('menu', { name: 'Drawing options' });
    const clearDrawings = async () => {
      await rail.getByRole('button', { name: 'Delete', exact: true }).click();
      const item = page.getByRole('menuitem', { name: /^Remove \d+ Tools?$/ });
      if (await item.isDisabled()) return page.keyboard.press('Escape');
      page.once('dialog', (d) => void d.accept());
      await item.click();
    };

    await ctx.step('Drawing options lists both switches, on at first', async () => {
      await optionsBtn.click();
      for (const name of ['Drag to place points', 'Draw by holding']) {
        check(`${name} is on`, (await options.getByRole('menuitemcheckbox', { name, exact: true }).getAttribute('aria-checked')) === 'true');
      }
      await page.waitForTimeout(400); // the menu fades in
      await ctx.screenshot('options');
      await page.keyboard.press('Escape');
    });

    await ctx.step('a level stroke near a wick lands on it', async () => {
      const levelAt = async (p: Point) => {
        await page.keyboard.press('Alt+h');
        await page.mouse.click(p.x, p.y);
        const price = (await stored())[0].anchors[0].price;
        await clearDrawings();
        return price;
      };
      // Price per pixel from two lines, then the strong magnet gives a bar's high exactly.
      const a = await at(0.45, 0.15);
      const b = await at(0.45, 0.75);
      const pa = await levelAt(a);
      const pb = await levelAt(b);
      await clickChevron(rail.getByRole('button', { name: 'Open Magnet modes', exact: true }));
      await page.getByRole('menuitemradio', { name: 'Strong magnet' }).click();
      const high = await levelAt(a);
      await rail.getByRole('button', { name: 'Magnet', exact: true }).click();
      const wickY = a.y + ((high - pa) / (pb - pa)) * (b.y - a.y);
      await holdDraw([{ x: a.x - 14, y: wickY - 6 }, { x: a.x + 14, y: wickY - 6 }]);
      const made = await stored();
      check('a horizontal line was made', made.map((d) => d.tool).join() === 'horizontalLine');
      check('at the price of the wick', made[0].anchors[0].price === high, `${made[0].anchors[0].price} vs ${high}`);
      await away();
      await ctx.screenshot('wick');
      await clearDrawings();
    });

    await ctx.step('a straight stroke, shown while it is drawn and after', async () => {
      await holdDraw([await at(0.08, 0.6), await at(0.28, 0.3)], true);
      await ctx.screenshot('drawing');
      await page.mouse.up();
      check('a trend line was made', (await tools()) === 'trendLine', await tools());
      await away();
      await ctx.screenshot('trend-line');
    });

    await ctx.step('a rectangle and an ellipse', async () => {
      await holdDraw([await at(0.34, 0.12), await at(0.52, 0.12), await at(0.52, 0.34), await at(0.34, 0.34), await at(0.34, 0.125)]);
      check('a rectangle was made', (await tools()) === 'trendLine,rectangle', await tools());
      const c = await at(0.72, 0.24);
      const loop = Array.from({ length: 41 }, (_, i) => ({ x: c.x + 100 * Math.cos((i / 40) * 2 * Math.PI), y: c.y + 70 * Math.sin((i / 40) * 2 * Math.PI) }));
      await holdDraw(loop);
      check('an ellipse was made', (await tools()) === 'trendLine,rectangle,ellipse', await tools());
      await away();
      await ctx.screenshot('shapes');
    });

    await ctx.step('a bracket is a retracement, and Tab takes the other reading', async () => {
      await holdDraw([await at(0.5, 0.48), await at(0.36, 0.48), await at(0.42, 0.82), await at(0.56, 0.82)]);
      check('a retracement was made', (await tools()) === 'trendLine,rectangle,ellipse,fibRetracement', await tools());
      await ctx.screenshot('fib');
      await page.keyboard.press('Tab');
      check('Tab made it a path', (await tools()) === 'trendLine,rectangle,ellipse,path', await tools());
      await ctx.screenshot('tab');
    });

    await ctx.step('Escape removes a fresh drawing', async () => {
      await holdDraw([await at(0.62, 0.8), await at(0.76, 0.55)]);
      check('one more drawing', (await stored()).length === 5);
      await page.keyboard.press('Escape');
      check('Escape removed it', (await tools()) === 'trendLine,rectangle,ellipse,path', await tools());
    });

    await ctx.step('a scribble deletes what it crosses', async () => {
      const zigzag = [await at(0.14, 0.42)];
      for (let i = 1; i <= 6; i++) zigzag.push(await at(i % 2 ? 0.23 : 0.14, 0.42 + i * 0.008));
      await holdDraw(zigzag, true);
      await ctx.screenshot('scribble');
      await page.mouse.up();
      check('the trend line is gone', (await tools()) === 'rectangle,ellipse,path', await tools());
      await away();
      await ctx.screenshot('scribbled');
    });

    await ctx.step('a quick drag still pans', async () => {
      const before = await away();
      const from = await at(0.7, 0.9);
      const to = await at(0.5, 0.9);
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      await page.mouse.move(to.x, to.y, { steps: 8 });
      await page.mouse.up();
      check('the chart moved', !before.equals(await away()));
      check('nothing added', (await tools()) === 'rectangle,ellipse,path', await tools());
    });

    await ctx.writeText('checks', checks.join('\n') + '\n');
  },
};
