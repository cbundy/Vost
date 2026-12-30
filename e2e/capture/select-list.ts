import type { Locator, Page } from 'playwright';
import { expectStyle } from './theme-checks.ts';

export const isListOpen = (select: Locator): Promise<boolean> => select.evaluate((el) => el.matches(':open'));

/**
 * Opens a themed dropdown list with a click, hovers a choice that is not the current one, and reads the list against
 * the current mode's tokens: ground, border, radius, shadow, hover row, tick and row height. The list stays open.
 */
export async function openSelectList(page: Page, select: Locator, notes: string[], label: string): Promise<void> {
  await select.click();
  expectStyle(notes, `${label}: list open`, String(await isListOpen(select)), 'true');
  const other = await select.evaluate((el: HTMLSelectElement) => [...el.options].findIndex((o) => !o.selected && !o.disabled));
  await select.locator('option').nth(other).hover();
  await page.waitForTimeout(200);
  const got = await select.evaluate((el: HTMLSelectElement, hovered) => {
    const token = (css: string, prop: 'backgroundColor' | 'borderTopColor' | 'borderTopLeftRadius' | 'boxShadow', name: string): string => {
      const probe = document.body.appendChild(document.createElement('div'));
      probe.style.cssText = `border: 1px solid; ${css}: var(${name})`;
      const value = getComputedStyle(probe)[prop];
      probe.remove();
      return value;
    };
    const list = getComputedStyle(el, '::picker(select)');
    const rows = [...el.options].map((o) => o.getBoundingClientRect());
    const current = el.options[el.selectedIndex];
    return {
      list: [list.backgroundColor, list.borderTopColor, list.borderTopLeftRadius, list.boxShadow],
      tokens: [
        token('background-color', 'backgroundColor', '--menu-bg'),
        token('border-color', 'borderTopColor', '--floating-border'),
        token('border-radius', 'borderTopLeftRadius', '--radius'),
        token('box-shadow', 'boxShadow', '--shadow-floating'),
      ],
      hover: [getComputedStyle(el.options[hovered]).backgroundColor, token('background-color', 'backgroundColor', '--hover')],
      tick: [getComputedStyle(current, '::checkmark').content, getComputedStyle(current, '::checkmark').visibility],
      untick: getComputedStyle(el.options[hovered], '::checkmark').visibility,
      shortest: Math.min(...rows.map((r) => r.height)),
      // The first row is inside the window: the list was placed on screen, below the field or above it.
      onScreen: rows[0].left >= 0 && rows[0].right <= innerWidth && rows[0].top >= 0 && rows[0].bottom <= innerHeight,
    };
  }, other);
  ['ground', 'border', 'radius', 'shadow'].forEach((what, i) => expectStyle(notes, `${label}: list ${what}`, got.list[i], got.tokens[i]));
  expectStyle(notes, `${label}: hovered row`, got.hover[0], got.hover[1]);
  expectStyle(notes, `${label}: tick on the current choice`, got.tick.join(' '), '"✓" visible');
  expectStyle(notes, `${label}: no tick on another choice`, got.untick, 'hidden');
  expectStyle(notes, `${label}: rows at least 30px (${got.shortest})`, String(got.shortest >= 30), 'true');
  expectStyle(notes, `${label}: first row on screen`, String(got.onScreen), 'true');
}
