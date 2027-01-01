import type { Locator, Page } from 'playwright';
import type { ScenarioContext } from './scenario.ts';
import { storedDrawings } from './saved.ts';
import { expectStyle } from './theme-checks.ts';
import { clickChevron } from './rail.ts';

/** One element's rect and the computed values the footer tokens name. */
const read = (el: Locator) =>
  el.evaluate((node) => {
    const r = node.getBoundingClientRect();
    const cs = getComputedStyle(node);
    return {
      x: r.x, y: r.y, w: r.width, h: r.height, right: r.right, bottom: r.bottom,
      pad: cs.padding, gap: cs.columnGap, margin: cs.margin, radius: cs.borderTopLeftRadius,
      font: cs.fontSize, borderTop: cs.borderTopWidth,
    };
  });

const viewportOf = (page: Page) => page.viewportSize()!;

/** The OpenMarket footer against tokens.md "Footer", its order, its place under the dock and each moved control used from it. */
export async function openMarketFooter(ctx: ScenarioContext, notes: string[]): Promise<void> {
  const { page, viewport } = ctx;
  const narrow = viewport === 'narrow';
  const vp = viewportOf(page);
  const near = (label: string, got: number, want: number) => expectStyle(notes, `${label} (${Math.round(got * 10) / 10}px, tokens.md ${want}px)`, Math.abs(got - want) <= 1, true);
  const footer = page.locator('footer.app-footer');
  await footer.waitFor();
  const btn = (name: string) => footer.getByRole('button', { name, exact: true });
  const range = footer.locator('.chart-range-btn');
  const conn = footer.locator('.conn-btn');
  const github = footer.getByRole('link', { name: 'GitHub', exact: true });
  const help = footer.getByRole('link', { name: 'Help', exact: true });

  // Sizes.
  const bar = await read(footer);
  near('footer height', bar.h, narrow ? 50 : 36);
  near('footer width (the viewport)', bar.w, vp.width);
  near('footer bottom (the viewport bottom)', bar.bottom, vp.height);
  expectStyle(notes, 'footer padding (tokens.md 0 12px)', bar.pad, '0px 12px');
  expectStyle(notes, 'footer gap (tokens.md 2px)', bar.gap, '2px');
  expectStyle(notes, 'footer top border (tokens.md 1px)', bar.borderTop, '1px');
  expectStyle(notes, 'left group gap (tokens.md 2px)', (await read(footer.locator('.app-footer-left'))).gap, '2px');
  expectStyle(notes, 'right group gap (tokens.md 6px)', (await read(footer.locator('.app-footer-right'))).gap, '6px');
  const sep = await read(footer.locator('.app-footer-sep'));
  near('separator width', sep.w, 1);
  near('separator height', sep.h, 14);
  expectStyle(notes, 'separator margin (tokens.md 0 6px 0 8px)', sep.margin, '0px 6px 0px 8px');
  for (const [label, el, size] of [['Undo', btn('Undo'), 28], ['Redo', btn('Redo'), 28], ['GitHub', github, 26], ['Help (nearest: community button box)', help, 26]] as const) {
    const b = await read(el);
    near(`${label} width`, b.w, size);
    near(`${label} height`, b.h, size);
    expectStyle(notes, `${label} radius (tokens.md 6px)`, b.radius, '6px');
  }
  for (const [label, el] of [['Range (nearest: connection button box)', range], ['connection button', conn]] as const) {
    const b = await read(el);
    near(`${label} height`, b.h, 26);
    expectStyle(notes, `${label} padding (tokens.md 0 8px)`, b.pad, '0px 8px');
    expectStyle(notes, `${label} radius (tokens.md 6px)`, b.radius, '6px');
    expectStyle(notes, `${label} font (tokens.md 11px)`, b.font, '11px');
  }
  expectStyle(notes, 'GitHub title', (await github.getAttribute('title')) ?? '', 'Star Vost on GitHub');
  expectStyle(notes, 'Undo title', (await btn('Undo').getAttribute('title')) ?? '', 'Undo (Ctrl+Z)');
  expectStyle(notes, 'Redo title', (await btn('Redo').getAttribute('title')) ?? '', 'Redo (Ctrl+Shift+Z)');

  // Gone from the top area, the More menu and the slim bar under the chart.
  const top = page.locator('header.topbar-om');
  for (const name of ['Undo', 'Redo', 'Help']) expectStyle(notes, `no ${name} in the top area`, await top.getByLabel(name, { exact: true }).count(), 0);
  expectStyle(notes, 'no GitHub or connection light in the top area', await top.locator('a[title="Star Vost on GitHub"], .conn-btn').count(), 0);
  expectStyle(notes, 'no Range button under the chart', await page.locator('.chart-range-bar .chart-range-btn').count(), 0);
  expectStyle(notes, 'one Range button on the page', await page.locator('.chart-range-btn').count(), 1);
  const more = page.getByRole('button', { name: 'More', exact: true });
  if (await more.count()) {
    await more.click();
    const pop = page.getByRole('dialog', { name: 'More', exact: true });
    await pop.waitFor();
    const rows = (await pop.locator('.more-row').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim()).join(' | ');
    expectStyle(notes, `More rows hold no Range, Undo, GitHub or Help (${rows})`, /Range|Undo|GitHub|Help/.test(rows), false);
    await page.keyboard.press('Escape');
    await pop.waitFor({ state: 'detached' });
  }

  // Draw one line, so Undo has something to take back.
  const before = (await storedDrawings(ctx)).length;
  const chart = (await page.locator('.chart-container').first().boundingBox())!;
  if (narrow) {
    await page.getByRole('button', { name: 'Drawing tools', exact: true }).click();
    const menu = page.getByRole('group', { name: 'Drawing tools menu' });
    const line = menu.getByRole('button', { name: 'Trend line', exact: true });
    if (!(await line.isVisible())) await menu.getByRole('button', { name: 'Lines', exact: true }).click();
    await line.click();
  } else {
    await clickChevron(page.getByRole('toolbar', { name: 'Drawing tools', exact: true }).getByRole('button', { name: 'Open Lines tools', exact: true }));
    await page.getByRole('menuitemradio', { name: 'Trend line', exact: true }).click();
  }
  const stroke = async (y: number) => {
    await page.mouse.move(chart.x + chart.width * 0.3, chart.y + chart.height * y);
    await page.mouse.down();
    await page.mouse.move(chart.x + chart.width * 0.7, chart.y + chart.height * (y - 0.15), { steps: 10 });
    await page.mouse.up();
  };
  const countIs = async (want: number, label: string) => {
    const until = Date.now() + 5_000;
    let got = (await storedDrawings(ctx)).length;
    while (got !== want && Date.now() < until) {
      await page.waitForTimeout(100);
      got = (await storedDrawings(ctx)).length;
    }
    expectStyle(notes, label, got, want);
  };
  await stroke(0.7);
  await countIs(before + 1, 'drawings saved after drawing a line');
  await page.keyboard.press('Escape');
  await btn('Undo').click();
  await countIs(before, 'footer Undo takes the line away');
  await btn('Redo').click();
  await countIs(before + 1, 'footer Redo brings it back');
  await page.keyboard.press('Control+z');
  await countIs(before, 'Ctrl+Z still undoes');
  await page.keyboard.press('Control+Shift+Z');
  await countIs(before + 1, 'Ctrl+Shift+Z still redoes');
  // A second line, undone, leaves both Undo and Redo enabled for the tab walk.
  if (narrow) {
    await page.getByRole('button', { name: 'Drawing tools', exact: true }).click();
    const menu = page.getByRole('group', { name: 'Drawing tools menu' });
    const line = menu.getByRole('button', { name: 'Trend line', exact: true });
    if (!(await line.isVisible())) await menu.getByRole('button', { name: 'Lines', exact: true }).click();
    await line.click();
  } else {
    await page.getByRole('toolbar', { name: 'Drawing tools', exact: true }).getByRole('button', { name: 'Trend line', exact: true }).click();
  }
  await stroke(0.5);
  await countIs(before + 2, 'drawings saved after a second line');
  await page.keyboard.press('Escape');
  await btn('Undo').click();
  await countIs(before + 1, 'drawings after undoing it');

  // Order: left to right, and the same for Tab; the footer follows the app body in the document.
  const names = ['Undo', 'Redo', 'GitHub', 'Range', 'connection light', 'Help'];
  const els = [btn('Undo'), btn('Redo'), github, range, conn, help];
  const xs: number[] = [];
  for (const el of els) xs.push((await read(el)).x);
  expectStyle(notes, `left to right: ${names.join(', ')}`, xs.every((x, i) => i === 0 || x > xs[i - 1]), true);
  await btn('Undo').focus();
  for (let i = 0; i < els.length; i++) {
    if (i) await page.keyboard.press('Tab');
    expectStyle(notes, `Tab stop ${i + 1} is ${names[i]}`, await els[i].evaluate((n) => n === document.activeElement), true);
  }
  await help.blur();
  expectStyle(notes, 'footer comes after the chart, dock and side panel', await page.evaluate(() => {
    const body = document.querySelector('.app-body')!;
    return body.nextElementSibling === document.querySelector('footer.app-footer');
  }), true);
  expectStyle(notes, 'Help opens /docs', (await help.getAttribute('href')) ?? '', '/docs/');
  expectStyle(notes, 'Help opens in a new tab', (await help.getAttribute('target')) ?? '', '_blank');
  const opened = page.context().waitForEvent('page');
  await page.keyboard.press('F1');
  const manual = await opened;
  await manual.waitForURL(/\/docs\/$/);
  await manual.close();
  notes.push('F1 opens /docs/ in a new tab');

  const noSideScroll = async (label: string) => {
    const s = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
    expectStyle(notes, `${label}: no horizontal scroll (scrollWidth ${s.sw} <= ${s.iw})`, s.sw <= s.iw, true);
  };

  // Under the dock, open and collapsed.
  const underDock = async (label: string) => {
    const dock = await read(page.locator('.dock'));
    const f = await read(footer);
    near(`${label}: footer starts where the dock ends`, f.y, dock.bottom);
    near(`${label}: footer bottom`, f.bottom, vp.height);
    await noSideScroll(label);
  };
  await underDock('dock collapsed');
  await page.mouse.move(vp.width / 2, vp.height / 3);
  await ctx.screenshot('openmarket-footer-collapsed');
  await page.getByRole('tab', { name: /Backtest/ }).click();
  await page.locator('#dock-panel').waitFor();
  const grip = page.getByRole('separator', { name: 'Resize bottom panel' });
  await grip.focus();
  await page.keyboard.press('End');
  const area = await read(page.locator('.chart-area'));
  expectStyle(notes, `dock at its largest: the chart area keeps ${Math.round(area.h)}px (>= 200)`, area.h >= 200, true);
  await underDock('dock at its largest');
  await grip.dblclick();
  await grip.blur();
  await page.waitForTimeout(300);
  await underDock('dock open');
  await ctx.screenshot('openmarket-footer');
  await page.locator('.dock-tabs > button[title="Collapse"]').click();

  // The pop-ups open upward, inside the viewport.
  const above = async (label: string, el: Locator) => {
    const p = await read(el);
    const f = await read(footer);
    notes.push(`${label}: x ${Math.round(p.x)}..${Math.round(p.right)}, y ${Math.round(p.y)}..${Math.round(p.bottom)} (footer top ${Math.round(f.y)}, viewport ${vp.width}x${vp.height})`);
    expectStyle(notes, `${label} is inside the viewport`, p.x >= 0 && p.y >= 0 && p.right <= vp.width && p.bottom <= vp.height, true);
    expectStyle(notes, `${label} is above the footer`, p.bottom <= f.y + 0.5, true);
  };
  await conn.click();
  const connPop = page.getByRole('dialog', { name: 'Connection status' });
  await connPop.waitFor();
  await above('connection pop-up', connPop);
  expectStyle(notes, 'connection pop-up sits above its button', (await read(connPop)).bottom <= (await read(conn)).y, true);
  await ctx.screenshot('openmarket-footer-conn');
  await page.keyboard.press('Escape');
  await connPop.waitFor({ state: 'detached' });

  await range.click();
  const panel = page.getByRole('dialog', { name: 'Chart range' });
  await panel.waitFor();
  await above('Range panel', panel);
  if (!narrow) near('Range panel right edge is the Range control\'s', (await read(panel)).right, (await read(footer.locator('.chart-range'))).right);
  else near('Range panel right edge is 12px in', (await read(panel)).right, vp.width - 12);
  await ctx.screenshot('openmarket-footer-range');
  // An active range adds "Clear range": the right group still fits.
  await page.getByLabel('Chart range From').fill('2022-03-01T00:00');
  await page.getByLabel('Chart range To').fill('2022-09-30T00:00');
  await panel.getByRole('button', { name: 'Apply' }).click();
  await panel.waitFor({ state: 'detached' });
  const clear = footer.getByRole('button', { name: 'Clear range', exact: true });
  await clear.waitFor();
  near('Clear range height', (await read(clear)).h, 26);
  near('Help stays 12px from the right edge with a range on', vp.width - (await read(help)).right, 12);
  await noSideScroll('range on');
  await clear.click();
  await clear.waitFor({ state: 'detached' });
}
