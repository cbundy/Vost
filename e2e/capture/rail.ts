import type { Locator, Page } from 'playwright';

/** Past the app's LONG_PRESS_MS (500 ms, DrawingRail.tsx). */
const HOLD_MS = 650;

/** Clicks a rail chevron. It shows, and takes a click, only while its row is hovered, so the row is hovered first. */
export async function clickChevron(chevron: Locator): Promise<void> {
  await chevron.locator('..').hover();
  await chevron.click();
}

/** A finger held still on an element and lifted again. The page must emulate a touch screen. */
export async function longPress(page: Page, target: Locator): Promise<void> {
  await target.scrollIntoViewIfNeeded();
  const b = await target.boundingBox();
  if (!b) throw new Error('long press: the element has no box');
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: b.x + b.width / 2, y: b.y + b.height / 2, id: 1 }] });
  await page.waitForTimeout(HOLD_MS);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}

/** Closes the rail's open flyout or menu as a finger does: a tap on the chart, at the window's right edge. */
export async function tapOutside(page: Page): Promise<void> {
  await page.touchscreen.tap(page.viewportSize()!.width - 3, page.viewportSize()!.height / 2);
  await page.locator('.drawing-flyout').waitFor({ state: 'detached' });
}

/** Opens a family's flyout: by its chevron with a mouse, by a long press on its button with a finger. Returns the flyout. */
export async function openFamily(page: Page, group: string, { touch = false } = {}): Promise<Locator> {
  const chevron = page.getByRole('toolbar', { name: 'Drawing tools', exact: true }).getByRole('button', { name: `Open ${group} tools`, exact: true });
  if (touch) await longPress(page, chevron.locator('..').locator('.rail-btn'));
  else await clickChevron(chevron);
  const flyout = page.getByRole('menu', { name: `${group} tools`, exact: true });
  await flyout.waitFor();
  return flyout;
}

/** Picks a tool from its family's flyout on the rail. */
export async function pickRailTool(page: Page, group: string, tool: string, { touch = false } = {}): Promise<void> {
  const item = (await openFamily(page, group, { touch })).getByRole('menuitemradio', { name: tool, exact: true });
  if (touch) await item.tap();
  else await item.click();
  // The flyout lingers while it fades, and would take a press meant for the chart under it.
  await page.locator('.drawing-flyout').waitFor({ state: 'detached' });
}
