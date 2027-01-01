import { describe, expect, it, vi } from 'vitest';

const setAppLook = vi.fn();
const setMode = vi.fn();
const setPalette = vi.fn();
const setHistoryLoading = vi.fn();
const setBarCountdown = vi.fn();
const setHighLowLabels = vi.fn();
const setPineHigherBars = vi.fn();
const setDrawByHoldingIntro = vi.fn();
const setJobPlace = vi.fn();
const state: Record<string, unknown> = {
  appLook: 'flat', setAppLook,
  mode: 'light', setMode,
  palette: 'seoul', setPalette,
  historyLoading: 'all', setHistoryLoading, barCountdown: true, setBarCountdown,
  highLowLabels: false, setHighLowLabels, drawByHoldingIntro: true, setDrawByHoldingIntro, pineHigherBars: 'finished', setPineHigherBars,
  jobPlace: 'server', setJobPlace,
};
vi.mock('../state/store', () => ({ useStore: (sel: (s: typeof state) => unknown) => sel(state) }));
// The suite runs in node: components are called as functions, so their state hook gets a plain stand-in that
// records what it is asked to become.
const asked: unknown[] = [];
vi.mock('react', async (orig) => ({
  ...(await orig<typeof import('react')>()),
  useState: (init: unknown) => [typeof init === 'function' ? (init as () => unknown)() : init, (v: unknown) => asked.push(v)],
}));
vi.mock('../lib/benchmark', () => ({ loadBenchmark: () => null }));
vi.mock('../lib/useDialogKeys', () => ({ useTopKeydown: vi.fn() }));

import { PALETTE_IDS } from '../../../shared/themes.ts';
import { CHART_PALETTES } from '../lib/chartPalettes';
import { PROVIDER_GITHUB_URL } from '../lib/constants';
import { MANUAL_URL } from '../lib/helpKey';
import { BenchmarkSection } from './BenchmarkSection';
import { SettingsDialog, SETTINGS_PAGES } from './SettingsDialog';
import { AppearancePage } from './settings/AppearancePage';
import { BackupPage } from './settings/BackupPage';
import { ChartsPage } from './settings/ChartsPage';
import { PerformancePage } from './settings/PerformancePage';
import { ShortcutsPage } from './settings/ShortcutsPage';

/** Every element of a React tree that satisfies `pick`. */
function find(node: any, pick: (el: any) => boolean, out: any[] = []): any[] {
  if (node == null || typeof node !== 'object') return out;
  if (Array.isArray(node)) { node.forEach((n) => find(n, pick, out)); return out; }
  if (pick(node)) out.push(node);
  find(node.props?.children, pick, out);
  find(node.props?.art, pick, out);
  return out;
}

/** The tree with each element of a local component (one whose name is in `names`) replaced by what it renders. */
function expand(node: any, names: string[]): any {
  if (node == null || typeof node !== 'object') return node;
  if (Array.isArray(node)) return node.map((n) => expand(n, names));
  if (typeof node.type === 'function' && names.includes(node.type.name)) return expand(node.type(node.props), names);
  return { ...node, props: { ...node.props, children: expand(node.props?.children, names), art: expand(node.props?.art, names) } };
}

const text = (node: any): string =>
  typeof node === 'string' ? node : Array.isArray(node) ? node.map(text).join('') : node?.props ? text(node.props.children) : '';
const inputs = (tree: any, name: string) => find(tree, (el) => el.type === 'input' && el.props.name === name);
const picked = (tree: any, name: string) => inputs(tree, name).map((r) => [r.props.value, r.props.checked]);

