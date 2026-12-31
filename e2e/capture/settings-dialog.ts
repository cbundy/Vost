import type { Page } from 'playwright';

export type SettingsPageName = 'Appearance' | 'Charts' | 'Keyboard shortcuts' | 'Performance' | 'Backup';

export const settingsDialog = (page: Page) => page.getByRole('dialog', { name: 'Settings', exact: true });

/** Goes to a page of the open Settings dialog. */
export const settingsPage = (page: Page, name: SettingsPageName) => settingsDialog(page).getByRole('button', { name, exact: true }).click();

/** Opens Settings from the profile menu (it opens on Appearance) and goes to `name`. */
export async function openSettings(page: Page, name?: SettingsPageName): Promise<void> {
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await page.locator('.topbar-profile').getByRole('button', { name: /Settings/ }).click();
  await settingsDialog(page).waitFor();
  if (name) await settingsPage(page, name);
}
