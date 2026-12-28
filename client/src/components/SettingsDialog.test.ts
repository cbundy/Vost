import { describe, expect, it, vi } from 'vitest';

const setMode = vi.fn();
const setPalette = vi.fn();
const state: Record<string, unknown> = {
  mode: 'dark', setMode,
  palette: 'seoul', setPalette,
  historyLoading: 'scroll', setHistoryLoading: vi.fn(), barCountdown: false, setBarCountdown: vi.fn(),
  highLowLabels: false, setHighLowLabels: vi.fn(), pineHigherBars: 'forming', setPineHigherBars: vi.fn(),
  jobPlace: 'browser', setJobPlace: vi.fn(),
};
vi.mock('../state/store', () => ({ useStore: (sel: (s: typeof state) => unknown) => sel(state) }));
// The suite runs in node: the dialog is called as a function, so its one hook gets a plain stand-in.
vi.mock('react', async (orig) => ({ ...(await orig<typeof import('react')>()), useState: (init: unknown) => [typeof init === 'function' ? (init as () => unknown)() : init, () => {}] }));
vi.mock('../lib/benchmark', () => ({ loadBenchmark: () => null }));

import { PALETTE_IDS } from '../../../shared/themes.ts';
import { SettingsDialog } from './SettingsDialog';

/** Every element of a React tree that satisfies `pick`. */
function find(node: any, pick: (el: any) => boolean, out: any[] = []): any[] {
  if (node == null || typeof node !== 'object') return out;
  if (Array.isArray(node)) { node.forEach((n) => find(n, pick, out)); return out; }
  if (pick(node)) out.push(node);
  find(node.props?.children, pick, out);
  return out;
}

describe('SettingsDialog Appearance section', () => {
  const tree = SettingsDialog({ onClose: () => {} });
  const radios = find(tree, (el) => el.type === 'input' && el.props.name === 'mode');

  it('is the first section and offers the four modes and no Classic, with the stored mode checked', () => {
    const titles = find(tree, (el) => el.props?.title && el.type?.name === 'Section').map((el) => el.props.title);
    expect(titles[0]).toBe('Appearance');
    expect(radios.map((r) => [r.props.value, r.props.checked])).toEqual([['dark', true], ['gray', false], ['light', false], ['cream', false]]);
    expect(JSON.stringify(radios.map((r) => r.props.value))).not.toContain('classic');
  });

  it.each(['gray', 'light', 'cream'])('calls the store setMode with %s when it is ticked', (id) => {
    radios.find((r) => r.props.value === id).props.onChange();
    expect(setMode).toHaveBeenLastCalledWith(id);
  });

  const palettes = find(tree, (el) => el.type === 'input' && el.props.name === 'palette');

  it('offers the eight chart palettes by name, with the stored one checked', () => {
    expect(palettes.map((r) => [r.props.value, r.props.checked])).toEqual(PALETTE_IDS.map((id) => [id, id === 'seoul']));
  });

  it.each(PALETTE_IDS)('calls the store setPalette with %s when it is ticked', (id) => {
    palettes.find((r) => r.props.value === id).props.onChange();
    expect(setPalette).toHaveBeenLastCalledWith(id);
  });
});
