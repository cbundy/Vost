import type { Locator } from 'playwright';
import type { Scenario } from '../scenario.ts';
import { storedDrawings } from '../saved.ts';
import { clickChevron, longPress, openFamily, pickRailTool, tapOutside } from '../rail.ts';

type Prefs = {
  drawingFavorites?: string[];
  drawingLastTool?: Record<string, string>;
  cursorKind?: string;
  favoritesBarPos?: { x: number; y: number };
};

/** The rail families that have tools, with the tool each button shows at first. */
const FAMILIES: { id: string; label: string; first: string; sections: string[] }[] = [
  { id: 'cursor', label: 'Cursor', first: 'Crosshair', sections: [] },
  { id: 'lines', label: 'Lines', first: 'Trend Line', sections: ['Lines', 'Channels', 'Pitchforks'] },
  { id: 'fib-gann', label: 'Fibonacci and Gann', first: 'Fibonacci Retracement', sections: ['Fibonacci', 'Gann'] },
  { id: 'patterns', label: 'Patterns', first: 'XABCD Pattern', sections: ['Chart patterns', 'Elliott waves', 'Cycles'] },
  { id: 'forecasting', label: 'Forecasting', first: 'Long Position', sections: ['Forecasting', 'Volume-based', 'Ranges'] },
  { id: 'brush', label: 'Brush', first: 'Brush', sections: [] },
  { id: 'shapes', label: 'Shapes', first: 'Rectangle', sections: ['Shapes', 'Curves'] },
  { id: 'arrows', label: 'Arrows', first: 'Arrow Marker', sections: ['Arrows', 'Stylized'] },
  { id: 'text', label: 'Text', first: 'Text', sections: ['Text and notes', 'Labels', 'Content'] },
];

