import type { Page } from 'playwright';

/**
 * Shows one section of the side panel. On desktop it clicks the rail button (opening the panel if collapsed).
 * In drawer mode, with the drawer closed it clicks the rail button, which opens the drawer on that section;
 * with the drawer open it uses the drawer's own section button. A button that is already pressed is left alone,
 * because clicking the active desktop rail button collapses the panel. OpenMarket has no rail: there the chart
 * toolbar's Panels menu does the same.
 */
export async function showSideSection(page: Page, name: 'Watchlist' | 'Data and library' | 'Indicators' | 'Object tree' | 'Assistant', drawer: boolean): Promise<void> {
  const drawerOpen = drawer && (await page.getByRole('dialog', { name: 'Sidebar' }).count()) > 0;
  const openMarket = !drawerOpen && (await page.getByRole('toolbar', { name: 'Side panel' }).count()) === 0;
  if (openMarket) await page.getByRole('button', { name: 'Panels', exact: true }).click();
  const scope = drawerOpen
    ? page.getByRole('dialog', { name: 'Sidebar' })
    : openMarket ? page.getByRole('dialog', { name: 'Panels' }) : page.getByRole('toolbar', { name: 'Side panel' });
  const button = scope.getByRole('button', { name, exact: true });
  if ((await button.getAttribute('aria-pressed')) !== 'true') await button.click();
  else if (openMarket) await page.keyboard.press('Escape');
  await page.locator('#sidebar').waitFor();
}
