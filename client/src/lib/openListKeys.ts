/**
 * A themed dropdown list (`appearance: base-select`, see themes/openmarket.css) is part of the page, so its keys reach
 * the app's handlers, where Escape would also close the dialog behind the list and a letter would run a shortcut. The
 * browser's own list never let them out. Stopping them here, before every other listener, leaves the list's own keys
 * (they are the browser's default actions) working.
 */
const inOpenList = (target: EventTarget | null): boolean => {
  const el = target as Partial<Element> | null;
  // Only a themed, open list can put the focus on an option.
  return !!el?.closest?.('select option');
};

/** Call before the app renders, so that this listener is the first on the window. */
export function keepListKeys(win: Pick<Window, 'addEventListener'>): void {
  win.addEventListener('keydown', (ev) => {
    if (inOpenList(ev.target)) ev.stopImmediatePropagation();
  }, true);
}
