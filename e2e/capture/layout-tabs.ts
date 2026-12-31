import type { ScenarioContext } from './scenario.ts';
import { barTimeAt } from './scenarios/chart-history.ts';
import { pickTimeframe } from './topbar.ts';

/** The desktop part of the `layouts` scenario for the tab strip: every rule is checked, then captured. */
export async function layoutTabs(ctx: ScenarioContext, log: string[]): Promise<void> {
  const { page } = ctx;
  const strip = page.getByRole('tablist', { name: 'Open layouts' });
  const tabs = strip.getByRole('tab');
  const selected = strip.locator('[role="tab"][aria-selected="true"]');
  const nth = (i: number) => strip.locator('.layout-tab').nth(i);
  const menuButton = page.getByRole('button', { name: 'Layouts', exact: true });
  const menu = page.getByRole('menu', { name: 'Layout' });
  const newTab = page.getByRole('button', { name: 'New tab' });
  const names = async () => (await strip.locator('.layout-tab').evaluateAll((els) => els.map((e) => `${e.querySelector('.layout-name')!.textContent}${e.classList.contains('selected') ? '*' : ''}`))).join(' ');
  const expectNames = async (label: string, want: string) => {
    const got = await names();
    log.push(`tabs ${label}: ${got}`);
    if (got !== want) throw new Error(`${label}: tabs are "${got}", want "${want}"`);
  };
  const interval = () => page.locator('.chart-cell .legend-title').first().innerText().then((t) => t.split(' · ').pop()!.trim());
  const layoutNames = () =>
    ctx.settings.get('savedLayouts.v1').then((v) => (v as { layouts: Array<{ name: string }> }).layouts.map((l) => l.name));
  /** Lets the debounced writes land, so that nothing is lost by a reload. */
  const settle = () => page.waitForTimeout(900);
  const rename = async (i: number, name: string) => {
    await tabs.nth(i).dblclick();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Layout name').fill(name);
    await dialog.getByRole('button', { name: 'OK' }).click();
    await dialog.waitFor({ state: 'detached' });
  };
  /** The selected tab lies wholly inside the strip, the row keeps its height and the page does not scroll sideways. */
  const geometry = () =>
    page.evaluate(() => {
      const box = (s: string) => document.querySelector(s)!.getBoundingClientRect();
      const s = document.querySelector('.layout-tabs-strip')!;
      const view = s.getBoundingClientRect();
      const tab = box('.layout-tab.selected');
      return {
        order: [box('.topbar-nav .brand'), box('.layout-name-btn'), view, box('.layout-tab-new'), box('.topbar-nav-right')].every((r, i, all) => i === 0 || r.left >= all[i - 1].right - 10),
        selectedShown: tab.left >= view.left - 0.5 && tab.right <= view.right + 0.5,
        overflows: s.scrollWidth > s.clientWidth,
        scrollLeft: Math.round(s.scrollLeft),
        scrollbar: (s as HTMLElement).offsetHeight - s.clientHeight,
        navHeight: box('.topbar-nav').height,
        newShown: box('.layout-tab-new').right <= box('.topbar-nav-right').left,
        pageOverflows: document.documentElement.scrollWidth > innerWidth,
      };
    });
  const expectGeometry = async (label: string, overflows: boolean) => {
    const g = await geometry();
    log.push(`tabs ${label}: ${JSON.stringify(g)}`);
    if (!g.order || !g.selectedShown || g.overflows !== overflows || g.scrollbar !== 0 || g.navHeight !== 40 || !g.newShown || g.pageOverflows)
      throw new Error(`${label}: ${JSON.stringify(g)}`);
  };

  await ctx.step('a fresh start has one tab, with no close button, and "+" beside it', async () => {
    await settle();
    await page.goto('about:blank');
    await ctx.settings.put('layout.v1', null);
    await ctx.settings.put('savedLayouts.v1', null);
    await ctx.settings.put('prefs.v1', { providerId: 'demo', symbol: 'DEMO', timeframe: '1d' });
    await page.goto('/');
    await ctx.waitForChart();
    await expectNames('fresh', 'Unnamed*');
    if (await strip.getByRole('button', { name: /^Close / }).count()) throw new Error('the only tab can be closed');
    await tabs.first().focus();
    await page.keyboard.press('Delete');
    await expectNames('Delete on the only tab', 'Unnamed*');
    await expectGeometry('one tab', false);
  });
  await ctx.step('"+" adds a tab after the current one; a double click renames a tab', async () => {
    await newTab.click();
    await expectNames('after +', 'Unnamed Unnamed*');
    await pickTimeframe(page, '1h');
    await rename(1, 'Swing');
    await tabs.nth(0).click();
    await newTab.click();
    await expectNames('+ from the first tab', 'Unnamed Unnamed* Swing');
    await pickTimeframe(page, '4h');
    await rename(1, 'Scalp');
    await expectNames('renamed', 'Unnamed Scalp* Swing');
    await settle();
  });
  await ctx.step('with autosave off a change marks the selected tab, and switching or "+" asks first', async () => {
    await menuButton.click();
    await menu.getByRole('switch', { name: 'Autosave' }).click();
    await page.keyboard.press('Escape');
    await pickTimeframe(page, '1w');
    await strip.locator('.layout-tab.selected .layout-unsaved').waitFor();
    if ((await page.locator('.layout-unsaved').count()) !== 1) throw new Error('the dot is not on the selected tab only');
    for (const leave of [() => tabs.nth(2).click(), () => newTab.click(), () => strip.getByRole('button', { name: 'Close Scalp' }).click()]) {
      await leave();
      await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
      await expectNames('Cancel', 'Unnamed Scalp* Swing');
    }
    await tabs.nth(0).hover();
    const shown = await strip.locator('.layout-tab-close').evaluateAll((els) => els.map((e) => getComputedStyle(e).opacity).join(''));
    log.push(`tabs close buttons with the pointer on the first tab: ${shown}`);
    if (shown !== '110') throw new Error(`close buttons shown ${shown}`);
    const inner = await tabs.nth(0).evaluate((e) => getComputedStyle(e).backgroundColor);
    log.push(`tabs hovered tab's button background: ${inner}`);
    if (inner !== 'rgba(0, 0, 0, 0)') throw new Error(`the button inside a hovered tab is painted ${inner}`);
    await page.mouse.move(2, 2);
    await page.waitForTimeout(200);
  });
  await ctx.screenshot('tabs');
  await ctx.step('the menu lists the open tabs in strip order with the current one marked', async () => {
    await menuButton.click();
    await menu.waitFor();
    const heading = await menu.locator('.lm-heading').first().innerText();
    const rows = (await menu.locator('.lm-tab').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim());
    const current = await menu.locator('.lm-tab[aria-current="true"] .lm-recent-name').allInnerTexts();
    log.push(`tabs menu: ${heading} | ${rows.join(' | ')} | current=${current.join()}`);
    if (heading !== 'OPEN TABS' || rows.map((r) => r.split(' ')[0]).join() !== 'Unnamed,Scalp,Swing' || current.join() !== 'Scalp') throw new Error(`menu ${heading} ${rows.join('|')}`);
    if (!rows[1].endsWith('1w')) throw new Error(`the current row is not what is on screen: ${rows[1]}`);
  });
  await ctx.screenshot('tabs-menu');
  await ctx.step('a row of the menu switches to its tab', async () => {
    await menu.locator('.lm-tab', { hasText: 'Swing' }).click();
    await page.getByRole('dialog').getByRole('button', { name: "Don't save" }).click();
    await expectNames('from the menu', 'Unnamed Scalp Swing*');
    if ((await interval()) !== '1h') throw new Error(`Swing is on ${await interval()}`);
    await menuButton.click();
    await menu.getByRole('switch', { name: 'Autosave' }).click();
    await page.keyboard.press('Escape');
  });
  await ctx.step('arrows move between tabs, Enter and Space select, Delete closes', async () => {
    await selected.focus();
    await page.keyboard.press('ArrowRight');
    const focused = () => page.evaluate(() => document.activeElement?.textContent ?? '');
    if ((await focused()) !== 'Unnamed') throw new Error(`ArrowRight from the last tab focused ${await focused()}`);
    await expectNames('arrows only move the focus', 'Unnamed Scalp Swing*');
    await page.keyboard.press('Enter');
    await expectNames('Enter', 'Unnamed* Scalp Swing');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('Space');
    await expectNames('Space', 'Unnamed Scalp Swing*');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('Delete');
    await expectNames('Delete', 'Unnamed Swing*');
    if ((await focused()) !== 'Swing') throw new Error(`the focus went to "${await focused()}" after Delete`);
  });
  await ctx.step('the x on the current tab shows its neighbour and keeps the layout saved', async () => {
    await tabs.nth(0).click();
    await strip.getByRole('button', { name: 'Close Unnamed' }).click();
    await expectNames('closed the current tab', 'Swing*');
    if ((await interval()) !== '1h') throw new Error(`Swing is on ${await interval()}`);
    const kept = await layoutNames();
    log.push(`tabs layouts still saved: ${kept.join(' ')}`);
    if (kept.length !== 3) throw new Error(`layouts ${kept.join()}`);
    // opened again from Recently used, it comes back as a tab after the current one
    await menuButton.click();
    await menu.locator('.lm-recent', { hasText: 'Scalp' }).click();
    await expectNames('reopened', 'Swing Scalp*');
    await newTab.click();
    await strip.getByRole('button', { name: 'Close Unnamed' }).click();
    await expectNames('the last tab picks its left neighbour', 'Swing Scalp*');
    await page.mouse.move(2, 2);
    await page.waitForTimeout(300);
  });
  await ctx.screenshot('tabs-closed');
  await ctx.step('a middle click closes a tab without switching', async () => {
    await tabs.nth(0).click({ button: 'middle' });
    await expectNames('middle click', 'Scalp*');
  });
  await ctx.step('many tabs scroll sideways under no scrollbar, the selected one in view', async () => {
    for (let i = 0; i < 12; i++) await newTab.click();
    await page.mouse.move(2, 2);
    await page.waitForTimeout(400);
    await expectGeometry('many tabs, the last selected', true);
    const end = (await geometry()).scrollLeft;
    await menuButton.click();
    await menu.locator('.lm-tab').first().click();
    await expectGeometry('first tab selected from the menu', true);
    if ((await geometry()).scrollLeft !== 0) throw new Error('the strip did not scroll back to the first tab');
    await strip.hover();
    await page.mouse.wheel(0, 300);
    await page.waitForTimeout(200);
    const wheeled = (await geometry()).scrollLeft;
    log.push(`tabs scroll: end=${end} wheel=${wheeled}`);
    if (wheeled <= 0) throw new Error('the wheel does not scroll the strip');
    await menuButton.click();
    await menu.locator('.lm-tab').nth(9).click();
    await expectGeometry('tenth tab selected', true);
    await page.mouse.move(2, 2);
    await page.waitForTimeout(300);
  });
  await ctx.screenshot('tabs-overflow');
  await ctx.step('the tabs, their order and the selected one come back after a reload', async () => {
    const before = await names();
    await settle();
    await page.reload();
    await ctx.waitForChart();
    await expectNames('reloaded', before);
    await expectGeometry('reloaded', true);
  });
  await ctx.screenshot('tabs-reloaded');
  await keptAcrossTabs(ctx, log);
}

