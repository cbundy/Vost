import type { Locator, Page } from 'playwright';
import type { Scenario, ScenarioContext } from '../scenario.ts';
import { showSideSection } from '../side-panel.ts';
import { indicatorBrowser } from '../indicator-browser.ts';
import { clickChevron } from '../rail.ts';

interface Layout {
  scrollWidth: number;
  innerWidth: number;
  topbarHeight: number;
  clipped: string[];
  chartHeight: number;
  clockInside: boolean;
  collapseInside: boolean;
  dock: { height: number; bottom: number };
  innerHeight: number;
  scrollHeight: number;
  clientHeight: number;
  hasMore: boolean;
  hasSidebarSplitter: boolean;
  sidebarVisible: boolean;
  panelLeft: number | null;
  panelRight: number | null;
  chartRight: number;
  /** The drawer's right edge, or null when it is not open. */
  drawerRight: number | null;
}

async function layout(page: Page): Promise<Layout> {
  return page.evaluate(() => {
    const W = innerWidth;
    const clipped: string[] = [];
    for (const sel of ['.topbar', '.app-footer', '.dock-tabs', '.chart-range-bar', '.app-body', '.dock', '.modal', '.sidebar.drawer', '.topbar-more-pop', '.topbar-data-pop']) {
      for (const root of document.querySelectorAll(sel)) {
        for (const e of [root, ...root.querySelectorAll('*')]) {
          // a scroller's content may extend past its own box; only boxes that are not inside one count
          const r = e.getBoundingClientRect();
          if (r.width === 0 && r.height === 0) continue;
          let inScroller = false;
          for (let p = e.parentElement; p && p !== root.parentElement; p = p.parentElement) {
            const o = getComputedStyle(p).overflowX;
            if (o === 'auto' || o === 'scroll' || o === 'hidden') {
              inScroller = true;
              break;
            }
          }
          if (inScroller && e !== root) continue;
          if (r.right > W + 1 || r.left < -1) clipped.push(`${sel} ${e.tagName.toLowerCase()}.${(e as HTMLElement).className} right=${Math.round(r.right)}`);
        }
      }
    }
    const inside = (q: string) => {
      const e = document.querySelector(q);
      if (!e) return false;
      const r = e.getBoundingClientRect();
      return r.left >= 0 && r.right <= W + 0.5 && r.top >= 0 && r.bottom <= innerHeight + 0.5;
    };
    const dock = document.querySelector('.dock')!.getBoundingClientRect();
    const sb = document.querySelector('.sidebar');
    const drawerEl = document.querySelector('.sidebar.drawer')?.getBoundingClientRect();
    return {
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: W,
      topbarHeight: Math.round(document.querySelector('.topbar')!.getBoundingClientRect().height),
      clipped,
      chartHeight: Math.round(document.querySelector('.chart-container')!.getBoundingClientRect().height),
      clockInside: inside('.zone-clock-btn'),
      collapseInside: inside('.dock-tabs > button[title="Collapse"], .dock-tabs > button[title="Expand"]'),
      dock: { height: Math.round(dock.height), bottom: Math.round(dock.bottom) },
      innerHeight,
      scrollHeight: document.documentElement.scrollHeight,
      clientHeight: document.documentElement.clientHeight,
      hasMore: document.querySelector('.topbar-more') != null,
      hasSidebarSplitter: document.querySelector('[aria-label="Resize sidebar"]') != null,
      sidebarVisible: sb != null && sb.getBoundingClientRect().width > 0,
      panelLeft: sb && !drawerEl ? sb.getBoundingClientRect().left : null,
      panelRight: sb && !drawerEl ? sb.getBoundingClientRect().right : null,
      chartRight: document.querySelector('.chart-area')!.getBoundingClientRect().right,
      drawerRight: drawerEl ? drawerEl.right : null,
    };
  });
}

/**
 * The Flat look has no footer: at phone, tablet and desktop sizes the page does not overflow, every control the footer
 * held is in the top bar (in More on a phone, in the profile menu for Help and GitHub), and each pop-up of a moved control
 * opens inside the window, closes on Escape and gives the focus back to its button.
 */
