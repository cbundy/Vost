import { beforeEach, describe, expect, it, vi } from 'vitest';

const setLook = vi.fn();
const setMode = vi.fn();
const setPalette = vi.fn();
const state: Record<string, unknown> = { appLook: 'openmarket', setAppLook: setLook, mode: 'cream', palette: 'terracotta', setMode, setPalette };
vi.mock('../state/store', () => ({ useStore: (sel: (s: typeof state) => unknown) => sel(state) }));

// The suite runs in node: the menu is called as a function, and its one state is held here between renders.
let openSubmenu: unknown = null;
vi.mock('react', async (orig) => ({
  ...(await orig<typeof import('react')>()),
  useState: () => [openSubmenu, (next: unknown) => { openSubmenu = next; }],
  useRef: (current: unknown) => ({ current }),
  useLayoutEffect: () => {},
}));

import { CHART_PALETTES } from '../lib/chartPalettes';
import { PALETTE_IDS } from '../../../shared/themes.ts';
import { AppearanceMenu, shufflePalette } from './AppearanceMenu';

/** Every element of a React tree that satisfies `pick`. */
function find(node: any, pick: (el: any) => boolean, out: any[] = []): any[] {
  if (node == null || typeof node !== 'object') return out;
  if (Array.isArray(node)) { node.forEach((n) => find(n, pick, out)); return out; }
  if (pick(node)) out.push(node);
  find(node.props?.children, pick, out);
  return out;
}

/** The text an element shows. */
function text(node: any): string {
  if (typeof node === 'string') return node;
  if (Array.isArray(node)) return node.map(text).join('');
  return node?.props ? text(node.props.children) : '';
}

const close = vi.fn();
const render = (random?: () => number) => AppearanceMenu({ close, random });
const rows = (tree: any) => find(tree, (el) => el.props?.['aria-haspopup'] === 'menu');
const radios = (tree: any) => find(tree, (el) => el.props?.role === 'menuitemradio');

/** Renders with the submenu of row `i` opened by a click on it. */
const openRow = (i: number, random?: () => number) => {
  rows(render(random))[i].props.onClick();
  return render(random);
};

beforeEach(() => {
  openSubmenu = null;
  state.appLook = 'openmarket';
  state.mode = 'cream';
  state.palette = 'terracotta';
  vi.clearAllMocks();
});

describe('AppearanceMenu rows', () => {
  it('show the current mode and colour theme, closed', () => {
    const tree = render();
    expect(rows(tree).map((r) => [text(r), r.props['aria-expanded']])).toEqual([['LookOpenMarket', false], ['ModeCream', false], ['Color ThemeTerracotta', false]]);
    expect(find(tree, (el) => el.props?.role === 'menu')).toEqual([]);
  });

  it('open one submenu at a time, and a click on the open row closes it', () => {
    const labels = (tree: any) => find(tree, (el) => el.props?.role === 'menu').map((m) => m.props['aria-label']);
    expect(labels(openRow(0))).toEqual(['Look']);
    expect(labels(openRow(1))).toEqual(['Mode']);
    expect(labels(openRow(2))).toEqual(['Color Theme']);
    expect(labels(openRow(2))).toEqual([]);
  });
});

describe('Look submenu', () => {
  it('lists the two looks with only the current one checked', () => {
    state.appLook = 'flat';
    expect(radios(openRow(0)).map((r) => [text(r), r.props['aria-checked']])).toEqual([['OpenMarket', false], ['Flat', true]]);
  });

  it.each([['OpenMarket', 'openmarket'], ['Flat', 'flat']])('picking %s calls setAppLook and closes the menu', (label, id) => {
    radios(openRow(0)).find((r) => text(r) === label).props.onClick();
    expect(setLook).toHaveBeenCalledExactlyOnceWith(id);
    expect(close).toHaveBeenCalledExactlyOnceWith(true);
  });
});

