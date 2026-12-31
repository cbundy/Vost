import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { afterEachCleanup, stubStorage, track } from './state/stateTestKit';
import type { LookId } from '../../shared/themes.ts';

// A closed pop-up renders nothing without a DOM: render every pop-up open, so that what the menus hold is in the markup.
vi.mock('./components/TopBarMore', () => {
  const pop = (label: string, children: ReactNode) => createElement('div', { 'data-pop': label }, children);
  return {
    TopBarPopover: ({ label, children }: { label: string; children: (close: () => void) => ReactNode }) => pop(label, children(() => undefined)),
    TopBarMore: ({ children }: { children: (close: () => void) => ReactNode }) => pop('More', children(() => undefined)),
  };
});

/** The whole app's markup in one look at one width. */
async function render(look: LookId, width: number): Promise<string> {
  vi.resetModules();
  stubStorage();
  vi.stubGlobal('window', { innerWidth: width, innerHeight: 900, matchMedia: () => ({ matches: width <= 900 }) });
  const { useStore } = await import('./state/store');
  track(useStore);
  useStore.getState().setAppLook(look);
  // A server render reads the store's initial state: make that the current one.
  Object.assign(useStore.getInitialState(), useStore.getState());
  const { default: App } = await import('./App');
  return renderToStaticMarkup(createElement(App));
}

/** The profile menu's markup: from its pop-up to the next one. */
const profileMenu = (html: string) => html.split('data-pop="Menu"')[1]?.split('data-pop="')[0] ?? '';
/** The More menu's markup: it is the last thing in the top bar, and holds pop-ups of its own. */
const moreMenu = (html: string) => html.split('data-pop="More"')[1]?.split('</header>')[0] ?? '';

/** The opening tags of the buttons and links of this accessible name (an `aria-label`, or the Range button's text). */
const named = (html: string, name: string) =>
  name === 'Range'
    ? (html.match(/<button[^>]*class="chart-range-btn[^>]*>/g) ?? [])
    : (html.match(new RegExp(`<(?:button|a)[^>]*aria-label="${name}"[^>]*>`, 'g')) ?? []);

const MOVED = ['Undo', 'Redo', 'Range', 'No status yet', 'Help', 'GitHub'];
/** The connection button is named by its status summary. */
const connection = (html: string) => html.match(/<button[^>]*class="ghost conn-btn"[^>]*>/g) ?? [];
const controls = (html: string, name: string) => (name === 'No status yet' ? connection(html) : named(html, name));

afterEach(afterEachCleanup);

// The first import of the whole app is transformed here: several seconds on a loaded CI runner.
describe('the frame in each look', { timeout: 60_000 }, () => {
  it.each([1440, 768, 390])('has no footer in Flat at %spx, and holds each of its controls once', async (width) => {
    const html = await render('flat', width);
    expect(html).not.toContain('app-footer');
    expect(html).not.toContain('<footer');
    for (const name of MOVED) expect(controls(html, name), name).toHaveLength(1);
    const [conn] = connection(html);
    expect(conn).toMatch(/aria-label="[^"]+"/);
    expect(conn).toContain('aria-haspopup="dialog"');
    const [undo, redo, range] = ['Undo', 'Redo', 'Range'].map((n) => controls(html, n)[0]);
    expect(undo).toContain('title="Undo (Ctrl+Z)"');
    expect(undo).toContain('disabled=""');
    expect(redo).toContain('title="Redo (Ctrl+Shift+Z)"');
    expect(redo).toContain('disabled=""');
    expect(range).toContain('title="Show a time window of the chart"');
    expect(range).toContain('disabled=""');
    const menu = profileMenu(html);
    for (const name of ['Help', 'GitHub']) {
      expect(controls(menu, name), name).toHaveLength(1);
      expect(controls(menu, name)[0]).toContain('target="_blank"');
      expect(menu).toContain(`</svg>${name}</a>`);
    }
    expect(menu.indexOf('aria-label="Help"')).toBeLessThan(menu.indexOf('profile-appearance'));
    // A phone has Undo, Redo and Range in More; wider windows have them on the toolbar row.
    const more = moreMenu(html);
    for (const name of ['Undo', 'Redo', 'Range']) expect(controls(more, name), name).toHaveLength(width <= 600 ? 1 : 0);
  });

  it.each([1440, 768, 390])('keeps the six controls in the footer in OpenMarket at %spx, with none in the top bar', async (width) => {
    const html = await render('openmarket', width);
    const header = html.slice(html.indexOf('<header'), html.indexOf('</header>'));
    const footer = html.slice(html.indexOf('<footer class="app-footer"'), html.indexOf('</footer>'));
    for (const name of MOVED) {
      expect(controls(header, name), name).toHaveLength(0);
      expect(controls(footer, name), name).toHaveLength(1);
    }
  });
});