export const drawingRail: Scenario = {
  name: 'drawing-rail',
  touch: ['narrow'],
  keepPrefs: true,
  description:
    'Drawing rail families: the tool search (button, `;`, recent tools, filtering, keyboard), one button per family, flyouts with section headings, keyboard use, long press, last tool and favourites kept across a reload, the favourites bar (drag, clamp, kept position), Dot and Arrow cursors, the eraser with undo, the Drawing options menu (drag to place points, draw by holding, toolbar after drawing, a this-chart-only line on one of two charts), and on phones (390x844 and 360x740, by touch) the same rail: every family, the magnet and the hides by long press, Drawing options and Delete by tap, the switches, a star and the favourites bar, and the rail at 508x1144',
  viewports: ['desktop', 'narrow'],
  async run(ctx) {
    const { page } = ctx;
    const checks: string[] = [];
    const check = (label: string, ok: boolean, detail = '') => {
      checks.push(`${ok ? 'ok  ' : 'FAIL'} ${label}${detail ? ` - ${detail}` : ''}`);
      if (!ok) throw new Error(`check failed: ${label} ${detail}`);
    };
    const prefs = async () => {
      await page.waitForTimeout(700); // past the prefs debounce
      return ((await ctx.settings.get('prefs.v1')) ?? {}) as Prefs;
    };
    const stored = async () => {
      await page.waitForTimeout(700);
      return (await storedDrawings(ctx)) as { id: string; tool: string }[];
    };
    const box = async () => {
      const b = await page.locator('.chart-container').boundingBox();
      if (!b) throw new Error('chart container has no box');
      return b;
    };
    const at = async (fx: number, fy: number) => {
      const b = await box();
      return { x: b.x + b.width * fx, y: b.y + b.height * fy };
    };
    const rail = page.getByRole('toolbar', { name: 'Drawing tools', exact: true });
    const favBar = page.getByRole('toolbar', { name: 'Favorite drawing tools' });
    const groupBtn = (name: string) => rail.getByRole('button', { name, exact: true });
    const chevron = (label: string) => rail.getByRole('button', { name: `Open ${label} tools`, exact: true });
    const pressedOf = async (name: string) => (await groupBtn(name).getAttribute('aria-pressed')) === 'true';

    await ctx.step('open app', () => page.goto('/'));
    await ctx.waitForChart();

    if (ctx.viewport === 'narrow') {
      /** The element's box lies wholly in the window. */
      const inWindow = async (label: string, el: Locator) => {
        await page.waitForTimeout(250); // past the fade and the placement
        const b = (await el.boundingBox())!;
        const vp = page.viewportSize()!;
        check(`${label} is inside the ${vp.width}x${vp.height} window`, b.x >= 0 && b.y >= 0 && b.x + b.width <= vp.width && b.y + b.height <= vp.height, JSON.stringify(b));
      };
      const switches = ['Stay in drawing mode', 'Lock', 'Hide onchart indicators'];

      for (const size of [{ width: 360, height: 740 }, { width: 390, height: 844 }]) {
        const at = `${size.width}x${size.height}`;
        await ctx.step(`${at}: the rail is beside the chart`, async () => {
          await page.setViewportSize(size);
          await page.waitForTimeout(250);
          check(`${at}: the rail is visible`, await rail.isVisible());
          check(`${at}: no Drawing tools button in the chart toolbar`, (await page.locator('.chart-toolbar').getByRole('button', { name: 'Drawing tools', exact: true }).count()) === 0);
          const r = (await rail.boundingBox())!;
          const c = await box();
          check(`${at}: the rail is 53px wide and the chart starts at it`, Math.round(r.width) === 53 && Math.abs(c.x - (r.x + r.width)) < 1, `rail ${r.width}, chart x=${c.x}`);
          check(`${at}: the rail selects no text`, (await rail.evaluate((el) => getComputedStyle(el).userSelect)) === 'none');
        });
        if (size.width === 390) await ctx.screenshot('rail');

        await ctx.step(`${at}: a long press opens each family without picking, inside the window`, async () => {
          for (const f of FAMILIES) {
            const pressed = await pressedOf(f.first);
            const flyout = await openFamily(page, f.label, { touch: true });
            await inWindow(`${at}: the ${f.label} flyout`, flyout);
            check(`${at}: ${f.label} picked nothing`, (await pressedOf(f.first)) === pressed && (await page.getByRole('dialog').count()) === 0);
            check(`${at}: ${f.label} selected no text`, (await page.evaluate(() => getSelection()!.toString())) === '');
            const scroll = await flyout.evaluate((el) => ({ sh: el.scrollHeight, ch: el.clientHeight, overflow: getComputedStyle(el).overflowY }));
            if (scroll.sh > scroll.ch) {
              const last = flyout.locator('.fly-row, .fly-tile').last();
              await last.scrollIntoViewIfNeeded();
              await inWindow(`${at}: the last row of the scrolled ${f.label} flyout`, last);
              check(`${at}: the taller ${f.label} flyout scrolls`, scroll.overflow === 'auto', JSON.stringify(scroll));
              await flyout.evaluate((el) => (el.scrollTop = 0));
            }
            if (f.id === 'lines' && size.width === 390) await ctx.screenshot('flyout-lines');
            await tapOutside(page);
          }
          check(
            `${at}: a long press on a rail button leaves no browser menu`,
            await groupBtn('Trend Line').evaluate((el) => !el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))),
          );
        });

        await ctx.step(`${at}: picking a row picks the tool and closes the flyout`, async () => {
          await pickRailTool(page, 'Lines', 'Ray', { touch: true });
          await page.locator('.drawing-flyout').waitFor({ state: 'detached' });
          check(`${at}: Ray is on the Lines button and pressed`, await pressedOf('Ray'));
          await pickRailTool(page, 'Lines', 'Trend Line', { touch: true });
          await page.locator('.drawing-flyout').waitFor({ state: 'detached' });
          check(`${at}: back to Trend Line`, await pressedOf('Trend Line'));
        });

        await ctx.step(`${at}: a tap on Measure picks the measure`, async () => {
          await groupBtn('Measure').tap();
          check(`${at}: Measure is pressed`, await pressedOf('Measure'));
          check(`${at}: Measure opens no list`, (await page.getByRole('menu').count()) === 0);
          await page.keyboard.press('Escape');
          check(`${at}: Escape returns to Crosshair`, await pressedOf('Crosshair'));
        });

        await ctx.step(`${at}: a long press opens the magnet menu`, async () => {
          await longPress(page, groupBtn('Magnet'));
          const magnet = page.getByRole('menu', { name: 'Magnet modes' });
          await magnet.waitFor();
          await inWindow(`${at}: the magnet menu`, magnet);
          check(`${at}: the long press did not toggle the magnet`, !(await pressedOf('Magnet')));
          await tapOutside(page);
        });

        await ctx.step(`${at}: a long press opens both hides`, async () => {
          const eye = page.locator('[data-rail-group="hide"] > .rail-btn');
          await longPress(page, eye);
          const hide = page.getByRole('menu', { name: 'Hide', exact: true });
          await hide.waitFor();
          await inWindow(`${at}: the Hide menu`, hide);
          check(`${at}: the menu has both hides`, (await hide.getByRole('menuitemcheckbox').count()) === 2);
          check(`${at}: the long press hid nothing`, (await eye.getAttribute('aria-pressed')) === 'false');
          await tapOutside(page);
        });

        if (size.height === 740) {
          await ctx.step(`${at}: a swipe scrolls the rail to Delete and opens nothing`, async () => {
            const cdp = await page.context().newCDPSession(page);
            const r = (await rail.boundingBox())!;
            const x = r.x + r.width / 2;
            const from = r.y + r.height - 60;
            await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: from, id: 1 }] });
            for (let i = 1; i <= 16; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: from - i * 30, id: 1 }] });
            await page.waitForTimeout(700); // longer than a long press
            await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
            await cdp.detach();
            await page.waitForTimeout(500);
            const b = (await groupBtn('Delete').boundingBox())!;
            check(`${at}: Delete is in view after the swipe`, b.y >= r.y && b.y + b.height <= r.y + r.height + 0.5, JSON.stringify(b));
            check(`${at}: the swipe opened nothing`, (await page.getByRole('menu').count()) === 0);
            await rail.evaluate((el) => (el.scrollTop = 0));
          });
        }

        await ctx.step(`${at}: the switches toggle with a tap`, async () => {
          for (const name of switches) {
            await groupBtn(name).tap();
            check(`${at}: ${name} on`, await pressedOf(name));
            await groupBtn(name).tap();
            check(`${at}: ${name} off`, !(await pressedOf(name)));
          }
        });

        await ctx.step(`${at}: a tap opens Drawing options`, async () => {
          await groupBtn('Drawing options').tap();
          const menu = page.getByRole('menu', { name: 'Drawing options' });
          await menu.waitFor();
          await inWindow(`${at}: Drawing options`, menu);
          for (const name of ['Drag to place points', 'Draw by holding', 'Toolbar after drawing']) check(`${at}: ${name} is checked`, (await menu.getByRole('menuitemcheckbox', { name, exact: true }).getAttribute('aria-checked')) === 'true');
          for (const name of ['This chart only', 'All charts in this layout', 'All my layouts']) check(`${at}: ${name} is listed`, (await menu.getByRole('menuitemradio', { name, exact: true }).count()) === 1);
          if (size.width === 390) await ctx.screenshot('options');
          await tapOutside(page);
        });

        await ctx.step(`${at}: a tap opens Delete`, async () => {
          await groupBtn('Delete').tap();
          const menu = page.getByRole('menu', { name: 'Delete' });
          await menu.waitFor();
          await inWindow(`${at}: Delete`, menu);
          const labels = (await menu.getByRole('menuitem').allTextContents()).join();
          check(`${at}: the five Remove items`, labels === 'Remove 0 Tools,Remove 2 Indicators,Remove 2 On-chart Indicators,Remove 0 Off-chart Indicators,Remove All', labels);
          check(`${at}: a zero item is disabled`, await menu.getByRole('menuitem', { name: 'Remove 0 Tools', exact: true }).isDisabled());
          check(`${at}: a non-zero item is enabled`, await menu.getByRole('menuitem', { name: 'Remove All', exact: true }).isEnabled());
          if (size.width === 390) await ctx.screenshot('remove');
          await tapOutside(page);
        });
      }

      await ctx.step('a tapped star puts a tool in the favourites bar', async () => {
        const flyout = await openFamily(page, 'Lines', { touch: true });
        const star = flyout.getByRole('button', { name: 'Favorite Ray', exact: true });
        await star.tap();
        check('the star is pressed', (await star.getAttribute('aria-pressed')) === 'true');
        check('the flyout stays open after a star', await flyout.isVisible());
        await tapOutside(page);
        check('the favourites bar shows with Ray', await favBar.getByRole('button', { name: 'Ray', exact: true }).isVisible());
        const fb = await favBar.boundingBox();
        const cb = await page.locator('.chart-main').boundingBox();
        check('the bar is inside the chart area', !!fb && !!cb && fb.x >= cb.x && fb.x + fb.width <= cb.x + cb.width + 0.5 && fb.y >= cb.y && fb.y + fb.height <= cb.y + cb.height + 0.5, JSON.stringify(fb));
        await ctx.screenshot('favorites');
        await favBar.getByRole('button', { name: 'Ray', exact: true }).tap();
        check('Ray pressed in the bar', (await favBar.getByRole('button', { name: 'Ray', exact: true }).getAttribute('aria-pressed')) === 'true');
      });

      await ctx.step("508x1144, the reference recording's width", async () => {
        await page.setViewportSize({ width: 508, height: 1144 });
        await page.waitForTimeout(400);
        check('508: the rail is 53px wide', Math.round((await rail.boundingBox())!.width) === 53);
        const tops: number[] = [];
        for (const f of FAMILIES) tops.push((await page.locator(`[data-rail-group="${f.id}"] > .rail-btn`).boundingBox())!.y);
        const pitches = [...new Set(tops.slice(1).map((y, i) => Math.round(y - tops[i])))].join();
        check('508: the family rows are 44px apart, as on desktop', pitches === '44', pitches);
        await ctx.screenshot('rail-508');
      });
      await ctx.writeText('checks', checks.join('\n') + '\n');
      return;
    }

    /* ---------------- desktop ---------------- */
    await ctx.step('Light: each state as in the reference stills, the measured sizes and the fades', async () => {
      await page.waitForTimeout(700);
      await ctx.settings.put('prefs.v1', { providerId: 'demo', symbol: 'DEMO', timeframe: '1d', mode: 'light' });
      await page.reload();
      await ctx.waitForChart();
      check('the Light appearance is on', (await page.locator('html').getAttribute('data-mode')) === 'light');
      const tip = page.locator('.rail-tip.shown');
      const railBox = (await rail.boundingBox())!;
      const away = async () => {
        await page.mouse.move(600, 500);
        await page.waitForTimeout(300);
      };
      const css = (locator: Locator, prop: string, pseudo?: string) => locator.evaluate((el, [p, ps]) => getComputedStyle(el, ps || null).getPropertyValue(p), [prop, pseudo ?? ''] as const);
      await away();
      await ctx.screenshot('light-rest');
      check('no tooltip and no chevron at rest', (await tip.count()) === 0 && (await css(chevron('Lines'), 'opacity')) === '0');
      check('a chevron at rest takes no click from the chart', (await css(chevron('Lines'), 'pointer-events')) === 'none');
      check('the rail is white', (await css(rail, 'background-color')) === 'rgb(255, 255, 255)');
      check('the rest icon colour', (await css(groupBtn('Text'), 'color')) === 'rgb(110, 110, 114)');

      await groupBtn('Text').hover();
      await tip.waitFor();
      await page.waitForTimeout(200);
      const t = (await tip.boundingBox())!;
      const b = (await groupBtn('Text').boundingBox())!;
      check('the tooltip is at x 70', Math.round(t.x - railBox.x) === 70, `${t.x - railBox.x}`);
      check('the two-line tooltip is 48px tall and centred on its button', Math.round(t.height) === 48 && Math.abs(t.y + t.height / 2 - (b.y + b.height / 2)) < 0.5, JSON.stringify(t));
      check('the hover fill and ink', (await css(groupBtn('Text'), 'background-color')) === 'rgb(244, 244, 244)' && (await css(groupBtn('Text'), 'color')) === 'rgb(34, 34, 34)');
      check('the chevron shows on its hovered row', (await css(chevron('Text'), 'opacity')) === '1');
      check('no native title is left on the rail', (await rail.locator('[title]').count()) === 0);
      await ctx.screenshot('light-hover-tooltip');
      await page.keyboard.press('Escape');
      await tip.waitFor({ state: 'detached' });
      check('Escape hides the tooltip', true);

      await away();
      await groupBtn('Magnet').hover();
      const magnetChevron = rail.getByRole('button', { name: 'Open Magnet modes', exact: true });
      await magnetChevron.hover();
      await tip.waitFor();
      await page.waitForTimeout(200);
      check('the hovered chevron is dark', (await css(magnetChevron, 'background-color')) === 'rgb(31, 34, 41)');
      await ctx.screenshot('light-chevron-hover');

      await groupBtn('Brush').click();
      await away();
      check('the selected button is near black with a white icon', (await css(groupBtn('Brush'), 'background-color')) === 'rgb(19, 23, 34)' && (await css(groupBtn('Brush'), 'color')) === 'rgb(255, 255, 255)');
      await ctx.screenshot('light-selected');
      await page.keyboard.press('Escape');

      await away();
      await groupBtn('Trend Line').hover();
      await tip.waitFor();
      await page.waitForTimeout(200);
      check('the tooltip has a chip per key', (await tip.locator('kbd').allTextContents()).join() === 'Alt,T');
      check('a chip is 18px tall', (await tip.locator('kbd').first().boundingBox())!.height === 18);
      await ctx.screenshot('light-tooltip-keys');

      for (const [name, keys] of [['Brush', 'Alt,B'], ['Rectangle', 'Alt,Shift,R']]) {
        await away();
        await tip.waitFor({ state: 'detached' });
        await groupBtn(name).hover();
        await tip.filter({ has: page.getByText(name, { exact: true }) }).waitFor();
        await page.waitForTimeout(200);
        check(`the ${name} tooltip has a chip per key`, (await tip.locator('kbd').allTextContents()).join() === keys);
        await ctx.screenshot(`light-tooltip-${name.toLowerCase()}`);
      }

      const flyoutShot = async (family: string, shot: string) => {
        await away();
        await clickChevron(chevron(family));
        const menu = page.getByRole('menu', { name: `${family} tools` });
        await menu.waitFor();
        check(`${family}: no tooltip while the flyout is open`, (await tip.count()) === 0);
        await page.mouse.move(600, 500);
        await page.waitForTimeout(300);
        const m = (await menu.boundingBox())!;
        const button = (await page.locator(`[data-rail-group] > button[aria-label="Open ${family} tools"]`).locator('..').boundingBox())!;
        check(`${family} flyout: 2px clear of the rail border, level with its button`, Math.round(m.x - railBox.x) === 55 && (Math.abs(m.y - button.y) < 0.5 || Math.round(m.y + m.height) === page.viewportSize()!.height - 8), JSON.stringify(m));
        const row = (await menu.locator('.fly-row').first().boundingBox())!;
        const headings = menu.locator('.fly-heading');
        check(`${family} flyout: 36px rows inset 5px, 27px headers`, row.height === 36 && row.x - m.x === 5 && ((await headings.count()) === 0 || (await headings.first().boundingBox())!.height === 27), JSON.stringify(row));
        check(`${family} flyout fades in over 167ms and out over 100ms`, (await css(menu, 'transition-duration')) === '0.167s');
        await ctx.screenshot(shot);
        return menu;
      };
      const lines = await flyoutShot('Lines', 'light-flyout-lines');
      const hovered = lines.getByRole('menuitemradio', { name: 'Ray', exact: true });
      await hovered.hover();
      await page.waitForTimeout(200);
      check('a hovered row is filled and shows its star', (await css(hovered.locator('..'), 'background-color')) === 'rgb(244, 244, 244)' && (await css(lines.getByRole('button', { name: 'Favorite Ray', exact: true }), 'opacity')) === '1');
      await ctx.screenshot('light-row-hover');
      await page.keyboard.press('Escape');
      const closing = page.locator('.drawing-flyout.closing');
      check('a closing flyout is no menu', (await page.getByRole('menu').count()) === 0);
      if ((await closing.count()) === 1) check('and takes no click', (await css(closing, 'pointer-events')) === 'none');
      await closing.waitFor({ state: 'detached' });
      // every other family, each to compare with its reference still
      for (const f of FAMILIES.filter((f) => f.id !== 'lines')) {
        await flyoutShot(f.label, `light-flyout-${f.id}`);
        await page.keyboard.press('Escape');
      }
      await away();
      await groupBtn('Measure').hover();
      await tip.filter({ has: page.getByText('Measure (Shift+drag on chart)', { exact: true }) }).waitFor();
      await page.waitForTimeout(200);
      check('the measure tooltip has its gesture chips', (await tip.locator('kbd').allTextContents()).join() === 'Shift,Left Click');
      check('the measure has no chevron', (await rail.getByRole('button', { name: 'Open Measure tools', exact: true }).count()) === 0);
      await ctx.screenshot('light-tip-measure');
      await groupBtn('Measure').click();
      await away();
      check('the measure is pressed while it is the tool', await pressedOf('Measure'));
      await ctx.screenshot('light-measure-selected');
      await page.keyboard.press('Escape');

      await away();
      await clickChevron(magnetChevron);
      const magnet = page.getByRole('menu', { name: 'Magnet modes' });
      await magnet.waitFor();
      await page.mouse.move(600, 500);
      await page.waitForTimeout(300);
      const selected = magnet.getByRole('menuitemradio', { name: /Off|Weak|Strong/ }).and(magnet.locator('[aria-checked="true"]'));
      check('the selected row is near black', (await css(selected.locator('..'), 'background-color')) === 'rgb(19, 23, 34)' && (await css(selected, 'color')) === 'rgb(255, 255, 255)');
      check('a menu fades in over 133ms', (await css(magnet, 'transition-duration')) === '0.133s');
      await ctx.screenshot('light-menu-magnet');
      await magnet.getByRole('menuitemradio', { name: 'Weak magnet', exact: true }).hover();
      await page.waitForTimeout(200);
      await ctx.screenshot('light-menu-row-hover');
      await page.keyboard.press('Escape');
      for (const [name, shot] of [['Delete', 'light-menu-remove'], ['Drawing options', 'light-menu-options']] as const) {
        await away();
        await groupBtn(name).click();
        const menu = page.getByRole('menu', { name });
        await menu.waitFor();
        await page.mouse.move(600, 500);
        await page.waitForTimeout(300);
        const m = (await menu.boundingBox())!;
        const button = (await groupBtn(name).boundingBox())!;
        check(`${name} menu: at x 55, level with its button or kept on screen`, Math.round(m.x - railBox.x) === 55 && (Math.abs(m.y - button.y) < 0.5 || Math.round(m.y + m.height) === page.viewportSize()!.height - 8), JSON.stringify(m));
        await ctx.screenshot(shot);
        await page.keyboard.press('Escape');
      }

      // one frame of each fade: the transition is paused half way through
      const half = async (selector: string) => {
        await page.waitForFunction((s) => document.querySelector(s)?.getAnimations().length, selector);
        await page.locator(selector).evaluate((el) => {
          for (const a of el.getAnimations()) {
            a.pause();
            a.currentTime = 40;
          }
        });
        const opacity = Number(await css(page.locator(selector), 'opacity'));
        check(`${selector} is part way through its fade`, opacity > 0 && opacity < 1, `${opacity}`);
      };
      await away();
      await groupBtn('Text').hover();
      await half('.rail-tip.shown');
      await ctx.screenshot('light-tooltip-mid-fade');
      await away();
      await clickChevron(chevron('Lines'));
      await half('.drawing-flyout.shown');
      await ctx.screenshot('light-flyout-mid-fade');
      await page.keyboard.press('Escape');

      await away();
      await groupBtn('Trend Line').focus();
      await page.keyboard.press('Tab');
      check('Tab reaches the chevron, which shows', (await chevron('Lines').evaluate((el) => el === document.activeElement)) && (await css(chevron('Lines'), 'opacity')) === '1');
      await page.keyboard.press('Shift+Tab');
      await tip.waitFor();
      check('keyboard focus shows the tooltip', true);
      await groupBtn('Trend Line').press('ArrowRight');
      await page.getByRole('menu', { name: 'Lines tools' }).waitFor();
      await page.keyboard.press('Tab');
      await page.waitForTimeout(300);
      const landed = await page.evaluate(() => document.activeElement?.closest('[data-rail-group]')?.getAttribute('data-rail-group') ?? document.activeElement?.tagName);
      check('Tab out of a flyout stays in the rail, after its row', landed === 'lines' || landed === 'fib-gann', `${landed}`);

      const tipShot = async (button: string, text: string, shot: string) => {
        await away();
        await groupBtn(button).hover();
        // by its text: a tooltip that keyboard focus left showing would pass a bare wait
        await tip.filter({ has: page.getByText(text, { exact: true }) }).waitFor();
        await page.waitForTimeout(200);
        check(`the ${button} tooltip is the only one`, (await tip.count()) === 1);
        await ctx.screenshot(shot);
      };
      await tipShot('Lock', 'Lock', 'light-tip-lock');
      await tipShot('Delete', 'Delete', 'light-tip-delete');
      await tipShot('Magnet', 'Magnet: Off', 'light-tip-magnet-off');
      for (const mode of ['Weak magnet', 'Strong magnet']) {
        await clickChevron(magnetChevron);
        await magnet.getByRole('menuitemradio', { name: mode, exact: true }).click();
        await tipShot('Magnet', `Magnet: ${mode}`, `light-tip-magnet-${mode.split(' ')[0].toLowerCase()}`);
      }
      await groupBtn('Magnet').click();
      await tipShot('Hide onchart indicators', 'Hide onchart indicators', 'light-tip-eye');

      const eyeChevron = rail.getByRole('button', { name: 'Open Hide options', exact: true });
      await away();
      await clickChevron(eyeChevron);
      const hide = page.getByRole('menu', { name: 'Hide', exact: true });
      await hide.waitFor();
      await page.mouse.move(600, 500);
      await page.waitForTimeout(300);
      await ctx.screenshot('light-menu-eye');
      await hide.getByRole('menuitemcheckbox', { name: 'Hide all drawings', exact: true }).click();
      await away();
      await groupBtn('Trend Line').hover();
      await tip.waitFor();
      check('a disabled button still has its tooltip', (await groupBtn('Trend Line').isDisabled()) && (await tip.locator('span').first().textContent()) === 'Trend Line');
      await away();
      await ctx.screenshot('light-eye-pressed');
      await groupBtn('Hide all drawings').click();

      await page.emulateMedia({ reducedMotion: 'reduce' });
      await away();
      await clickChevron(chevron('Lines'));
      const still = page.getByRole('menu', { name: 'Lines tools' });
      await still.waitFor();
      check('with reduced motion the flyout does not fade', (await css(still, 'transition-duration')) === '0s');
      await page.keyboard.press('Escape');
      // no fade to wait for: the panel is dropped in the next frame
      await page.locator('.drawing-flyout').waitFor({ state: 'detached', timeout: 90 });
      check('and is gone at once', true);
      await groupBtn('Text').hover();
      await tip.waitFor();
      check('nor does the tooltip', (await css(tip, 'transition-duration')) === '0s');
      await page.emulateMedia({ reducedMotion: 'no-preference' });
      // the rest of the run starts from the app as it opened
      await page.waitForTimeout(700);
      await ctx.settings.put('prefs.v1', { providerId: 'demo', symbol: 'DEMO', timeframe: '1d' });
      await page.reload();
      await ctx.waitForChart();
    });

    await ctx.step("the tool search, at the reference recording's 508x1144 in Light", async () => {
      const desktop = page.viewportSize()!;
      await page.setViewportSize({ width: 508, height: 1144 });
      const load = async (look: 'openmarket' | 'flat') => {
        await page.waitForTimeout(700);
        const cur = ((await ctx.settings.get('prefs.v1')) ?? {}) as object;
        await ctx.settings.put('prefs.v1', { ...cur, providerId: 'demo', symbol: 'DEMO', timeframe: '1d', mode: 'light', look });
        await page.reload();
        await ctx.waitForChart();
        check(`the ${look} look is on`, (await page.locator('html').getAttribute('data-look')) === look);
      };
      await load('openmarket');
      const search = groupBtn('Search tools');
      const panel = page.getByRole('dialog', { name: 'Search tools' });
      const field = panel.getByRole('combobox', { name: 'Search tools' });
      const options = panel.getByRole('option');
      const labels = async (section: 'recent' | 'all') => (await panel.locator(`[data-section="${section}"] [role="option"] .fly-label`).allTextContents()).join();
      const activeLabel = async () => (await panel.locator('[role="option"][aria-selected="true"] .fly-label').allTextContents()).join();
      const gone = () => page.locator('.tool-search').waitFor({ state: 'detached' });
      const away = async () => {
        await page.mouse.move(470, 800);
        await page.waitForTimeout(300);
      };

      check('the search button is first on the rail', await rail.evaluate((el) => el.firstElementChild?.querySelector('button')?.getAttribute('aria-label') === 'Search tools'));
      const sb = (await search.boundingBox())!;
      const cursor = (await groupBtn('Crosshair').boundingBox())!;
      check('Cursor is 44px below it, with no divider', Math.round(cursor.y - sb.y) === 44, `${cursor.y - sb.y}`);
      check('it has no corner mark', (await search.evaluate((el) => getComputedStyle(el, '::after').display)) === 'none');
      const tip = page.locator('.rail-tip.shown');
      await search.hover();
      await tip.waitFor();
      await page.waitForTimeout(200);
      check('the tooltip reads Search tools with one ; chip', (await tip.locator('span').first().textContent()) === 'Search tools' && (await tip.locator('kbd').allTextContents()).join('|') === ';');
      await ctx.screenshot('search-tooltip');

      await search.click();
      await panel.waitFor();
      check('with nothing used yet there is no Recent heading', (await panel.locator('[data-section="recent"]').count()) === 0 && (await panel.locator('[data-section="all"]').count()) === 1);
      await search.click();
      await gone();
      check('a second click closes it', (await search.getAttribute('aria-expanded')) === 'false');

      await groupBtn('Measure').click();
      for (const [family, tool] of [['Text', 'Text'], ['Arrows', 'Arrow Marker'], ['Shapes', 'Rectangle'], ['Forecasting', 'Short Position']]) await pickRailTool(page, family, tool);
      await page.keyboard.press('Escape');
      const used = 'Short Position,Rectangle,Arrow Marker,Text,Measure';
      await page.waitForTimeout(700);
      await page.reload();
      await ctx.waitForChart();

      /** The panel's boxes against still 0138-25; returns nothing, checks each. */
      const measure = async (look: string) => {
        const p = (await panel.boundingBox())!;
        const button = (await search.boundingBox())!;
        check(`${look}: the panel is at x 55, level with its button`, Math.abs(p.x - 55) <= 1 && Math.abs(p.y - button.y) < 0.5, JSON.stringify({ p, button }));
        check(`${look}: 296px wide and 352px tall`, Math.abs(p.width - 296) <= 1 && Math.abs(p.height - 352) <= 1, JSON.stringify(p));
        const f = (await panel.locator('.tool-search-field').boundingBox())!;
        check(`${look}: the field is 36px tall, inset 7px`, f.height === 36 && Math.abs(f.x - p.x - 7) <= 1 && Math.abs(f.y - p.y - 7) <= 1 && Math.abs(f.width - 282) <= 1, JSON.stringify(f));
        const heading = (await panel.locator('.fly-heading').first().boundingBox())!;
        const rows = await panel.locator('.fly-row').evaluateAll((els) => els.slice(0, 6).map((el) => el.getBoundingClientRect().toJSON() as DOMRect));
        check(`${look}: the heading is 28px, 6px under the field`, Math.abs(heading.height - 28) <= 1 && Math.abs(heading.y - (f.y + f.height) - 6) <= 1, JSON.stringify(heading));
        check(`${look}: rows are 36px, 34px under the field`, rows.every((r) => r.height === 36) && Math.abs(rows[0].y - (f.y + f.height) - 34) <= 1, JSON.stringify(rows[0]));
        check(`${look}: ALL TOOLS is 28px under the last recent row`, Math.abs(rows[5].y - rows[4].y - 64) <= 1, `${rows[5].y - rows[4].y}`);
        check(`${look}: the list fades at its bottom edge`, (await panel.locator('.tool-search-list').evaluate((el) => getComputedStyle(el).maskImage)).includes('linear-gradient'));
      };

      await search.click();
      await panel.waitFor();
      await away();
      check('the field has focus and its placeholder', (await field.evaluate((el) => el === document.activeElement)) && (await field.getAttribute('placeholder')) === 'Search tools');
      check('the button is expanded and filled', (await search.getAttribute('aria-expanded')) === 'true' && (await search.evaluate((el) => getComputedStyle(el).backgroundColor)) === 'rgb(244, 244, 244)');
      check('Recent lists the five, newest first, after a reload', (await labels('recent')) === used, await labels('recent'));
      check('All tools lists every entry in rail order', (await panel.locator('[data-section="all"] [role="option"]').count()) === (await options.count()) - 5 && (await labels('all')).startsWith('Crosshair,Arrow,Dot,Eraser,Trend Line'), await labels('all'));
      check('the first row is active', (await activeLabel()) === 'Short Position');
      check('the field names its active row', (await field.getAttribute('aria-activedescendant')) === (await options.first().getAttribute('id')));
      await measure('openmarket');
      await ctx.screenshot('search-panel');

      await field.fill('fib');
      check('typing filters by label, starts first', (await labels('all')).startsWith('Fib') && (await labels('all')).split(',').every((l) => /fib/i.test(l)), await labels('all'));
      check('a section with no match is hidden', (await panel.locator('[data-section="recent"]').count()) === 0);
      await ctx.screenshot('search-filtered');
      await field.fill('zzzz');
      check('no match shows one line', (await options.count()) === 0 && (await panel.getByText('No tools found', { exact: true }).isVisible()));
      await field.press('Escape');
      await gone();
      check('Escape closes and focuses the button', await search.evaluate((el) => el === document.activeElement));

      await search.press('ArrowRight');
      await panel.waitFor();
      check('ArrowRight opens it', true);
      await page.keyboard.press('ArrowUp');
      check('ArrowUp wraps to the last row, which is scrolled into view', (await activeLabel()) === (await options.last().locator('.fly-label').textContent()) && (await options.last().isVisible()));
      await page.keyboard.press('ArrowDown');
      check('and ArrowDown back to the first', (await activeLabel()) === 'Short Position' && (await panel.locator('.tool-search-list').evaluate((el) => el.scrollTop)) === 0);
      await page.keyboard.press('Tab');
      await gone();
      check('Tab closes it', true);
      await search.click();
      await page.mouse.click(470, 800);
      await gone();
      check('an outside press closes it', true);
      await search.click();
      await panel.waitFor();
      await page.setViewportSize({ width: 510, height: 1144 });
      await gone();
      await page.setViewportSize({ width: 508, height: 1144 });
      check('a window resize closes it', true);

      // one rail panel at a time, both ways
      await clickChevron(chevron('Lines'));
      await page.getByRole('menu', { name: 'Lines tools' }).waitFor();
      await page.keyboard.press(';');
      await panel.waitFor();
      await page.locator('.tool-flyout').waitFor({ state: 'detached' });
      check('`;` closes an open flyout', (await field.inputValue()) === '');
      await clickChevron(chevron('Lines'));
      await gone();
      check('a flyout closes the search', await page.getByRole('menu', { name: 'Lines tools' }).isVisible());
      await page.keyboard.press('Escape');
      await clickChevron(rail.getByRole('button', { name: 'Open Magnet modes', exact: true }));
      await page.getByRole('menu', { name: 'Magnet modes' }).waitFor();
      await page.keyboard.press(';');
      await panel.waitFor();
      await page.getByRole('menu', { name: 'Magnet modes' }).waitFor({ state: 'detached' });
      check('`;` closes an open menu', true);
      await page.keyboard.press('Escape');
      await gone();

      await page.mouse.click(470, 800);
      await away();
      await page.keyboard.press(';');
      await panel.waitFor();
      check('`;` opens it with the field focused and empty', (await field.evaluate((el) => el === document.activeElement)) && (await field.inputValue()) === '');
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('ArrowDown');
      check('two ArrowDowns reach the third row', (await activeLabel()) === 'Arrow Marker');
      await page.keyboard.press('Enter');
      await gone();
      check('Enter picks it and closes the panel', await pressedOf('Arrow Marker'));
      await ctx.screenshot('search-keyboard');
      await page.keyboard.press('Escape');

      await page.keyboard.press(';');
      await panel.waitFor();
      check('the pick moved to the front', (await labels('recent')) === 'Arrow Marker,Short Position,Rectangle,Text,Measure', await labels('recent'));
      await panel.locator('[data-section="all"] [data-entry="ray"]').click();
      await gone();
      check('a click picks a row', await pressedOf('Ray'));
      await page.keyboard.press('Escape');

      await clickChevron(rail.getByRole('button', { name: 'Open Hide options', exact: true }));
      await page.getByRole('menuitemcheckbox', { name: 'Hide all drawings', exact: true }).click();
      await search.click();
      await panel.waitFor();
      check('rows that cannot be picked are disabled, and the arrows skip them', (await panel.locator('[data-entry="ray"]').first().isDisabled()) && (await activeLabel()) === 'Crosshair', await activeLabel());
      await page.keyboard.press('Escape');
      await groupBtn('Hide all drawings').click();

      await load('flat');
      await search.click();
      await panel.waitFor();
      await away();
      await measure('flat');
      await ctx.screenshot('search-panel-flat');
      await page.keyboard.press('Escape');

      await page.setViewportSize(desktop);
      await load('openmarket');
      await search.click();
      await panel.waitFor();
      await page.mouse.move(600, 500);
      await page.waitForTimeout(300);
      await ctx.screenshot('search-panel-wide');
      await page.keyboard.press('Escape');
      await page.waitForTimeout(700);
      await ctx.settings.put('prefs.v1', { providerId: 'demo', symbol: 'DEMO', timeframe: '1d' });
      await page.reload();
      await ctx.waitForChart();
    });

    await ctx.step('the rail has one button per family with a chevron', async () => {
      const buttons = await rail.getByRole('button', { name: /^Open .* tools$/ }).count();
      check('one chevron per non-empty family', buttons === FAMILIES.length, `${buttons}`);
      for (const f of FAMILIES) {
        const b = groupBtn(f.first);
        check(`${f.label} shows ${f.first}`, (await b.getAttribute('data-tip')) === f.first);
        check(`${f.label} has aria-pressed`, (await b.getAttribute('aria-pressed')) !== null);
      }
      check('Crosshair pressed at start', await pressedOf('Crosshair'));
      check('two dividers', (await rail.getByRole('separator').count()) === 2);
      for (const name of ['Measure', 'Magnet', 'Stay in drawing mode', 'Lock', 'Hide onchart indicators', 'Drawing options', 'Delete']) check(`${name} is below the families`, await groupBtn(name).isVisible());
    });
    await ctx.screenshot('rail');

    const optionsBtn = groupBtn('Drawing options');
    const options = page.getByRole('menu', { name: 'Drawing options' });
    const option = (name: string) => options.getByRole(/points|holding|drawing/.test(name) ? 'menuitemcheckbox' : 'menuitemradio', { name, exact: true });
    const checked = async (name: string) => (await option(name).getAttribute('aria-checked')) === 'true';
    const choose = async (name: string) => {
      await optionsBtn.click();
      await option(name).click();
    };
    const clearDrawings = async () => {
      await groupBtn('Delete').click();
      const item = page.getByRole('menuitem', { name: /^Remove \d+ Tools?$/ });
      if (await item.isDisabled()) return page.keyboard.press('Escape');
      page.once('dialog', (d) => void d.accept());
      await item.click();
    };
    const drag = async (from: { x: number; y: number }, to: { x: number; y: number }) => {
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      await page.mouse.move(to.x, to.y, { steps: 12 });
      await page.mouse.up();
    };
    const toolbar = page.locator('.drawing-toolbar');
    const pickTrendLine = async () => {
      await clickChevron(chevron('Lines'));
      await page.getByRole('menuitemradio', { name: 'Trend Line', exact: true }).click();
    };

    await ctx.step('Drawing options: the menu, its defaults, the keyboard', async () => {
      await optionsBtn.focus();
      await page.keyboard.press('ArrowRight');
      await options.waitFor();
      check('Drag to place points, Draw by holding and Toolbar after drawing start checked', (await checked('Drag to place points')) && (await checked('Draw by holding')) && (await checked('Toolbar after drawing')));
      check('new drawings start on This chart only', await checked('This chart only'));
      const mb = (await options.boundingBox())!;
      const vp = page.viewportSize()!;
      check('the menu is inside the viewport', mb.x >= 0 && mb.y >= 0 && mb.x + mb.width <= vp.width && mb.y + mb.height <= vp.height, JSON.stringify(mb));
      await page.waitForTimeout(400); // the menu fades in
      await ctx.screenshot('options');
      await page.keyboard.press('Escape');
      check('Escape closes it with focus back', (await options.count()) === 0 && (await optionsBtn.evaluate((el) => el === document.activeElement)));
    });

    await ctx.step('Drag to place points off and Toolbar after drawing off, kept across a reload', async () => {
      await clearDrawings();
      await choose('Drag to place points');
      await choose('Toolbar after drawing');
      await page.waitForTimeout(700);
      await page.reload();
      await ctx.waitForChart();
      await optionsBtn.click();
      check('both are off after a reload', !(await checked('Drag to place points')) && !(await checked('Toolbar after drawing')));
      await page.keyboard.press('Escape');
      await pickTrendLine();
      const [a, b] = [await at(0.3, 0.6), await at(0.6, 0.4)];
      await drag(a, b);
      check('a press, drag and release places nothing', (await stored()).length === 0);
      await page.mouse.click(b.x, b.y);
      check('the next click places the line', (await stored()).length === 1);
      await page.waitForTimeout(300);
      check('nothing is selected, so no floating toolbar', (await toolbar.count()) === 0);
      await choose('Drag to place points');
      await choose('Toolbar after drawing');
      await clearDrawings();
      await pickTrendLine();
      await drag(a, b);
      check('with both on again, one drag places the line', (await stored()).length === 1);
      await toolbar.waitFor();
      check('and its toolbar shows', (await toolbar.count()) === 1);
      await clearDrawings();
    });

    await ctx.step('This chart only: a line drawn on one of two charts is not on the other', async () => {
      await page.getByRole('button', { name: 'Select layout' }).click();
      await page.getByRole('button', { name: '2 charts side by side', exact: true }).click();
      const cells = page.locator('.chart-cell');
      await cells.nth(1).locator('.chart-container canvas').first().waitFor();
      await page.waitForTimeout(1200);
      const point = async (n: number, fx: number, fy: number) => {
        const b = (await cells.nth(n).locator('.chart-container').boundingBox())!;
        return { x: b.x + b.width * fx, y: b.y + b.height * fy };
      };
      const activate = async (n: number) => {
        const p = await point(n, 0.1, 0.1);
        await page.mouse.click(p.x, p.y);
        await page.waitForTimeout(300);
      };
      // only the active chart's panel shows the rail's counts, and each chart has its own rail
      const inCell = async (n: number) => {
        await activate(n);
        const cellRail = cells.nth(n).getByRole('toolbar', { name: 'Drawing tools', exact: true });
        await cellRail.getByRole('button', { name: 'Delete', exact: true }).click();
        const label = await page.getByRole('menuitem', { name: /^Remove \d+ Tools?$/ }).textContent();
        await page.keyboard.press('Escape');
        return label;
      };
      await activate(0);
      const firstRail = cells.nth(0).getByRole('toolbar', { name: 'Drawing tools', exact: true });
      await clickChevron(firstRail.getByRole('button', { name: 'Open Lines tools', exact: true }));
      await page.getByRole('menuitemradio', { name: 'Trend Line', exact: true }).click();
      await drag(await point(0, 0.25, 0.6), await point(0, 0.65, 0.35));
      check('the line is stored for this chart only', (await stored()).length === 1 && JSON.stringify((await stored() as { scope?: { chart?: string } }[])[0].scope?.chart) === '"chart-1"');
      check('the first chart has it', (await inCell(0)) === 'Remove 1 Tool');
      check('the second chart does not', (await inCell(1)) === 'Remove 0 Tools');
      const mid = await point(1, 0.45, 0.475);
      await page.mouse.click(mid.x, mid.y);
      await page.waitForTimeout(300);
      check('a press where it would be selects nothing there', (await cells.nth(1).locator('.drawing-toolbar').count()) === 0);
      await page.mouse.move(2, 2);
      await ctx.screenshot('this-chart-only');
      await activate(0);
      await cells.nth(0).getByRole('toolbar', { name: 'Drawing tools', exact: true }).getByRole('button', { name: 'Delete', exact: true }).click();
      page.once('dialog', (d) => void d.accept());
      await page.getByRole('menuitem', { name: 'Remove 1 Tool', exact: true }).click();
      await page.getByRole('button', { name: 'Select layout' }).click();
      await page.getByRole('button', { name: '1 chart', exact: true }).click();
      await page.waitForTimeout(800);
      check('no drawings left', (await stored()).length === 0);
    });

    await ctx.step('every family opens a flyout with section headings', async () => {
      for (const f of FAMILIES) {
        await clickChevron(chevron(f.label));
        const menu = page.getByRole('menu', { name: `${f.label} tools` });
        await menu.waitFor();
        for (const s of f.sections) check(`${f.label} has the ${s} heading`, (await menu.getByRole('group', { name: s, exact: true }).count()) === 1);
        const items = await menu.getByRole('menuitemradio').count();
        check(`${f.label} lists tools`, items >= 1, `${items}`);
        // Rows have a star each; the icon tiles (Arrows, Stylized) have none.
        const tiles = await menu.locator('.fly-tile').count();
        check(`${f.label} rows have a star`, (await menu.getByRole('button', { name: /^Favorite / }).count()) === items - tiles);
        check(`${f.label} has its tiles`, tiles === (f.label === 'Arrows' ? 10 : 0), `${tiles}`);
        const mb = await menu.boundingBox();
        const vp = page.viewportSize()!;
        check(`${f.label} flyout is inside the viewport`, !!mb && mb.x >= 0 && mb.y >= 0 && mb.x + mb.width <= vp.width && mb.y + mb.height <= vp.height);
        await ctx.screenshot(`flyout-${f.id}`);
        await page.keyboard.press('Escape');
      }
      await clickChevron(chevron('Lines'));
      await clickChevron(chevron('Shapes'));
      check('only one flyout is open', (await page.getByRole('menu').count()) === 1);
      await page.mouse.click(...(Object.values(await at(0.5, 0.5)) as [number, number]));
      check('an outside press closes it', (await page.getByRole('menu').count()) === 0);
    });

    await ctx.step('keyboard: ArrowRight opens, arrows move and wrap, Escape closes with focus back', async () => {
      await groupBtn('Trend Line').focus();
      await page.keyboard.press('ArrowRight');
      const menu = page.getByRole('menu', { name: 'Lines tools' });
      await menu.waitFor();
      const items = menu.getByRole('menuitemradio');
      const focused = async () => page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.textContent ?? '');
      check('focus starts on the current tool', (await focused()).includes('Trend Line') || (await items.first().evaluate((el) => el === document.activeElement)));
      await page.keyboard.press('ArrowDown');
      check('ArrowDown moves to Ray', (await focused()).includes('Ray'));
      await page.keyboard.press('End');
      check('End goes to Inside Pitchfork', (await focused()).includes('Inside Pitchfork'));
      await page.keyboard.press('ArrowDown');
      check('ArrowDown wraps to Trend Line', (await focused()).includes('Trend Line'));
      await page.keyboard.press('ArrowUp');
      check('ArrowUp wraps to Inside Pitchfork', (await focused()).includes('Inside Pitchfork'));
      await page.keyboard.press('Home');
      check('Home goes to Trend Line', (await focused()).includes('Trend Line'));
      await ctx.screenshot('keyboard');
      await page.keyboard.press('Escape');
      check('Escape closes it', (await page.getByRole('menu').count()) === 0);
      check('focus is back on the group button', await groupBtn('Trend Line').evaluate((el) => el === document.activeElement));
      await page.keyboard.press('ArrowRight');
      await menu.waitFor();
      await page.keyboard.press('ArrowLeft');
      check('ArrowLeft closes it too', (await page.getByRole('menu').count()) === 0);
      check('focus is back again', await groupBtn('Trend Line').evaluate((el) => el === document.activeElement));
      await page.keyboard.press('ArrowRight');
      await menu.waitFor();
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Enter');
      check('Enter picks Extended Line and closes the menu', (await page.getByRole('menu').count()) === 0 && (await groupBtn('Extended Line').getAttribute('aria-pressed')) === 'true');
      await page.keyboard.press('Escape');
      check('Escape leaves the tool', await pressedOf('Crosshair'));
    });

    await ctx.step('the Lines list has dividers and shortcut hints, and Alt+letter picks those tools', async () => {
      await clickChevron(chevron('Lines'));
      const menu = page.getByRole('menu', { name: 'Lines tools' });
      await menu.waitFor();
      const borders = await menu.locator('.fly-section').evaluateAll((els) => els.map((e) => getComputedStyle(e).borderTopWidth));
      check('a 1px divider above every section but the first', borders.length > 1 && borders[0] === '0px' && borders.slice(1).every((b) => b === '1px'), borders.join());
      const hinted: [string, string][] = [['Trend Line', 'T'], ['Horizontal Line', 'H'], ['Horizontal Ray', 'J'], ['Vertical Line', 'V'], ['Cross Line', 'C']];
      for (const [name, letter] of hinted) {
        const item = menu.getByRole('menuitemradio', { name, exact: true });
        check(`${name} shows Alt+${letter}`, (await item.locator('.fly-hint').textContent()) === `Alt+${letter}`);
        check(`${name} announces its keys`, (await item.getAttribute('aria-keyshortcuts')) === `Alt+${letter} F`);
      }
      check('only those five have a hint', (await menu.locator('.fly-hint').count()) === hinted.length);
      await ctx.screenshot('flyout-hints');
      await page.keyboard.press('Escape');
      for (const [name, letter] of hinted) {
        await page.keyboard.press(`Alt+${letter}`);
        check(`Alt+${letter} picks ${name}`, await pressedOf(name));
      }
      await page.keyboard.press('Escape');
      const search = page.locator('.topbar .symbol-search input');
      await search.focus();
      await page.keyboard.press('Alt+T');
      check('Alt+T does nothing in a text field', await pressedOf('Crosshair'));
      await search.press('Escape');
      await search.blur();
      await page.keyboard.press('Alt+T');
      check('Alt+T picks Trend Line', await pressedOf('Trend Line'));
      await ctx.screenshot('alt-t');
      await page.keyboard.press('Escape');
    });

    await ctx.step('Fibonacci, Brush, Rectangle and Note show their keys on their rows and are picked by them', async () => {
      const hinted: [family: string, name: string, chord: string][] = [
        ['Fibonacci and Gann', 'Fibonacci Retracement', 'Alt+F'],
        ['Brush', 'Brush', 'Alt+B'],
        ['Shapes', 'Rectangle', 'Alt+Shift+R'],
        ['Text', 'Note', 'Alt+N'],
      ];
      for (const [family, name, chord] of hinted) {
        await clickChevron(chevron(family));
        const item = page.getByRole('menu', { name: `${family} tools` }).getByRole('menuitemradio', { name, exact: true });
        check(`${name} shows ${chord}`, (await item.locator('.fly-hint').textContent()) === chord);
        check(`${name} announces its keys`, (await item.getAttribute('aria-keyshortcuts')) === `${chord} F`);
        await page.keyboard.press('Escape');
      }
      for (const [, name, chord] of hinted) {
        await page.keyboard.press(chord);
        check(`${chord} picks ${name}`, await pressedOf(name));
        await page.keyboard.press('Escape');
      }
      await page.keyboard.press('Alt+R');
      await page.keyboard.press('Alt+Shift+T');
      check('Alt+R and Alt+Shift+T pick nothing', await pressedOf('Crosshair'));
      // the Text button shows its last tool: put it back for the steps after this one
      await clickChevron(chevron('Text'));
      await page.getByRole('menuitemradio', { name: 'Text', exact: true }).click();
      await page.keyboard.press('Escape');
    });

    await ctx.step('a long press opens the flyout', async () => {
      const b = await groupBtn('Brush').boundingBox();
      if (!b) throw new Error('no box');
      await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
      await page.mouse.down();
      await page.waitForTimeout(650);
      await page.mouse.up();
      await page.getByRole('menu', { name: 'Brush tools' }).waitFor();
      check('long press opened Brush', true);
      check('the long press did not pick the tool', (await groupBtn('Brush').getAttribute('aria-pressed')) === 'false');
      await page.keyboard.press('Escape');
    });

    await ctx.step('the last tool of a family shows on its button, also after a reload', async () => {
      await clickChevron(chevron('Lines'));
      await page.getByRole('menuitemradio', { name: 'Ray', exact: true }).click();
      check('the menu closed', (await page.getByRole('menu').count()) === 0);
      check('Lines shows Ray, pressed', (await groupBtn('Ray').getAttribute('aria-pressed')) === 'true');
      await page.keyboard.press('Escape');
      check('lastTool saved', (await prefs()).drawingLastTool?.lines === 'ray');
      await page.reload();
      await ctx.waitForChart();
      check('after a reload Lines still shows Ray', (await groupBtn('Ray').getAttribute('data-tip')) === 'Ray');
      await ctx.screenshot('last-tool');
    });

    await ctx.step('a star favourites a tool without closing the menu; the bar shows it', async () => {
      check('no bar without favourites', (await favBar.count()) === 0);
      await clickChevron(chevron('Lines'));
      const menu = page.getByRole('menu', { name: 'Lines tools' });
      await menu.getByRole('button', { name: 'Favorite Ray', exact: true }).click();
      await menu.getByRole('button', { name: 'Favorite Trend Line', exact: true }).click();
      check('the menu is still open', (await page.getByRole('menu').count()) === 1);
      check('the star is pressed', (await menu.getByRole('button', { name: 'Favorite Ray', exact: true }).getAttribute('aria-pressed')) === 'true');
      await menu.getByRole('button', { name: 'Favorite Trend Line', exact: true }).click();
      await page.keyboard.press('Escape');
      const order = (await prefs()).drawingFavorites;
      check('favourites saved in order', JSON.stringify(order) === JSON.stringify(['ray']), JSON.stringify(order));
      await clickChevron(chevron('Cursor'));
      await page.getByRole('menu', { name: 'Cursor tools' }).getByRole('button', { name: 'Favorite Eraser', exact: true }).click();
      await page.keyboard.press('Escape');
      check('the bar lists Ray then Eraser', (await favBar.getByRole('button').count()) === 2 && (await favBar.getByRole('button').first().getAttribute('title')) === 'Ray');
      await favBar.getByRole('button', { name: 'Ray', exact: true }).click();
      check('picking from the bar presses it', (await favBar.getByRole('button', { name: 'Ray', exact: true }).getAttribute('aria-pressed')) === 'true');
      check('and the rail', await pressedOf('Ray'));
      await page.keyboard.press('Escape');
      await ctx.screenshot('favorites');
    });

    await ctx.step('the bar drags by its grip, stays inside the chart and keeps its place after a reload', async () => {
      const grip = favBar.getByRole('separator', { name: 'Move favorites bar' });
      const area = (await page.locator('.chart-main').boundingBox())!;
      const start = (await favBar.boundingBox())!;
      const g = (await grip.boundingBox())!;
      await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2);
      await page.mouse.down();
      await page.mouse.move(g.x + g.width / 2 + 200, g.y + g.height / 2 + 160, { steps: 10 });
      await page.mouse.up();
      const moved = (await favBar.boundingBox())!;
      check('the bar moved right and down', Math.abs(moved.x - (start.x + 200)) < 3 && Math.abs(moved.y - (start.y + 160)) < 3, `${JSON.stringify(start)} -> ${JSON.stringify(moved)}`);
      await ctx.screenshot('bar-dragged');
      const p = (await prefs()).favoritesBarPos;
      check('the position is saved', !!p && Math.abs(p.x - (moved.x - area.x)) < 2 && Math.abs(p.y - (moved.y - area.y)) < 2, JSON.stringify(p));
      await page.reload();
      await ctx.waitForChart();
      const again = (await favBar.boundingBox())!;
      check('the position is kept after a reload', Math.abs(again.x - moved.x) < 2 && Math.abs(again.y - moved.y) < 2, `${JSON.stringify(moved)} vs ${JSON.stringify(again)}`);
      // far outside: clamped to the chart area
      const g2 = (await favBar.getByRole('separator', { name: 'Move favorites bar' }).boundingBox())!;
      await page.mouse.move(g2.x + 3, g2.y + 3);
      await page.mouse.down();
      await page.mouse.move(area.x + area.width + 400, area.y + area.height + 400, { steps: 10 });
      await page.mouse.up();
      const far = (await favBar.boundingBox())!;
      check('dragged past the corner it stays inside the chart area', far.x + far.width <= area.x + area.width + 0.5 && far.y + far.height <= area.y + area.height + 0.5 && far.x >= area.x && far.y >= area.y, JSON.stringify(far));
      const g3 = (await favBar.getByRole('separator', { name: 'Move favorites bar' }).boundingBox())!;
      await page.mouse.move(g3.x + 3, g3.y + 3);
      await page.mouse.down();
      await page.mouse.move(area.x - 400, area.y - 400, { steps: 10 });
      await page.mouse.up();
      const near = (await favBar.boundingBox())!;
      check('dragged past the top-left it stays inside', near.x >= area.x - 0.5 && near.y >= area.y - 0.5, JSON.stringify(near));
      // park it back where it does not hide the drawing area used below
      const g4 = (await favBar.getByRole('separator', { name: 'Move favorites bar' }).boundingBox())!;
      await page.mouse.move(g4.x + 3, g4.y + 3);
      await page.mouse.down();
      await page.mouse.move(g4.x + 300, g4.y + 10, { steps: 10 });
      await page.mouse.up();
    });

    await ctx.step('the Dot and Arrow cursors hide the crosshair lines and keep the labels', async () => {
      const b = await box();
      const px = b.x + b.width * 0.5;
      const py = b.y + b.height * 0.6;
      /**
       * A band of the plot above the data, and the price label beside the pointer. The vertical line snaps to the
       * nearest bar, so the band is wider than a bar's spacing to hold it wherever that bar is.
       */
      const strip = { x: px - 40, y: b.y + b.height * 0.15, width: 80, height: 50 };
      const label = { x: b.x + b.width - 62, y: py - 14, width: 60, height: 28 };
      const shoot = async (clip: { x: number; y: number; width: number; height: number }) => page.screenshot({ clip });
      await page.mouse.move(b.x + 5, b.y + 5);
      await page.waitForTimeout(200);
      const bareStrip = await shoot(strip);
      const bareLabel = await shoot(label);
      const kindShots: Record<string, { strip: Buffer; label: Buffer; cursor: string }> = {};
      for (const kind of ['Crosshair', 'Dot', 'Arrow']) {
        await clickChevron(chevron('Cursor'));
        await page.getByRole('menuitemradio', { name: kind, exact: true }).click();
        check(`${kind} pressed on the rail`, await pressedOf(kind));
        await page.mouse.move(px, py, { steps: 4 });
        await page.waitForTimeout(250);
        const cursor = await page.locator('.chart-container').evaluate((el) => (el as HTMLElement).style.cursor);
        kindShots[kind] = { strip: await shoot(strip), label: await shoot(label), cursor };
        await ctx.screenshot(`cursor-${kind === 'Crosshair' ? 'cross' : kind.toLowerCase()}`); // the file keeps the kind's id
        await page.mouse.move(b.x + 5, b.y + 5);
      }
      check('Crosshair draws the crosshair line', !kindShots.Crosshair.strip.equals(bareStrip));
      check('Dot draws no crosshair line', kindShots.Dot.strip.equals(bareStrip));
      check('Arrow draws no crosshair line', kindShots.Arrow.strip.equals(bareStrip));
      for (const kind of ['Crosshair', 'Dot', 'Arrow']) check(`${kind} keeps the price label`, !kindShots[kind].label.equals(bareLabel));
      check('Dot shows a dot pointer', kindShots.Dot.cursor.includes('svg'), kindShots.Dot.cursor);
      check('Arrow keeps the default pointer', kindShots.Arrow.cursor === '', kindShots.Arrow.cursor);
      check('Crosshair keeps the default pointer', kindShots.Crosshair.cursor === '', kindShots.Crosshair.cursor);
      await clickChevron(chevron('Cursor'));
      await page.getByRole('menuitemradio', { name: 'Dot', exact: true }).click();
      check('the cursor kind is saved', (await prefs()).cursorKind === 'dot');
      await page.reload();
      await ctx.waitForChart();
      check('the Dot kind is kept after a reload', (await groupBtn('Dot').getAttribute('data-tip')) === 'Dot' && (await pressedOf('Dot')));
    });

    await ctx.step('the eraser deletes a drawing as one undo step', async () => {
      await clickChevron(chevron('Cursor'));
      await page.getByRole('menuitemradio', { name: 'Crosshair', exact: true }).click();
      await groupBtn('Ray').click(); // the Lines button shows the last tool used
      // level: the anchors snap to bar times, and only a level line still runs through the point between them
      const a = await at(0.35, 0.7);
      const c = await at(0.65, 0.7);
      await page.mouse.move(a.x, a.y);
      await page.mouse.down();
      await page.mouse.move(c.x, c.y, { steps: 15 });
      await page.mouse.up();
      check('one drawing stored', (await stored()).length === 1);
      await page.keyboard.press('Escape');
      await clickChevron(chevron('Cursor'));
      await page.getByRole('menuitemradio', { name: 'Eraser', exact: true }).click();
      check('Eraser pressed', await pressedOf('Eraser'));
      const empty = await at(0.2, 0.2);
      await page.mouse.click(empty.x, empty.y);
      check('a press on empty chart deletes nothing', (await stored()).length === 1);
      const mid = { x: (a.x + c.x) / 2, y: (a.y + c.y) / 2 };
      await page.mouse.move(mid.x, mid.y, { steps: 3 });
      const cursor = await page.locator('.chart-container').evaluate((el) => (el as HTMLElement).style.cursor);
      check('the pointer over the drawing shows it will be erased', cursor.includes('svg') && cursor.includes('ef4444'), cursor);
      await ctx.screenshot('eraser-hover');
      await page.mouse.click(mid.x, mid.y);
      check('the press erased the drawing', (await stored()).length === 0);
      await ctx.screenshot('eraser-erased');
      await page.keyboard.press('Control+z');
      check('one undo brings it back', (await stored()).length === 1);
      await page.keyboard.press('Escape');
      await page.mouse.click(mid.x, mid.y);
      check('after Escape a press on the drawing selects it instead of erasing it', (await stored()).length === 1);
      await clickChevron(chevron('Cursor'));
      check('the cursor mode, not the eraser, is current', (await page.getByRole('menuitemradio', { name: 'Eraser', exact: true }).getAttribute('aria-checked')) === 'false');
      await page.keyboard.press('Escape');
    });

    await ctx.step('the eraser is disabled while drawings are hidden', async () => {
      await clickChevron(rail.getByRole('button', { name: 'Open Hide options', exact: true }));
      await page.getByRole('menuitemcheckbox', { name: 'Hide all drawings', exact: true }).click();
      await clickChevron(chevron('Cursor'));
      const item = page.getByRole('menuitemradio', { name: 'Eraser', exact: true });
      check('Eraser disabled while hidden', await item.isDisabled());
      check('the cursor kinds stay enabled', await page.getByRole('menuitemradio', { name: 'Arrow', exact: true }).isEnabled());
      await page.keyboard.press('Escape');
      await groupBtn('Hide all drawings').click();
    });

    await ctx.step('Light: a double-click keeps that tool, and the tooltip says so', async () => {
      await page.waitForTimeout(700);
      await ctx.settings.put('prefs.v1', { providerId: 'demo', symbol: 'DEMO', timeframe: '1d', mode: 'light' });
      await page.reload();
      await ctx.waitForChart();
      await clearDrawings();
      const tip = page.locator('.rail-tip.shown');
      const hint = page.getByText('Double-click to keep active', { exact: true });
      const away = async () => {
        await page.mouse.move(600, 500);
        await page.waitForTimeout(300);
      };
      const hoverTip = async (name: string, label: string) => {
        await away();
        await groupBtn(name).hover();
        await tip.filter({ has: page.getByText(label, { exact: true }) }).waitFor();
        await page.waitForTimeout(200);
        return (await tip.boundingBox())!;
      };

      const two = await hoverTip('Brush', 'Brush');
      await tip.filter({ has: hint }).waitFor();
      check('the Brush tooltip is 48px tall', Math.abs(two.height - 48) <= 1, `${two.height}`);
      const name = (await tip.getByText('Brush', { exact: true }).boundingBox())!;
      const second = (await tip.locator('.rail-tip-hint').boundingBox())!;
      check('its second line is 16px, under the label and flush with it', second.height === 16 && second.y >= name.y + name.height - 1 && Math.abs(second.x - name.x) < 0.5, JSON.stringify({ name, second }));
      await ctx.screenshot('light-tip-keep');
      for (const [button, label] of [['Measure', 'Measure (Shift+drag on chart)'], ['Crosshair', 'Crosshair']]) {
        const one = await hoverTip(button, label);
        check(`the ${button} tooltip is one 30px line`, Math.round(one.height) === 30 && (await tip.locator('.rail-tip-hint').count()) === 0, `${one.height}`);
      }
      await away();

      /** Draws a rectangle in one of four places, by a drag, and returns how many drawings are stored. */
      const drawRect = async (slot: number) => {
        const x = 0.15 + slot * 0.2;
        await drag(await at(x, 0.6), await at(x + 0.12, 0.75));
        return (await stored()).length;
      };
      const rect = groupBtn('Rectangle');
      await pickRailTool(page, 'Shapes', 'Rectangle');
      await page.keyboard.press('Escape');
      await rect.dblclick();
      check('a double-clicked Rectangle draws', (await drawRect(0)) === 1);
      check('and stays picked', await pressedOf('Rectangle'));
      check('it draws again without a new pick', (await drawRect(1)) === 2);
      check('and is still picked', await pressedOf('Rectangle'));
      check('Stay in drawing mode was not switched on', !(await pressedOf('Stay in drawing mode')));
      await away();
      await ctx.screenshot('light-keep-two-rects');
      await page.keyboard.press('Escape');
      check('Escape returns to the cursor', await pressedOf('Crosshair'));

      const dropsAfterOne = async (label: string, slot: number) => {
        const before = (await stored()).length;
        check(`${label}: it draws`, (await drawRect(slot)) === before + 1);
        check(`${label}: then the cursor is back`, await pressedOf('Crosshair'));
      };
      await clearDrawings();
      await rect.click();
      await dropsAfterOne('a single click', 0);
      await rect.dblclick();
      await page.waitForTimeout(600); // past the double-click time: the next press is a click of its own
      await rect.click();
      await dropsAfterOne('a single click on the kept tool ends the keep', 1);
      await rect.dblclick();
      await page.keyboard.press('Alt+T');
      await page.keyboard.press('Escape');
      await rect.click();
      await dropsAfterOne('another pick ends the keep', 2);
      await rect.dblclick();
      await clickChevron(rail.getByRole('button', { name: 'Open Hide options', exact: true }));
      await page.getByRole('menuitemcheckbox', { name: 'Hide all drawings', exact: true }).click();
      await groupBtn('Hide all drawings').click();
      check('Hide all returns to the cursor', await pressedOf('Crosshair'));
      await rect.click();
      await dropsAfterOne('Hide all ends the keep', 3);
      await clearDrawings();

      const brush = (await groupBtn('Brush').boundingBox())!;
      await page.mouse.move(brush.x + brush.width / 2, brush.y + brush.height / 2);
      await page.mouse.down();
      await page.waitForTimeout(650);
      await page.mouse.up();
      await page.getByRole('menu', { name: 'Brush tools' }).waitFor();
      check('a long press on Brush opens its flyout and picks nothing', !(await pressedOf('Brush')));
      await page.keyboard.press('Escape');

      // a glyph tool's picker covers the rail after the first click, so the second press lands on it
      const glyph = async (x: number) => {
        await page.locator('.glyph-cell').first().click();
        const p = await at(x, 0.3);
        await page.mouse.click(p.x, p.y);
        return (await stored()).length;
      };
      await pickRailTool(page, 'Text', 'Icons');
      await page.keyboard.press('Escape');
      const icons = groupBtn('Icons');
      await icons.dblclick();
      await page.waitForTimeout(300);
      check('a double-click on Icons leaves the picker open', (await page.locator('.glyph-picker').count()) === 1);
      check('the chosen icon is placed', (await glyph(0.3)) === 1);
      check('Icons stays picked', await pressedOf('Icons'));
      await page.keyboard.press('Escape');
      await page.waitForTimeout(600);
      await icons.click();
      check('after a single click the icon is placed', (await glyph(0.6)) === 2);
      check('and the cursor is back', await pressedOf('Crosshair'));
      await clearDrawings();
    });

    await ctx.writeText('checks', checks.join('\n') + '\n');
  },
};