describe('Mode submenu', () => {
  it('lists the four modes with only the current one checked', () => {
    expect(radios(openRow(1)).map((r) => [text(r), r.props['aria-checked']])).toEqual([['Dark', false], ['Gray', false], ['Light', false], ['Cream', true]]);
  });

  it.each([['Dark', 'dark'], ['Gray', 'gray'], ['Light', 'light'], ['Cream', 'cream']])('picking %s calls setMode and closes the menu', (label, id) => {
    radios(openRow(1)).find((r) => text(r) === label).props.onClick();
    expect(setMode).toHaveBeenCalledExactlyOnceWith(id);
    expect(close).toHaveBeenCalledExactlyOnceWith(true);
  });
});

describe('Color Theme submenu', () => {
  it('lists Shuffle colors, THEMES and the eight palettes in order, the current one checked', () => {
    const tree = openRow(2);
    const [menu] = find(tree, (el) => el.props?.role === 'menu');
    expect(find(menu, (el) => el.props?.role === 'menuitem').map(text)).toEqual(['Shuffle colors']);
    expect(find(menu, (el) => el.props?.className === 'profile-heading').map(text)).toEqual(['Themes']);
    expect(radios(tree).map((r) => [text(r).toLowerCase(), r.props['aria-checked']])).toEqual(PALETTE_IDS.map((id) => [id, id === 'terracotta']));
  });

  it.each(['dark', 'cream'] as const)('draws each palette\'s up and down colours for %s', (mode) => {
    state.mode = mode;
    const dots = radios(openRow(2)).map((r) => find(r, (el) => el.props?.style?.background).map((d) => d.props.style.background));
    expect(dots).toEqual(PALETTE_IDS.map((id) => [CHART_PALETTES[id][mode].up, CHART_PALETTES[id][mode].down]));
  });

  it.each(PALETTE_IDS)('picking %s calls setPalette and closes the menu', (id) => {
    radios(openRow(2))[PALETTE_IDS.indexOf(id)].props.onClick();
    expect(setPalette).toHaveBeenCalledExactlyOnceWith(id);
    expect(close).toHaveBeenCalledExactlyOnceWith(true);
  });

  it('Shuffle colors applies another palette from the random source and keeps the menu open', () => {
    const tree = openRow(2, () => 0);
    find(tree, (el) => el.props?.role === 'menuitem')[0].props.onClick();
    expect(setPalette).toHaveBeenCalledExactlyOnceWith('volt');
    expect(close).not.toHaveBeenCalled();
  });
});

describe('shufflePalette', () => {
  it.each(PALETTE_IDS)('from %s reaches each of the seven others and never itself', (current) => {
    const others = PALETTE_IDS.filter((id) => id !== current);
    const picks = others.map((_, i) => shufflePalette(current, () => (i + 0.5) / others.length));
    expect(picks).toEqual(others);
    expect(shufflePalette(current, () => 0)).toBe(others[0]);
    expect(shufflePalette(current, () => 0.999999)).toBe(others[others.length - 1]);
  });
});

describe('Escape', () => {
  const press = (tree: any, key: string) => {
    const ev = { key, preventDefault: vi.fn(), stopPropagation: vi.fn() };
    tree.props.onKeyDown(ev);
    return ev;
  };

  it('closes only the open submenu, returns focus to its row and stops there', () => {
    const tree = openRow(2);
    // Hand the row its element, as React would.
    const focus = vi.fn();
    const row = rows(tree)[2];
    (row.props.ref ?? (row as any).ref)({ focus });
    const ev = press(tree, 'Escape');
    expect(ev.stopPropagation).toHaveBeenCalledOnce();
    expect(focus).toHaveBeenCalledOnce();
    expect(openSubmenu).toBeNull();
  });

  it('is left to the menu when no submenu is open', () => {
    const ev = press(render(), 'Escape');
    expect(ev.stopPropagation).not.toHaveBeenCalled();
    expect(ev.preventDefault).not.toHaveBeenCalled();
  });
});
