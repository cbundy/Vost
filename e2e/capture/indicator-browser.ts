import type { Locator, Page } from 'playwright';
import { showSideSection } from './side-panel.ts';

/** The indicator browser overlay. */
export const indicatorBrowser = (page: Page): Locator => page.getByRole('dialog', { name: 'Indicators', exact: true });

/** Opens the browser from the chart toolbar's Indicators button. */
export async function openIndicatorBrowser(page: Page): Promise<Locator> {
  const browser = indicatorBrowser(page);
  await page.locator('header').getByRole('button', { name: 'Indicators', exact: true }).click();
  await browser.waitFor();
  return browser;
}

/**
 * Adds one indicator through the browser: opens it, picks the entry, clicks Add to chart and closes it. `pine` is Mine's
 * "New Pine script", which closes the browser itself and opens the Pine editor. The side panel is left showing
 * Indicators (the drawer open on narrow screens), where the indicator's row is.
 */
export async function addIndicatorFromBrowser(page: Page, kind: string, narrow: boolean): Promise<void> {
  // The drawer covers the toolbar on a phone: there the panel's own button opens the browser.
  await showSideSection(page, 'Indicators', narrow);
  await page.locator('#sidebar').getByRole('button', { name: 'Add indicator', exact: true }).click();
  const browser = indicatorBrowser(page);
  await browser.waitFor();
  if (kind === 'pine') await browser.getByRole('tab', { name: 'Mine' }).click();
  await browser.locator(`.ib-card[data-entry="${kind === 'pine' ? 'pine:new' : kind}"]`).click();
  await browser.getByRole('button', { name: '+ Add to chart' }).click();
  if (kind !== 'pine') await browser.getByRole('button', { name: 'Close', exact: true }).click();
  await browser.waitFor({ state: 'detached' });
  // A pine script's editor is what shows next; anything else is read in the panel or on the chart.
  if (kind !== 'pine') await showSideSection(page, 'Indicators', narrow);
}
