import type { Locator } from 'playwright';

/** Clicks a rail chevron. It shows, and takes a click, only while its row is hovered, so the row is hovered first. */
export async function clickChevron(chevron: Locator): Promise<void> {
  await chevron.locator('..').hover();
  await chevron.click();
}