/** Switching to another tab and back: the same bars, zoom and price scale, and no history fetched again. */
async function keptAcrossTabs(ctx: ScenarioContext, log: string[]): Promise<void> {
  const { page } = ctx;
  const tabs = page.getByRole('tablist', { name: 'Open layouts' }).getByRole('tab');
  const legend = page.locator('.chart-legend .legend-title').first();
  const axis = page.locator('.chart-cell table tr:first-child td:last-child').first();
  // the rows are the panes, a separator between them, then the time axis
  const subAxis = page.locator('.chart-cell table tr:nth-child(3) td:last-child').first();
  const history = () => ctx.requests.filter((u) => u.includes('/api/history?')).map((u) => new URL(u).searchParams);
  const shows = async (interval: string) => {
    await legend.filter({ hasText: `· ${interval}` }).waitFor();
    await page.locator('.chart-container[data-switching]').waitFor({ state: 'detached' });
    await page.waitForTimeout(800);
  };
  /** What the chart shows: the bar times across the plot, and the pixels of the price axis. */
  const view = async () => {
    const times: number[] = [];
    for (const x of [0.1, 0.5, 0.8]) times.push(await barTimeAt(page, x));
    await page.mouse.move(2, 2);
    await page.waitForTimeout(300);
    // Both panes' axes, from below the chart's floating buttons, which lie over the top of the first.
    const box = (await axis.boundingBox())!;
    const low = (await subAxis.boundingBox())!;
    const shot = await page.screenshot({ clip: { x: box.x, y: box.y + 60, width: box.width, height: low.y + low.height - box.y - 60 } });
    return { times, axis: shot.toString('base64') };
  };

  await ctx.step('a tab on Binance 1h, live off, panned back, zoomed, its price scale held by hand', async () => {
    await page.goto('about:blank');
    await ctx.settings.put('layout.v1', null);
    await ctx.settings.put('savedLayouts.v1', null);
    const indicators = [{ id: 'kept-rsi', kind: 'rsi', params: { length: 14 }, color: '#a855f7', visible: true }];
    await ctx.settings.put('prefs.v1', { providerId: 'binance', symbol: 'BTCUSDT', timeframe: '1h', barCountdown: false, priceScaleMode: 'log', indicators });
    await page.goto('/');
    await shows('1h');
    await page.locator('.live-btn').first().click();
    await page.waitForTimeout(500);
    const box = (await page.locator('.chart-container canvas').first().boundingBox())!;
    const y = box.y + box.height / 2;
    await page.mouse.move(box.x + box.width * 0.3, y);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.8, y, { steps: 20 });
    await page.mouse.up();
    await page.mouse.wheel(0, 240);
    await page.waitForTimeout(300);
    const drag = async (x: number, from: number, to: number) => {
      await page.mouse.move(x, from);
      await page.mouse.down();
      await page.mouse.move(x, to, { steps: 10 });
      await page.mouse.up();
    };
    // the divider over the RSI pane, then each pane's price scale
    const sub = (await subAxis.boundingBox())!;
    await drag(box.x + box.width / 2, sub.y - 1, sub.y - 70);
    await page.waitForTimeout(300);
    for (const pane of [axis, subAxis]) {
      const scale = (await pane.boundingBox())!;
      await drag(scale.x + scale.width / 2, scale.y + scale.height * 0.3, scale.y + scale.height * 0.55);
    }
    await page.waitForTimeout(1200);
  });
  const before = await view();
  await ctx.screenshot('tabs-kept-before');
  await ctx.step('another tab, on 4h', async () => {
    await page.getByRole('button', { name: 'New tab' }).click();
    await pickTimeframe(page, '4h');
    await shows('4h');
  });
  const asked = history().length;
  await ctx.step('back on the first tab: the same bars and price scale, and no history asked for', async () => {
    await tabs.nth(0).click();
    await shows('1h');
    const after = await view();
    const again = history().slice(asked);
    log.push(`tabs kept: bar times ${before.times.join()} -> ${after.times.join()}; price axis ${after.axis === before.axis ? 'unchanged' : 'changed'}; history requests on return: ${again.length}`);
    await ctx.screenshot('tabs-kept-after');
    if (after.times.some((t, i) => Math.abs(t - before.times[i]) > 3600)) throw new Error(`the bars moved: ${before.times.join()} -> ${after.times.join()}`);
    if (after.axis !== before.axis) throw new Error('the price axis changed');
    if (again.length) throw new Error(`history was asked for again: ${again.join(' ')}`);
  });
  await ctx.step('with live on, a return asks only for the missed bars', async () => {
    await page.locator('.live-btn').first().click();
    await page.waitForTimeout(1500);
    await tabs.nth(1).click();
    await shows('4h');
    const from = history().length;
    await tabs.nth(0).click();
    await shows('1h');
    await page.waitForTimeout(1500);
    const again = history().slice(from).filter((q) => q.get('timeframe') === '1h');
    log.push(`tabs kept, live: history requests on return: ${again.map((q) => `bars=${q.get('bars')}`).join(' ') || 'none'}`);
    if (!again.length || again.some((q) => Number(q.get('bars')) >= 1000)) throw new Error(`live return asked for ${again.map(String).join(' ') || 'nothing'}`);
  });
}