describe('SettingsDialog shell', () => {
  const open = (initialPage?: 'appearance' | 'charts' | 'shortcuts' | 'performance' | 'backup') => SettingsDialog({ onClose: () => {}, initialPage });
  const PAGES = [AppearancePage, ChartsPage, ShortcutsPage, PerformancePage, BackupPage];
  const shown = (tree: any) => find(tree, (el) => PAGES.includes(el.type)).map((el) => el.type.name);
  const navItems = (tree: any) => find(tree, (el) => el.props?.className === 'settings-nav-item');

  it('lists the App pages and the Help links, and nothing about an account', () => {
    expect(SETTINGS_PAGES.map((e) => [e.group, e.id, e.label])).toEqual([
      ['App', 'appearance', 'Appearance'],
      ['App', 'charts', 'Charts'],
      ['App', 'shortcuts', 'Keyboard shortcuts'],
      ['App', 'performance', 'Performance'],
      ['App', 'backup', 'Backup'],
      ['Help', 'manual', 'Manual'],
      ['Help', 'releases', 'Release notes'],
    ]);
  });

  it('opens the manual and the release notes in a new tab', () => {
    const links = navItems(open()).filter((el) => el.type === 'a');
    expect(links.map((a) => [text(a), a.props.href, a.props.target])).toEqual([
      ['Manual', MANUAL_URL, '_blank'],
      ['Release notes', `${PROVIDER_GITHUB_URL}/releases`, '_blank'],
    ]);
  });

  it('is a modal dialog named Settings with a close button', () => {
    const onClose = vi.fn();
    const tree = SettingsDialog({ onClose });
    const [dialog] = find(tree, (el) => el.props?.role === 'dialog');
    expect([dialog.props['aria-label'], dialog.props['aria-modal']]).toEqual(['Settings', 'true']);
    const [close] = find(tree, (el) => el.props?.title === 'Close (Esc)');
    close.props.onClick();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('closes on a press on the overlay but not inside the dialog', () => {
    const onClose = vi.fn();
    const tree: any = SettingsDialog({ onClose });
    const overlay = {};
    tree.props.onMouseDown({ target: {}, currentTarget: overlay });
    expect(onClose).not.toHaveBeenCalled();
    tree.props.onMouseDown({ target: overlay, currentTarget: overlay });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('opens on Appearance', () => {
    expect(shown(open())).toEqual(['AppearancePage']);
  });

  it.each([
    ['charts', 'ChartsPage', 'Charts'],
    ['shortcuts', 'ShortcutsPage', 'Keyboard shortcuts'],
    ['performance', 'PerformancePage', 'Performance'],
    ['backup', 'BackupPage', 'Backup'],
  ] as const)('shows the %s page, marked as current, when asked for it first', (id, component, label) => {
    const tree = open(id);
    expect(shown(tree)).toEqual([component]);
    expect(find(tree, (el) => el.type === 'h2').map(text)).toEqual([label]);
    expect(navItems(tree).filter((el) => el.props['aria-current'] === 'page').map(text)).toEqual([label]);
  });

  it('asks for a page when its nav item is pressed, keeping Performance once opened', () => {
    const items = navItems(open()).filter((el) => el.type === 'button');
    for (const [item, id] of [[items[1], 'charts'], [items[2], 'shortcuts'], [items[0], 'appearance'], [items[4], 'backup']] as const) {
      asked.length = 0;
      item.props.onClick();
      expect(asked).toEqual([id]);
    }
    asked.length = 0;
    items[3].props.onClick();
    expect(asked).toEqual(['performance', true]);
  });
});

describe('Settings > Appearance', () => {
  const tree = expand(AppearancePage(), ['Tile', 'Candles']);

  it('offers the two looks above the modes, with the stored one checked', () => {
    expect(picked(tree, 'look')).toEqual([['openmarket', false], ['flat', true]]);
    expect(find(tree, (el) => el.type === 'h3').map(text)).toEqual(['Look', 'Mode', 'Chart colors']);
  });

  it.each(['openmarket', 'flat'])('calls the store setAppLook with %s when it is ticked', (id) => {
    inputs(tree, 'look').find((r) => r.props.value === id).props.onChange();
    expect(setAppLook).toHaveBeenLastCalledWith(id);
  });

  it('offers the four modes and no Classic, with the stored mode checked', () => {
    expect(picked(tree, 'mode')).toEqual([['dark', false], ['gray', false], ['light', true], ['cream', false]]);
  });

  it.each(['dark', 'gray', 'light', 'cream'])('calls the store setMode with %s when it is ticked', (id) => {
    inputs(tree, 'mode').find((r) => r.props.value === id).props.onChange();
    expect(setMode).toHaveBeenLastCalledWith(id);
  });

  it('offers the eight chart palettes by name, with the stored one checked', () => {
    expect(picked(tree, 'palette')).toEqual(PALETTE_IDS.map((id) => [id, id === 'seoul']));
  });

  it.each(PALETTE_IDS)('calls the store setPalette with %s when it is ticked', (id) => {
    inputs(tree, 'palette').find((r) => r.props.value === id).props.onChange();
    expect(setPalette).toHaveBeenLastCalledWith(id);
  });

  it('draws each palette tile in its colours for the stored mode', () => {
    const tiles = find(tree, (el) => el.type === 'label' && find(el, (c) => c.type === 'input' && c.props.name === 'palette').length > 0);
    expect(tiles).toHaveLength(PALETTE_IDS.length);
    tiles.forEach((tile, i) => {
      const fills = find(tile, (el) => el.type === 'rect').map((el) => el.props.fill);
      const { up, down } = CHART_PALETTES[PALETTE_IDS[i]].light;
      expect(fills).toHaveLength(8);
      expect(new Set(fills)).toEqual(new Set([up, down]));
    });
  });
});

describe('Settings > Charts', () => {
  const tree = ChartsPage();
  const boxes = find(tree, (el) => el.type === 'input' && el.props.type === 'checkbox');

  it('shows the stored values', () => {
    expect(picked(tree, 'historyLoading')).toEqual([['scroll', false], ['all', true]]);
    expect(picked(tree, 'pineHigherBars')).toEqual([['forming', false], ['finished', true]]);
    expect(boxes.map((b) => b.props.checked)).toEqual([true, false, true]);
  });

  it('has the switch that stops the Draw by holding box opening at start', () => {
    expect(text(tree)).toContain('Show Draw by holding at startOpens the Draw by holding box each time Vost opens.');
    boxes[2].props.onChange({ target: { checked: false } });
    expect(setDrawByHoldingIntro).toHaveBeenLastCalledWith(false);
  });

  it('saves each choice through its setter', () => {
    inputs(tree, 'historyLoading')[0].props.onChange();
    expect(setHistoryLoading).toHaveBeenLastCalledWith('scroll');
    inputs(tree, 'pineHigherBars')[0].props.onChange();
    expect(setPineHigherBars).toHaveBeenLastCalledWith('forming');
    boxes[0].props.onChange({ target: { checked: false } });
    expect(setBarCountdown).toHaveBeenLastCalledWith(false);
    boxes[1].props.onChange({ target: { checked: true } });
    expect(setHighLowLabels).toHaveBeenLastCalledWith(true);
  });
});

describe('Settings > Performance', () => {
  const tree = PerformancePage();

  it('shows the stored job place and saves a new one', () => {
    expect(picked(tree, 'jobPlace')).toEqual([['browser', false], ['server', true], ['auto', false]]);
    inputs(tree, 'jobPlace')[2].props.onChange();
    expect(setJobPlace).toHaveBeenLastCalledWith('auto');
  });

  it('asks for the benchmark before Auto can choose, and holds the benchmark', () => {
    expect(text(tree)).toContain('Run the benchmark to let Auto choose');
    expect(find(tree, (el) => el.type === BenchmarkSection)).toHaveLength(1);
    expect(find(tree, (el) => el.type === 'h3').map(text)).toEqual(['Heavy jobs']);
  });
});
