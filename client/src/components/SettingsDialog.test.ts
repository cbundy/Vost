import { describe, expect, it, vi } from 'vitest';

const setTheme = vi.fn();
const state: Record<string, unknown> = {
  theme: 'classic', setTheme,
  historyLoading: 'scroll', setHistoryLoading: vi.fn(), barCountdown: false, setBarCountdown: vi.fn(),
  highLowLabels: false, setHighLowLabels: vi.fn(), pineHigherBars: 'forming', setPineHigherBars: vi.fn(),
  jobPlace: 'browser', setJobPlace: vi.fn(),
};
vi.mock('../state/store', () => ({ useStore: (sel: (s: typeof state) => unknown) => sel(state) }));
// The suite runs in node: the dialog is called as a function, so its one hook gets a plain stand-in.
vi.mock('react', async (orig) => ({ ...(await orig<typeof import('react')>()), useState: (init: unknown) => [typeof init === 'function' ? (init as () => unknown)() : init, () => {}] }));
vi.mock('../lib/benchmark', () => ({ loadBenchmark: () => null }));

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
  const radios = find(tree, (el) => el.type === 'input' && el.props.name === 'theme');

  it('is the first section and offers Classic and OpenMarket, with Classic checked by default', () => {
    const titles = find(tree, (el) => el.props?.title && el.type?.name === 'Section').map((el) => el.props.title);
    expect(titles[0]).toBe('Appearance');
    expect(radios.map((r) => [r.props.value, r.props.checked])).toEqual([['classic', true], ['openmarket', false]]);
  });

  it('calls the store setTheme with openmarket when OpenMarket is ticked', () => {
    radios.find((r) => r.props.value === 'openmarket').props.onChange();
    expect(setTheme).toHaveBeenCalledWith('openmarket');
  });
});
