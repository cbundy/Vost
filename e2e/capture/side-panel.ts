import type { Page } from 'playwright';

/**
 * Shows one section of the side panel. With the drawer closed, or on desktop, it picks the section in the chart
 * toolbar's Panels menu; with the drawer open it uses the drawer's own section button. A button that is already pressed
 * is left alone, because clicking the open desktop section collapses the panel.
 */
export async function showSideSection(page: Page, name: 'Watchlist' | 'Data and library' | 'Indicators' | 'Options' | 'Orderbook' | 'Object tree' | 'Alerts' | 'Assistant', drawer: boolean): Promise<void> {
  const drawerOpen = drawer && (await page.getByRole('dialog', { name: 'Sidebar' }).count()) > 0;
  if (!drawerOpen) await page.getByRole('button', { name: 'Panels', exact: true }).click();
  const button = page.getByRole('dialog', { name: drawerOpen ? 'Sidebar' : 'Panels' }).getByRole('button', { name, exact: true });
  if ((await button.getAttribute('aria-pressed')) !== 'true') await button.click();
  else if (!drawerOpen) await page.keyboard.press('Escape');
  await page.locator('#sidebar').waitFor();
}