async function flatPass(ctx: ScenarioContext, check: (label: string) => Promise<Layout>, log: string[]): Promise<void> {
  const { page } = ctx;
  const expect = (cond: boolean, msg: string) => {
    if (!cond) throw new Error(msg);
  };
  const header = page.locator('.topbar');
  const more = page.getByRole('button', { name: 'More', exact: true });
  const morePop = page.getByRole('dialog', { name: 'More' });
  const menuButton = page.getByRole('button', { name: 'Menu', exact: true });
  const menu = page.getByRole('dialog', { name: 'Menu' });
  const rangeButton = page.getByRole('button', { name: 'Range', exact: true });
  const rangePanel = page.getByRole('dialog', { name: 'Chart range' });
  const connButton = page.locator('.topbar-nav .conn-btn');
  const connList = page.getByRole('dialog', { name: 'Connection status' });
  const focused = (of: Locator) => of.evaluate((e) => e === document.activeElement);
  const inside = async (of: Locator, label: string) => {
    const b = (await of.boundingBox())!;
    const view = page.viewportSize()!;
    expect(b.x >= 0 && b.y >= 0 && b.x + b.width <= view.width && b.y + b.height <= view.height, `${label} outside the window: ${JSON.stringify(b)}`);
    // On top where it lies: nothing of the page is drawn over its middle or its corners.
    const covered = await of.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const points = [[r.left + r.width / 2, r.top + r.height / 2], [r.left + 8, r.top + 8], [r.right - 8, r.bottom - 8]];
      return points.filter(([x, y]) => !el.contains(document.elementFromPoint(x, y))).length;
    });
    expect(covered === 0, `${label} is covered at ${covered} points`);
    log.push(`${label}: ${Math.round(b.width)}x${Math.round(b.height)} at ${Math.round(b.x)},${Math.round(b.y)}`);
  };

  await ctx.step('flat: pick the look from the profile menu', async () => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await menuButton.click();
    await menu.getByRole('button', { name: /^Look/ }).click();
    await page.getByRole('menuitemradio', { name: 'Flat', exact: true }).click();
    await page.waitForFunction(() => document.documentElement.getAttribute('data-look') === 'flat');
  });

  for (const [w, h] of [[360, 740], [601, 900], [768, 1024], [1161, 800], [1440, 900]] as const) {
    const phone = w <= 600;
    const at = `flat-${w}x${h}`;
    const shot = w === 360 || w === 768 || w === 1440;
    await ctx.step(`${at}: no footer, and the controls in the top bar`, async () => {
      await page.setViewportSize({ width: w, height: h });
      await page.waitForTimeout(250);
      expect((await page.locator('.app-footer').count()) === 0 && (await page.getByRole('contentinfo').count()) === 0, `${at}: a footer is present`);
      for (const name of ['Undo', 'Redo']) {
        expect((await header.locator('.topbar-pinned').getByRole('button', { name, exact: true }).count()) === (phone ? 0 : 1), `${at}: ${name} in the pinned group`);
      }
      expect((await header.locator('.topbar-scroll .chart-range').count()) === (phone ? 0 : 1), `${at}: Range on the toolbar row`);
      expect((await connButton.count()) === 1, `${at}: no connection light on the nav row`);
      const bottom = await page.evaluate(() => Math.round(document.querySelector('.app-body')!.getBoundingClientRect().bottom));
      expect(bottom === h, `${at}: the app body ends at ${bottom}, not ${h}`);
    });
    await check(at);
    if (shot) await ctx.screenshot(at);

    await ctx.step(`${at}: the Range panel`, async () => {
      if (phone) {
        await more.click();
        for (const name of ['Undo', 'Redo']) expect((await morePop.getByRole('button', { name, exact: true }).count()) === 1, `${at}: ${name} is not in More`);
        await inside(morePop, `${at}: More`);
        if (shot) await ctx.screenshot(`${at}-more`);
      }
      await rangeButton.click();
      await rangePanel.waitFor();
      await inside(rangePanel, `${at}: the Range panel`);
      // Working in the panel keeps what holds it open.
      await rangePanel.getByText('From', { exact: true }).click();
      expect((await rangePanel.count()) === 1 && (await morePop.count()) === (phone ? 1 : 0), `${at}: a press in the Range panel closed something`);
    });
    await check(`${at}-range`);
    if (shot) await ctx.screenshot(`${at}-range`);
    await ctx.step(`${at}: Escape closes the Range panel only`, async () => {
      await page.getByLabel('Chart range From').focus();
      await page.keyboard.press('Escape');
      await rangePanel.waitFor({ state: 'detached' });
      expect(await focused(rangeButton), `${at}: the focus is not back on Range`);
      if (!phone) return;
      expect((await morePop.count()) === 1, `${at}: Escape closed More with the panel`);
      await page.keyboard.press('Escape');
      await morePop.waitFor({ state: 'detached' });
    });

    await ctx.step(`${at}: the connection list`, async () => {
      await connButton.click();
      await connList.waitFor();
      await inside(connList, `${at}: the connection list`);
    });
    if (shot) await ctx.screenshot(`${at}-conn`);
    await ctx.step(`${at}: Escape closes the connection list`, async () => {
      await page.keyboard.press('Escape');
      await connList.waitFor({ state: 'detached' });
      expect(await focused(connButton), `${at}: the focus is not back on the connection light`);
    });

    await ctx.step(`${at}: Help and GitHub in the profile menu`, async () => {
      await menuButton.click();
      await inside(menu, `${at}: the profile menu`);
      for (const name of ['Help', 'GitHub']) expect((await menu.getByRole('link', { name, exact: true }).count()) === 1, `${at}: ${name} is not in the menu`);
    });
    if (shot) await ctx.screenshot(`${at}-menu`);
    await ctx.step(`${at}: choosing Help opens the manual and closes the menu`, async () => {
      const [manual] = await Promise.all([page.context().waitForEvent('page'), menu.getByRole('link', { name: 'Help', exact: true }).click()]);
      await manual.waitForURL(/\/docs/);
      await manual.close();
      await menu.waitFor({ state: 'detached' });
      expect(await focused(menuButton), `${at}: the focus is not back on Menu`);
    });
  }

  await ctx.step('flat: F1 opens the manual', async () => {
    const [manual] = await Promise.all([page.context().waitForEvent('page'), page.keyboard.press('F1')]);
    await manual.waitForURL(/\/docs/);
    await manual.close();
  });
  await ctx.step('flat: a range on, with Clear range beside Range', async () => {
    await rangeButton.click();
    await page.getByLabel('Chart range From').fill('2022-03-01T00:00');
    await page.getByLabel('Chart range To').fill('2022-09-30T00:00');
    await rangePanel.getByRole('button', { name: 'Apply' }).click();
    await header.getByRole('button', { name: 'Clear range' }).waitFor();
    await page.waitForTimeout(600);
  });
  await check('flat-range-on');
  await ctx.step('flat: Clear range is whole in the toolbar row at 1440', async () => {
    const [row, clear] = await Promise.all([header.locator('.topbar-scroll').boundingBox(), header.getByRole('button', { name: 'Clear range' }).boundingBox()]);
    expect(clear!.x >= row!.x && clear!.x + clear!.width <= row!.x + row!.width, `Clear range is cut off: ${JSON.stringify({ row, clear })}`);
  });
  await ctx.screenshot('flat-range-on');
}

