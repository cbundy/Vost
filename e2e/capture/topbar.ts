import type { Locator, Page } from 'playwright';

export type LiveStatus = 'off' | 'connecting' | 'live' | 'reconnecting' | 'error';

/** The Live dot button, on the bar (wide screens) or in the More menu (narrow). Found by its data attribute, never by text. */
export function liveButton(page: Page): Locator {
  return page.locator('.topbar [data-live-status], .topbar-more-pop [data-live-status]').first();
}

/** Waits until the Live dot reports the given status. */
export async function waitLive(page: Page, status: LiveStatus, timeout = 20_000): Promise<void> {
  await page.locator(`.topbar [data-live-status="${status}"], .topbar-more-pop [data-live-status="${status}"]`).first().waitFor({ state: 'attached', timeout });
}

/** The Chart data pop-up (Range, Bars, Build, Load). */
export const chartDataDialog = (page: Page): Locator => page.getByRole('dialog', { name: 'Chart data' });

/** Opens the Chart data pop-up (a no-op when open) and returns it. */
export async function openChartData(page: Page): Promise<Locator> {
  const dialog = chartDataDialog(page);
  if ((await dialog.count()) === 0) await page.getByRole('button', { name: 'Chart data', exact: true }).click();
  await dialog.waitFor({ state: 'visible' });
  return dialog;
}

/** Closes the Chart data pop-up with Escape (a no-op when closed). */
export async function closeChartData(page: Page): Promise<void> {
  const dialog = chartDataDialog(page);
  if ((await dialog.count()) === 0) return;
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'detached' });
}

/** The toolbar's interval control: a button per favourite, the chart's interval pressed, and the caret. */
export const intervalBar = (page: Page): Locator => page.locator('.topbar .ip-bar');

/** The open grid (or type-to-set form) of the toolbar's interval control. */
export const intervalMenu = (page: Page): Locator => page.getByRole('dialog', { name: 'Intervals' });

/** The active chart's interval, as the toolbar shows it. */
export async function currentTimeframe(page: Page): Promise<string> {
  return (await intervalBar(page).locator('.ip-quick[aria-pressed="true"]').getAttribute('data-interval')) ?? '';
}

/** Opens the grid of intervals (a no-op when open) and returns it. */
export async function openIntervals(page: Page): Promise<Locator> {
  const menu = intervalMenu(page);
  if ((await menu.count()) === 0) await intervalBar(page).getByRole('button', { name: 'All intervals' }).click();
  await menu.waitFor({ state: 'visible' });
  return menu;
}

/** Sets the active chart's interval: its quick button when the toolbar has one, else its cell in the grid. */
export async function pickTimeframe(page: Page, iv: string): Promise<void> {
  const quick = intervalBar(page).locator(`.ip-quick[data-interval="${iv}"]`).filter({ visible: true }); // a phone shows the current one only
  if ((await quick.count()) > 0) await quick.click();
  else {
    await (await openIntervals(page)).locator(`[data-interval="${iv}"]`).first().click();
    await intervalMenu(page).waitFor({ state: 'detached' });
  }
  // The grid opens over the chart: a pointer left there would hold the legend on the bar under it.
  await page.mouse.move(1, 1);
}
