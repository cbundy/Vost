import type { Scenario } from '../scenario.ts';
import { storedDrawings } from '../saved.ts';
import { pickTimeframe } from '../topbar.ts';
import { openFamily, pickRailTool, tapOutside } from '../rail.ts';

type Stored = { id: string; tool: string; anchors: { time: number; price: number }[]; glyph?: string; style?: Record<string, unknown> };

const GROUP = 'Text';

export const drawingIcons: Scenario = {
  name: 'drawing-icons',
  touch: ['narrow'],
  keepPrefs: true,
  description:
    'The Arrows list\'s Stylized tiles: the grid measured against the reference in both looks, each of the ten placed, one resized, turned and recoloured, a favourite with F, the tool search, a reload and a timeframe change; at 390 px a tap places one. Then Icons, Emoji and Stickers: open the Icons picker, search "arrow", pick one and see it follow the pointer, place it; pick an emoji from a category tab; pick a sticker, then another from the Recent row; drag a corner to resize and the rotation handle with Shift to rotate (snapped to 15 degrees); restyle opacity and colour in the settings, undo and redo; reload and change the timeframe; at 390 px the picker fits the screen and a tap places an item',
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
    const of = async (tool: string) => (await stored()).find((d) => d.tool === tool);
    const box = async () => {
      const b = await page.locator('.chart-container').boundingBox();
      if (!b) throw new Error('chart container has no box');
      return b;
    };
    const at = async (f: { x: number; y: number }) => {
      const b = await box();
      return { x: b.x + b.width * f.x, y: b.y + b.height * f.y };
    };
    const dialog = page.getByRole('dialog');
    const search = page.getByRole('textbox', { name: /^Search / });

    const pickTool = (label: string) => pickRailTool(page, GROUP, label, { touch: narrow });
    const choose = async (name: string) => {
      const cell = dialog.getByRole('button', { name, exact: true }).first();
      if (narrow) await cell.tap();
      else await cell.click();
      await dialog.waitFor({ state: 'hidden' });
    };
    const place = async (p: { x: number; y: number }) => {
      if (narrow) await page.touchscreen.tap(p.x, p.y);
      else {
        await page.mouse.move(p.x - 15, p.y - 15);
        await page.mouse.move(p.x, p.y, { steps: 3 });
        await page.mouse.click(p.x, p.y);
      }
    };
    const A = { x: 0.2, y: 0.3 };
    const B = { x: 0.45, y: 0.3 };
    const C = { x: 0.7, y: 0.4 };

    await ctx.step('open app', () => page.goto('/'));
    await ctx.waitForChart();
    const startPrefs = (await ctx.settings.get('prefs.v1')) ?? {};

    /*
     * Where a placed mark's centre really is. Its time snaps to a whole bar, so it lies up to half a bar beside the
     * click, and the price scale may have refitted since, moving it up or down (both depend on the day). The chart
     * shows the pointer cursor over a drawing, so the middle of that run, along the row and then the column, is the centre.
     */
    const centreOf = async (p: { x: number; y: number }) => {
      const middle = async (axis: 'x' | 'y', from: { x: number; y: number }) => {
        const over: number[] = [];
        for (let d = -80; d <= 80; d += 1) {
          await page.mouse.move(from.x + (axis === 'x' ? d : 0), from.y + (axis === 'y' ? d : 0));
          if (await page.locator('.chart-container').evaluate((el) => [el, ...el.querySelectorAll<HTMLElement>('*')].some((e) => (e as HTMLElement).style.cursor === 'pointer'))) over.push(d);
        }
        check(`the mark is under the pointer where it was clicked (${axis})`, over.includes(0), `${over[0]}..${over.at(-1)}`);
        return { ...from, [axis]: from[axis] + (over[0] + over[over.length - 1]) / 2 };
      };
      return middle('y', await middle('x', p));
    };
    const STYLIZED = ['Pulse', 'Wind', 'Flame', 'Feather', 'Waves', 'Fork', 'Route', 'Branch', 'Merge', 'Triangle'];
    const arrows = () => page.getByRole('menu', { name: 'Arrows tools', exact: true });
    const tile = (name: string) => arrows().getByRole('menuitemradio', { name, exact: true });
    const openArrows = async () => {
      await openFamily(page, 'Arrows', { touch: narrow });
      await page.waitForTimeout(400);
    };
    const closeArrows = async () => {
      if (narrow) await tapOutside(page);
      else {
        await page.keyboard.press('Escape');
        await page.locator('.drawing-flyout').waitFor({ state: 'detached' });
      }
    };
    /* The reference (still 0058-05): five columns at a 44px pitch both ways, the first centre 29px inside the box, icons about 20px. */
    const measureGrid = async (look: string) => {
      const m = (await arrows().boundingBox())!;
      const boxes = await Promise.all(STYLIZED.map(async (n) => (await tile(n).boundingBox())!));
      const centres = boxes.map((b) => ({ x: b.x + b.width / 2 - m.x, y: b.y + b.height / 2 - boxes[0].y - boxes[0].height / 2 }));
      const off = centres.filter((p, i) => Math.abs(p.x - (29 + 44 * (i % 5))) > 1 || Math.abs(p.y - 44 * Math.floor(i / 5)) > 1);
      check(`${look}: ten tiles in two rows of five, 44px apart, the first 29px inside the box`, off.length === 0, JSON.stringify(centres));
      const icon = (await tile('Pulse').locator('svg').boundingBox())!;
      check(`${look}: the tile icons are 20px`, icon.width === 20 && icon.height === 20, JSON.stringify(icon));
      const heading = (await arrows().locator('.fly-heading').last().boundingBox())!;
      check(`${look}: the Stylized heading is above the grid`, heading.y + heading.height <= boxes[0].y + 0.5, `${heading.y + heading.height} / ${boxes[0].y}`);
    };
    const setLook = async (look: 'openmarket' | 'flat') => {
      const prefs = ((await ctx.settings.get('prefs.v1')) ?? {}) as object;
      await ctx.settings.put('prefs.v1', { ...prefs, mode: 'light', look });
      await page.reload();
      await ctx.waitForChart();
      check(`the ${look} look is on`, (await page.locator('html').getAttribute('data-look')) === look);
    };
    const stylizedId = (name: string) => `stylized${name}`;
    const spot = (i: number) => (narrow ? { x: 0.4, y: 0.65 } : { x: 0.14 + 0.13 * (i % 5), y: 0.58 + 0.16 * Math.floor(i / 5) });

    for (const look of ['flat', 'openmarket'] as const) {
      await ctx.step(`Stylized, ${look} look: the Arrows list ends with the grid`, async () => {
        await setLook(look);
        await openArrows();
        await measureGrid(look);
        if (!narrow) await tile('Flame').hover();
        await page.waitForTimeout(200);
        await ctx.screenshot(`stylized-flyout-${look}`);
        await closeArrows();
      });
    }

    await ctx.step('Stylized: a tile places its mark; the picked tile shows as selected', async () => {
      for (const [i, name] of (narrow ? ['Pulse'] : STYLIZED).entries()) {
        await pickRailTool(page, 'Arrows', name, { touch: narrow });
        if (i === 0) {
          await openArrows();
          check('the picked tile is checked', (await tile(name).getAttribute('aria-checked')) === 'true');
          await ctx.screenshot('stylized-selected-tile');
          await closeArrows();
        }
        await place(await at(spot(i)));
        const d = await of(stylizedId(name));
        check(`${name} is stored with one anchor and no glyph`, !!d && d.anchors.length === 1 && d.glyph === undefined, JSON.stringify(d));
      }
      if (!narrow) {
        const empty = await at({ x: 0.85, y: 0.45 });
        await page.mouse.click(empty.x, empty.y);
        await page.mouse.move(empty.x, empty.y);
      }
      await ctx.screenshot('stylized-placed');
    });

    if (!narrow) {
      await ctx.step('Stylized: resize a mark by a corner, turn it with Shift, recolour it', async () => {
        const flame = async () => (await of('stylizedFlame'))!.style;
        const measure = async () => {
          const empty = await at({ x: 0.85, y: 0.45 });
          await page.mouse.click(empty.x, empty.y);
          return centreOf(await at(spot(STYLIZED.indexOf('Flame'))));
        };
        let p = await measure();
        await page.mouse.click(p.x, p.y);
        await page.mouse.move(p.x + 20, p.y + 20);
        await page.mouse.down();
        await page.mouse.move(p.x + 40, p.y + 40, { steps: 6 });
        await page.mouse.up();
        const size = (await flame())?.size as number;
        check('the size follows the corner (about 80)', Math.abs(size - 80) < 10, String(size));
        p = await measure();
        await page.mouse.click(p.x, p.y);
        await page.mouse.move(p.x, p.y - size / 2 - 24);
        await page.mouse.down();
        await page.keyboard.down('Shift');
        await page.mouse.move(p.x + 80 * Math.sin((38 * Math.PI) / 180), p.y - 80 * Math.cos((38 * Math.PI) / 180), { steps: 6 });
        await page.mouse.up();
        await page.keyboard.up('Shift');
        check('the angle is 45 (38 snapped)', (await flame())?.angle === 45, JSON.stringify(await flame()));
        await page.mouse.dblclick(p.x, p.y);
        await dialog.waitFor();
        check('titled for the tool', (await dialog.getByRole('heading').textContent()) === 'Flame settings');
        await dialog.getByLabel('Colour', { exact: true }).fill('#f59e0b');
        await dialog.getByRole('button', { name: 'OK' }).click();
        await dialog.waitFor({ state: 'hidden' });
        check('colour stored', (await flame())?.color === '#f59e0b');
        await ctx.screenshot('stylized-edited');
      });

      await ctx.step('Stylized: arrows move through the tiles, F favourites one, the tool search lists them', async () => {
        await openArrows();
        await arrows().getByRole('menuitemradio', { name: 'Flag Mark', exact: true }).focus();
        const focused = () => page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.entry);
        await page.keyboard.press('ArrowDown');
        check('Down from Flag Mark reaches Pulse', (await focused()) === 'stylizedPulse');
        await page.keyboard.press('ArrowDown');
        check('Down moves to the next tile', (await focused()) === 'stylizedWind');
        await page.keyboard.press('f');
        const favourite = page.getByRole('toolbar', { name: 'Favorite drawing tools' }).getByRole('button', { name: 'Wind', exact: true });
        await favourite.waitFor();
        await closeArrows();
        await ctx.screenshot('stylized-favorite');
        await openArrows();
        await tile('Wind').focus();
        await page.keyboard.press('f');
        await favourite.waitFor({ state: 'detached' });
        check('F again removes the favourite', true);
        await closeArrows();
        await page.getByRole('button', { name: 'Search tools', exact: true }).click();
        await page.getByRole('combobox', { name: 'Search tools' }).fill('Feather');
        await page.waitForTimeout(400);
        const row = page.getByRole('option', { name: /^Feather/ }).first();
        check('the search lists Feather with its icon and label', (await row.locator('svg').count()) === 1);
        await ctx.screenshot('stylized-search');
        await page.keyboard.press('Escape');
        await page.locator('.drawing-flyout').waitFor({ state: 'detached' });
      });
    }

    await ctx.step('Stylized: a reload and a timeframe change keep the marks', async () => {
      const before = JSON.stringify(await stored());
      await page.reload();
      await ctx.waitForChart();
      await page.waitForTimeout(800);
      check('storage is unchanged', JSON.stringify(await stored()) === before);
      await ctx.screenshot('stylized-reloaded');
      if (!narrow) {
        await pickTimeframe(page, '1d');
        await page.waitForTimeout(1500);
        check('the marks are still stored after a timeframe change', JSON.stringify(await stored()) === before);
      }
    });

    // The picker tools below start from an empty chart with the prefs the run began with.
    await ctx.step('Stylized: clear the chart and restore the prefs', async () => {
      await page.waitForTimeout(700);
      await ctx.settings.put('drawings.v2', { version: 2, sources: {} });
      await ctx.settings.put('prefs.v1', startPrefs);
      await page.reload();
      await ctx.waitForChart();
    });

    await ctx.step('Icons: the picker opens focused, search "arrow", pick one, it follows the pointer, a click places it', async () => {
      await pickTool('Icons');
      await dialog.waitFor();
      check('the search box has focus', await search.evaluate((el) => el === document.activeElement));
      await ctx.screenshot('picker');
      await search.fill('arrow');
      await dialog.getByRole('button', { name: 'arrow up', exact: true }).first().waitFor();
      const count = await dialog.locator('button[data-glyph]').count();
      check('the search narrows the grid to arrow icons', count > 3 && count < 80, String(count));
      await ctx.screenshot('search');
      await choose('arrow up');
      const p = await at(A);
      if (!narrow) {
        await page.mouse.move(p.x - 30, p.y - 30);
        await page.mouse.move(p.x, p.y, { steps: 4 });
        await ctx.screenshot('preview');
      }
      await place(p);
      const d = await of('icon');
      check('an icon is stored with its glyph id', d?.glyph === 'arrow-up' && (await stored()).length === 1, JSON.stringify(d));
    });

    await ctx.step('Emoji: a category tab, pick, place', async () => {
      await pickTool('Emoji');
      await dialog.waitFor();
      await dialog.getByRole('tab', { name: 'Animals and nature' }).click();
      await ctx.screenshot('emoji-category');
      const first = dialog.locator('.glyph-grid:not(.glyph-recent) button[data-glyph]').first();
      const name = (await first.getAttribute('aria-label')) ?? '';
      await choose(name);
      await place(await at(B));
      const d = await of('emoji');
      check('an emoji is stored', !!d?.glyph && (await stored()).length === 2, JSON.stringify(d));
    });

    await ctx.step('Stickers: pick, place, then pick another from the Recent row', async () => {
      await pickTool('Stickers');
      await dialog.waitFor();
      await search.fill('rocket');
      await choose('rocket');
      await place(await at(C));
      check('a sticker is stored', (await of('sticker'))?.glyph !== undefined, JSON.stringify(await of('sticker')));
      await pickTool('Stickers');
      await dialog.waitFor();
      const recent = dialog.locator('.glyph-recent button[data-glyph]');
      check('the Recent row holds the rocket', (await recent.count()) === 1 && (await recent.first().getAttribute('aria-label')) === 'rocket');
      await ctx.screenshot('recent');
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'hidden' });
      check('Escape closes the picker and places nothing', (await stored()).length === 3);
    });

    if (!narrow) {
      await ctx.step('keyboard: arrows move through the grid, Enter picks', async () => {
        await pickTool('Emoji');
        await dialog.waitFor();
        await search.fill('heart');
        await page.keyboard.press('ArrowDown');
        const firstFocused = await page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.glyph ?? '');
        await page.keyboard.press('ArrowRight');
        const secondFocused = await page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.glyph ?? '');
        check('Down enters the grid and Right moves on', !!firstFocused && !!secondFocused && firstFocused !== secondFocused, `${firstFocused} -> ${secondFocused}`);
        await page.keyboard.press('Enter');
        await dialog.waitFor({ state: 'hidden' });
        await page.keyboard.press('Escape'); // leaves the armed emoji unplaced
      });

      let c = await at(C);
      await ctx.step('select the sticker and drag a corner: it grows about its centre; one undo step', async () => {
        c = await centreOf(c);
        await page.mouse.click(c.x, c.y);
        const before = (await of('sticker'))!.style?.size;
        check('a default sticker has no size of its own yet', before === undefined, String(before));
        await page.mouse.move(c.x + 40, c.y + 40);
        await page.mouse.down();
        await page.mouse.move(c.x + 60, c.y + 60, { steps: 4 });
        await page.mouse.move(c.x + 80, c.y + 80, { steps: 4 });
        await page.mouse.up();
        const size = (await of('sticker'))!.style?.size as number;
        check('the size follows the corner (about 160)', Math.abs(size - 160) < 12, String(size));
        await ctx.screenshot('resized');
        await page.keyboard.press('Control+z');
        check('one undo restores the size', (await of('sticker'))!.style?.size === undefined);
        await page.keyboard.press('Control+Shift+z');
        check('redo applies it again', Math.abs(((await of('sticker'))!.style?.size as number) - 160) < 12);
      });

      await ctx.step('drag the rotation handle with Shift: the angle snaps to 15 degrees', async () => {
        const size = (await of('sticker'))!.style!.size as number;
        const handle = { x: c.x, y: c.y - size / 2 - 24 };
        await page.mouse.move(handle.x, handle.y);
        await page.mouse.down();
        const to = { x: c.x + 120 * Math.sin((38 * Math.PI) / 180), y: c.y - 120 * Math.cos((38 * Math.PI) / 180) };
        await page.keyboard.down('Shift');
        await page.mouse.move(to.x, to.y, { steps: 6 });
        await page.mouse.up();
        await page.keyboard.up('Shift');
        const angle = (await of('sticker'))!.style?.angle;
        check('the angle is 45 (38 snapped)', angle === 45, String(angle));
        await ctx.screenshot('rotated');
      });

      await ctx.step('settings: Size, Angle, Opacity; undo and redo as one step', async () => {
        await page.mouse.dblclick(c.x, c.y);
        await dialog.waitFor();
        check('titled for the tool', (await dialog.getByRole('heading').textContent()) === 'Stickers settings');
        check('Angle shows 45', (await dialog.getByLabel('Angle', { exact: true }).inputValue()) === '45');
        check('a sticker has no Colour', (await dialog.getByLabel('Colour', { exact: true }).count()) === 0);
        await dialog.getByLabel('Opacity', { exact: true }).fill('0.5');
        await ctx.screenshot('dialog');
        await dialog.getByRole('button', { name: 'OK' }).click();
        await dialog.waitFor({ state: 'hidden' });
        check('opacity stored', (await of('sticker'))!.style?.opacity === 0.5);
        await page.keyboard.press('Control+z');
        check('undo reverts the opacity alone', (await of('sticker'))!.style?.opacity === undefined && (await of('sticker'))!.style?.angle === 45);
        await page.keyboard.press('Control+Shift+z');
      });

      await ctx.step('the icon has a Colour', async () => {
        const a = await centreOf(await at(A));
        await page.mouse.dblclick(a.x, a.y);
        await dialog.waitFor();
        await dialog.getByLabel('Colour', { exact: true }).fill('#f59e0b');
        await dialog.getByRole('button', { name: 'OK' }).click();
        await dialog.waitFor({ state: 'hidden' });
        check('colour stored', (await of('icon'))!.style?.color === '#f59e0b');
        await page.mouse.click(a.x + 120, a.y + 160);
        await ctx.screenshot('placed');
      });
    }

    await ctx.step('reload keeps all three, then a timeframe change', async () => {
      const before = JSON.stringify(await stored());
      await page.reload();
      await ctx.waitForChart();
      await page.waitForTimeout(800);
      check('storage is unchanged', JSON.stringify(await stored()) === before);
      await ctx.screenshot('reloaded');
      if (!narrow) {
        await pickTimeframe(page, '1h');
        await page.waitForTimeout(1500);
        check('the drawings are still stored after a timeframe change', JSON.stringify(await stored()) === before);
        await ctx.screenshot('timeframe');
      }
    });

    await ctx.writeText('checks', checks.join('\n') + '\n');
  },
};