const CSV = ['time,open,high,low,close,volume', ...Array.from({ length: 12 }, (_, i) => `2024-01-${String(i + 1).padStart(2, '0')},10,12,9,11,1000`)].join('\n');

export const responsive: Scenario = {
  name: 'responsive',
  description: 'Layout at phone, tablet and desktop sizes: no overflow, the drawing toolbar on a phone (scrolled on a landscape one), the toolbar panel openers and the sidebar drawer, the top bar More menu, the footer Range panel, the dock tab strip and both dialogs; then the Flat look, which has no footer, with each control it held opened from the top bar',
  viewports: ['desktop'],
  async run(ctx) {
    const { page } = ctx;
    const log: string[] = [];
    const sizes: Array<[number, number]> = [[360, 740], [768, 1024], [1024, 768], [1920, 1080], [740, 360], [1601, 800], [1600, 800], [1440, 900]];

    const check = (label: string, opts: { chart?: boolean } = {}) =>
      ctx.step(`check ${label}`, async () => {
        await page.waitForTimeout(250);
        const l = await layout(page);
        log.push(`${label}: scrollWidth=${l.scrollWidth}/${l.innerWidth} topbar=${l.topbarHeight} chartH=${l.chartHeight} dock=${l.dock.height} more=${l.hasMore} clipped=${l.clipped.length}`);
        if (l.scrollWidth > l.innerWidth) throw new Error(`${label}: horizontal overflow ${l.scrollWidth} > ${l.innerWidth}`);
        if (l.clipped.length) throw new Error(`${label}: past the viewport: ${l.clipped.slice(0, 3).join('; ')}`);
        // two rows: 84px, and 102px on a phone
        if (l.topbarHeight !== (l.innerWidth <= 600 ? 102 : 84)) throw new Error(`${label}: top bar is ${l.topbarHeight}px tall`);
        if (l.scrollHeight > l.clientHeight) throw new Error(`${label}: vertical overflow ${l.scrollHeight} > ${l.clientHeight}`);
        if (opts.chart !== false) {
          // A landscape phone is too short for the frame and 200px of chart: there the dock is down to its tab strip and
          // the chart has all the rest.
          const squeezed = l.innerHeight < 400 && l.dock.height <= 43 && l.chartHeight >= 160;
          if (l.chartHeight < 200 && !squeezed) throw new Error(`${label}: chart is ${l.chartHeight}px tall`);
          if (!l.clockInside) throw new Error(`${label}: zone clock not fully visible`);
          if (!l.collapseInside) throw new Error(`${label}: dock collapse button not fully visible`);
        }
        return l;
      });
    const expect = (cond: boolean, msg: string) => {
      if (!cond) throw new Error(msg);
    };

    await ctx.step('open app', () => page.goto('/'));
    await ctx.waitForChart();

    for (const [w, h] of sizes) {
      await ctx.step(`resize ${w}x${h}`, () => page.setViewportSize({ width: w, height: h }));
      const l = await check(`${w}x${h}`);
      if (w <= 900) {
        expect(!l.sidebarVisible && !l.hasSidebarSplitter, `${w}x${h}: sidebar or splitter shown in drawer mode`);
        expect(Math.abs(l.chartRight - l.innerWidth) <= 1, `${w}x${h}: the chart does not fill the width in drawer mode`);
      } else {
        expect(l.sidebarVisible && l.hasSidebarSplitter, `${w}x${h}: desktop sidebar or splitter missing`);
        expect(l.panelLeft != null && l.panelRight != null && l.panelLeft >= l.chartRight - 4 && Math.abs(l.panelRight - l.innerWidth) <= 1, `${w}x${h}: the panel is not right of the chart at the right edge`);
      }
      expect((await page.getByRole('button', { name: 'Toggle sidebar' }).count()) === 0, `${w}x${h}: a Toggle sidebar button is present`);
      if (w > 1160) expect(!l.hasMore, `${w}x${h}: More button present on a wide screen`);
      else expect(l.hasMore, `${w}x${h}: More button missing`);
      if (w === 360 || w === 740) {
        const rail = page.getByRole('toolbar', { name: 'Drawing tools', exact: true });
        expect(await rail.isVisible(), `${w}x${h}: the drawing toolbar is hidden`);
        const r = (await rail.boundingBox())!;
        const c = (await page.locator('.chart-container').boundingBox())!;
        const area = (await page.locator('.chart-area').boundingBox())!;
        expect(Math.abs(c.x - (r.x + r.width)) < 1 && Math.abs(c.x + c.width - (area.x + area.width)) < 1, `${w}x${h}: the chart does not fill the width beside the drawing toolbar`);
      }
      if (w === 360 || w === 768 || w === 1024 || w === 1920 || w === 740) await ctx.screenshot(`${w}x${h}`);
      if (w === 740) {
        await ctx.step(`${w}x${h}: the drawing toolbar scrolls to Delete, and a menu opened then sits beside its button`, async () => {
          const rail = page.getByRole('toolbar', { name: 'Drawing tools', exact: true });
          const scroll = await rail.evaluate((el) => ({ sh: el.scrollHeight, ch: el.clientHeight }));
          expect(scroll.sh > scroll.ch, `the toolbar does not overflow: ${JSON.stringify(scroll)}`);
          const remove = rail.getByRole('button', { name: 'Delete', exact: true });
          await remove.scrollIntoViewIfNeeded();
          const r = (await rail.boundingBox())!;
          const b = (await remove.boundingBox())!;
          expect(b.y >= r.y && b.y + b.height <= r.y + r.height + 0.5, `Delete is not in view: ${JSON.stringify(b)}`);
          for (const [button, menuName] of [[remove, 'Delete'], [rail.locator('[data-rail-group="icons"] > .rail-btn'), 'Icons tools']] as const) {
            await button.scrollIntoViewIfNeeded();
            const at = (await button.boundingBox())!;
            if (menuName === 'Delete') await button.click();
            else await clickChevron(rail.getByRole('button', { name: `Open ${menuName}`, exact: true }));
            const menu = page.getByRole('menu', { name: menuName, exact: true });
            await menu.waitFor();
            await page.waitForTimeout(250);
            const m = (await menu.boundingBox())!;
            const bottom = page.viewportSize()!.height - 8;
            expect(Math.abs(m.x - (r.x + r.width + 2)) <= 1 && (Math.abs(m.y - at.y) < 1 || Math.abs(m.y + m.height - bottom) <= 1), `${menuName} is not beside its button: ${JSON.stringify({ menu: m, button: at })}`);
            expect(m.y >= 0 && m.y + m.height <= page.viewportSize()!.height, `${menuName} is outside the window`);
            if (menuName === 'Delete') await ctx.screenshot('740x360-rail-scrolled');
            await page.keyboard.press('Escape');
            await menu.waitFor({ state: 'detached' });
          }
          await rail.evaluate((el) => (el.scrollTop = 0));
        });
      }
    }

    /** The chart toolbar's own opener of a section (the Panels menu holds all five). */
    const opener = (name: string) => page.locator('.topbar-toolbar').getByRole('button', { name, exact: true });
    const toggle = opener('Watchlist');
    const drawer = page.getByRole('dialog', { name: 'Sidebar' });
    const focusInfo = () =>
      page.evaluate(() => {
        const a = document.activeElement;
        const d = document.querySelector('.sidebar.drawer');
        return { label: a?.getAttribute('aria-label') ?? null, inDrawer: !!(d && a && d.contains(a)), isToggle: a?.getAttribute('aria-label') === 'Watchlist' && !!a.closest('.topbar-toolbar') };
      });

    for (const [w, h] of [[360, 740], [768, 1024]] as const) {
      await ctx.step(`drawer at ${w}x${h}`, async () => {
        await page.setViewportSize({ width: w, height: h });
        await page.waitForTimeout(250);
        expect((await drawer.count()) === 0, 'drawer present at load');
        expect((await toggle.getAttribute('aria-expanded')) === 'false', 'opener not collapsed at load');
        expect((await toggle.getAttribute('aria-controls')) === 'sidebar', 'opener has no aria-controls');
        expect((await toggle.getAttribute('aria-haspopup')) === 'dialog', 'opener has no aria-haspopup');
        expect((await toggle.getAttribute('aria-pressed')) === 'false', 'opener pressed while the drawer is closed');
        await toggle.click();
        await drawer.waitFor({ state: 'visible' });
        expect((await drawer.getAttribute('aria-modal')) === 'true', 'drawer is not aria-modal');
        expect((await toggle.getAttribute('aria-expanded')) === 'true', 'opener not expanded');
        expect((await focusInfo()).label === 'Close sidebar', 'focus did not move to the close button');
      });
      await ctx.screenshot(`drawer-${w}`);
      await check(`drawer-${w}`);
      await ctx.step(`Tab stays in the drawer at ${w}`, async () => {
        for (let i = 0; i < 30; i++) {
          await page.keyboard.press(i % 2 ? 'Shift+Tab' : 'Tab');
          expect((await focusInfo()).inDrawer, `focus left the drawer on Tab ${i + 1}`);
        }
        for (let i = 0; i < 30; i++) {
          await page.keyboard.press('Tab');
          expect((await focusInfo()).inDrawer, `focus left the drawer on forward Tab ${i + 1}`);
        }
        for (let i = 0; i < 30; i++) {
          await page.keyboard.press('Shift+Tab');
          expect((await focusInfo()).inDrawer, `focus left the drawer on Shift+Tab ${i + 1}`);
        }
      });
      await ctx.step(`Escape closes it at ${w}`, async () => {
        await page.keyboard.press('Escape');
        await drawer.waitFor({ state: 'detached' });
        expect((await focusInfo()).isToggle, 'focus is not back on the Watchlist opener');
        await page.keyboard.press('Escape');
        expect((await drawer.count()) === 0, 'Escape on a closed drawer did something');
      });
      await ctx.step(`backdrop closes it at ${w}`, async () => {
        await toggle.click();
        await drawer.waitFor({ state: 'visible' });
        await page.mouse.click(4, 110); // above the phone's bottom sheet, left of the tablet's side drawer
        await drawer.waitFor({ state: 'detached' });
        expect((await focusInfo()).isToggle, 'focus is not back on the Watchlist opener after the backdrop');
      });
      await ctx.step(`close button closes it at ${w}`, async () => {
        await toggle.click();
        await drawer.waitFor({ state: 'visible' });
        await page.getByRole('button', { name: 'Close sidebar' }).click();
        await drawer.waitFor({ state: 'detached' });
        expect((await focusInfo()).isToggle, 'focus is not back on the Watchlist opener after the close button');
      });
    }

    await ctx.step('the drawer is fixed to the right edge and carries the three section buttons', async () => {
      await page.setViewportSize({ width: 360, height: 740 });
      await toggle.click();
      await drawer.waitFor({ state: 'visible' });
      await page.waitForTimeout(250);
      const l = await layout(page);
      expect(l.drawerRight != null && Math.abs(l.drawerRight - l.innerWidth) <= 1, `drawer right edge ${l.drawerRight} is not the viewport's ${l.innerWidth}`);
      for (const name of ['Watchlist', 'Data and library', 'Indicators']) {
        await drawer.getByRole('button', { name, exact: true }).waitFor();
      }
      expect((await drawer.getByRole('button', { name: 'Watchlist', exact: true }).getAttribute('aria-pressed')) === 'true', 'the drawer does not open on the stored Watchlist section');
      await drawer.getByRole('button', { name: 'Indicators', exact: true }).click();
      await drawer.getByRole('button', { name: 'Add indicator', exact: true }).waitFor();
      await ctx.screenshot('drawer-indicators');
      await drawer.getByRole('button', { name: 'Watchlist', exact: true }).click();
      await ctx.screenshot('drawer');
      await page.keyboard.press('Escape');
      await drawer.waitFor({ state: 'detached' });
    });

    await ctx.step('the Layers opener opens the drawer on the Objects panel', async () => {
      await page.setViewportSize({ width: 360, height: 740 });
      await opener('Layers: Objects').click();
      await drawer.waitFor({ state: 'visible' });
      expect((await drawer.getByRole('button', { name: 'Objects', exact: true }).getAttribute('aria-pressed')) === 'true', 'Objects panel not pressed in the drawer');
      await drawer.getByRole('button', { name: 'Watchlist', exact: true }).click();
      await page.keyboard.press('Escape');
      await drawer.waitFor({ state: 'detached' });
    });

    await ctx.step('the Indicators button opens the indicator browser, not the drawer', async () => {
      await page.setViewportSize({ width: 360, height: 740 });
      await opener('Indicators').click();
      await indicatorBrowser(page).waitFor();
      expect((await drawer.count()) === 0, 'the drawer opened too');
      await page.keyboard.press('Escape');
      await indicatorBrowser(page).waitFor({ state: 'detached' });
    });

    await ctx.step('Import CSV from the drawer closes it first', async () => {
      await page.setViewportSize({ width: 360, height: 740 });
      await toggle.click();
      await drawer.waitFor({ state: 'visible' });
      await drawer.getByRole('button', { name: 'Data and library', exact: true }).click();
      await drawer.getByRole('button', { name: 'Import CSV' }).click();
      await page.getByRole('heading', { name: /Import/ }).first().waitFor();
      expect((await drawer.count()) === 0, 'drawer still open behind the modal');
      await page.keyboard.press('Escape');
      await page.locator('.modal').waitFor({ state: 'detached' });
    });

    // 360x740: the More menu
    const more = page.getByRole('button', { name: 'More', exact: true });
    await ctx.step('More menu at 360', async () => {
      await page.setViewportSize({ width: 360, height: 740 });
      await page.waitForTimeout(250);
      expect((await more.getAttribute('aria-haspopup')) === 'dialog', 'More has no aria-haspopup');
      await more.click();
      const pop = page.getByRole('dialog', { name: 'More' });
      await pop.waitFor({ state: 'visible' });
      const b = (await pop.boundingBox())!;
      expect(b.x >= 0 && b.x + b.width <= 360 && b.y + b.height <= 740, `menu outside the viewport: ${JSON.stringify(b)}`);
      expect((await more.getAttribute('aria-expanded')) === 'true', 'More not expanded');
      // each moved control exists once
      // Bars is hidden in the default scroll mode (history pages in as the chart is scrolled)
      expect((await page.getByLabel('Number of bars', { exact: true }).count()) === 0, 'Bars select shown in scroll mode');
      for (const name of ['Timeframes', 'Bars']) expect((await pop.locator('.more-label', { hasText: new RegExp(`^${name}$`) }).count()) === 0, `${name} row is still in the More menu`);
      expect((await page.getByLabel('Provider', { exact: true }).count()) === 1, 'Provider select is not unique');
      expect((await pop.getByRole('button', { name: 'Replay' }).count()) === 1, 'Replay is not in the More menu');
      await check('more-360');
    });
    await ctx.screenshot('more-360');
    await ctx.step('Escape closes the menu and refocuses More', async () => {
      await page.keyboard.press('Escape');
      await page.getByRole('dialog', { name: 'More' }).waitFor({ state: 'detached' });
      expect(await more.evaluate((e) => e === document.activeElement), 'focus is not on More');
    });
    await ctx.step('Range panel from the footer stays inside', async () => {
      await page.getByRole('contentinfo').getByRole('button', { name: 'Range', exact: true }).click();
      const panel = page.getByRole('dialog', { name: 'Chart range' });
      await panel.waitFor({ state: 'visible' });
      const b = (await panel.boundingBox())!;
      expect(b.x >= 0 && b.x + b.width <= 360 && b.y + b.height <= 740, `range panel outside the viewport: ${JSON.stringify(b)}`);
      await check('range-from-footer-360');
    });
    await ctx.screenshot('range-360');
    await ctx.step('close the Range panel', async () => {
      await page.getByRole('contentinfo').getByRole('button', { name: 'Range', exact: true }).click();
      await page.getByRole('dialog', { name: 'Chart range' }).waitFor({ state: 'detached' });
    });
    await ctx.step('outside click closes the menu', async () => {
      await more.click();
      await page.getByRole('dialog', { name: 'More' }).waitFor({ state: 'visible' });
      await page.mouse.click(180, 400);
      await page.getByRole('dialog', { name: 'More' }).waitFor({ state: 'detached' });
    });

    await ctx.step('Chart data pop-up at 360', async () => {
      const button = page.getByRole('button', { name: 'Chart data', exact: true });
      await button.click();
      const pop = page.getByRole('dialog', { name: 'Chart data' });
      await pop.waitFor({ state: 'visible' });
      const b = (await pop.boundingBox())!;
      expect(b.x >= 0 && b.x + b.width <= 360 && b.y + b.height <= 740, `Chart data pop-up outside the viewport: ${JSON.stringify(b)}`);
      // checked with the pop-up open, so a zero here means scroll mode hides Bars and not that the pop-up was shut
      expect((await page.getByLabel('Number of bars', { exact: true }).count()) === 0, 'Bars select shown in scroll mode');
      expect((await pop.getByRole('button', { name: 'Load' }).count()) === 1, 'Load is not in the Chart data pop-up');
      await check('chart-data-360');
      await page.keyboard.press('Escape');
      await pop.waitFor({ state: 'detached' });
    });

    // dialogs at 360
    await ctx.step('CSV import dialog at 360', async () => {
      await page.getByRole('button', { name: 'Menu', exact: true }).click();
      await page.locator('.topbar-profile').getByRole('button', { name: /Import CSV/ }).click();
      await page.locator('input[type=file]').setInputFiles({ name: 'sample.csv', mimeType: 'text/csv', buffer: Buffer.from(CSV) });
      await page.getByLabel('Dataset name').or(page.getByPlaceholder('My dataset')).first().waitFor();
      await page.waitForTimeout(250);
      const modal = (await page.locator('.modal').boundingBox())!;
      expect(modal.x >= 0 && modal.x + modal.width <= 360 && modal.y >= 0 && modal.y + modal.height <= 740, `CSV modal outside: ${JSON.stringify(modal)}`);
      const m = await page.evaluate(() => {
        const b = document.querySelector('.modal-body')!;
        const f = document.querySelector('.modal-foot');
        return { scrollable: b.scrollHeight >= b.clientHeight, foot: f ? f.getBoundingClientRect().bottom <= innerHeight : true, sw: document.documentElement.scrollWidth };
      });
      expect(m.foot && m.sw <= 360, `CSV modal overflows: ${JSON.stringify(m)}`);
      log.push(`csv-360: modal=${Math.round(modal.width)}x${Math.round(modal.height)} at ${Math.round(modal.x)},${Math.round(modal.y)}`);
      await check('csv-360', { chart: false });
    });
    await ctx.screenshot('csv-360');
    await ctx.step('close the CSV dialog', async () => {
      await page.keyboard.press('Escape');
      await page.locator('.modal').waitFor({ state: 'detached' });
    });
    await ctx.step('Inbox dialog at 360', async () => {
      await page.getByRole('button', { name: 'Inbox' }).click();
      await page.locator('.modal').waitFor({ state: 'visible' });
      await page.waitForTimeout(250);
      const modal = (await page.locator('.modal').boundingBox())!;
      expect(modal.x >= 0 && modal.x + modal.width <= 360 && modal.y + modal.height <= 740, `Inbox modal outside: ${JSON.stringify(modal)}`);
      log.push(`inbox-360: modal=${Math.round(modal.width)}x${Math.round(modal.height)}`);
      await check('inbox-360', { chart: false });
    });
    await ctx.screenshot('inbox-360');
    await ctx.step('close the Inbox', async () => {
      await page.keyboard.press('Escape');
      await page.locator('.modal').waitFor({ state: 'detached' });
    });

    // dock tabs scroll instead of spilling
    await ctx.step('dock tabs at 360 are icon-only and inside', async () => {
      const info = await page.evaluate(() => {
        const t = document.querySelector('.dock-tablist') as HTMLElement;
        const label = document.querySelector('.dock-tab-label')!.getBoundingClientRect();
        return { sw: t.scrollWidth, cw: t.clientWidth, labelW: label.width, name: document.querySelector('#dock-tab-backtest')!.textContent };
      });
      log.push(`dock-tablist: scrollWidth=${info.sw} clientWidth=${info.cw} labelWidth=${info.labelW}`);
      expect(info.labelW <= 1, 'tab label is visible at 360');
      expect(!!info.name && info.name.includes('Backtest'), 'tab label lost from the accessible name');
    });

    // resize with the drawer open
    await ctx.step('widening past 900 closes the drawer', async () => {
      await page.setViewportSize({ width: 768, height: 1024 });
      await page.waitForTimeout(250);
      await showSideSection(page, 'Data and library', true);
      await drawer.waitFor({ state: 'visible' });
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.waitForTimeout(300);
      expect((await drawer.count()) === 0, 'drawer still open at 1440');
      const l = await layout(page);
      expect(l.sidebarVisible && l.hasSidebarSplitter, 'desktop sidebar missing after widening');
      await check('widened-1440');
    });
    await ctx.screenshot('widened-1440');
    await ctx.step('the openers switch sections and the active one collapses the panel', async () => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.waitForTimeout(250);
      const names = ['Watchlist', 'Layers: Objects'];
      const pressed = async (name: string) => (await opener(name).getAttribute('aria-pressed')) === 'true';
      // the drawer opened on Data and library left the stored section on it: the desktop panel shows the same one
      await page.locator('#sidebar').getByRole('button', { name: 'Import CSV' }).waitFor();
      await opener('Watchlist').click();
      expect(await pressed('Watchlist'), 'Watchlist did not become pressed');
      await opener('Indicators').click();
      await indicatorBrowser(page).waitFor();
      await page.keyboard.press('Escape');
      await indicatorBrowser(page).waitFor({ state: 'detached' });
      await opener('Layers: Objects').click();
      expect((await pressed('Layers: Objects')) && !(await pressed('Watchlist')), 'only Layers should be pressed');
      await opener('Layers: Objects').click();
      await page.locator('#sidebar').waitFor({ state: 'detached' });
      expect((await page.locator('[aria-label="Resize sidebar"]').count()) === 0, 'splitter shown while collapsed');
      for (const name of names) expect(!(await pressed(name)), `${name} still pressed while collapsed`);
      const l = await layout(page);
      expect(Math.abs(l.chartRight - l.innerWidth) <= 1, 'chart does not fill the width while collapsed');
      await check('collapsed-1440');
      await ctx.screenshot('collapsed-1440');
      await opener('Watchlist').click();
      await page.locator('#sidebar').waitFor();
      expect(await pressed('Watchlist'), 'Watchlist not pressed after reopening');
    });
    await ctx.step('narrowing again starts closed', async () => {
      await page.setViewportSize({ width: 768, height: 1024 });
      await page.waitForTimeout(250);
      expect((await drawer.count()) === 0, 'drawer open after narrowing');
    });

    await flatPass(ctx, check, log);

    await ctx.writeText('checks', `${log.join('\n')}\n`);
  },
};
