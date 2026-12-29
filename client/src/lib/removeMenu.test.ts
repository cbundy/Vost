import { describe, expect, it, vi } from 'vitest';
import { performRemove, removeCounts, removeItems, type RemoveActions, type RemoveTargets } from './removeMenu';

const targets = (over: Partial<RemoveTargets> = {}): RemoveTargets => ({ drawingCount: 2, indicatorIds: ['sma', 'rsi', 'vol'], subPaneIds: ['rsi', 'gone'], ...over });

describe('removeCounts', () => {
  it('splits indicators by the pane registry: an id that is not in it is on-chart', () => {
    expect(removeCounts(targets())).toEqual({ tools: 2, indicators: 3, onChart: 2, offChart: 1 });
  });
  it('reads a one-shot iterable of pane ids once for both halves', () => {
    const panes = new Map([['rsi', 1]]);
    expect(removeCounts(targets({ subPaneIds: panes.keys() }))).toMatchObject({ onChart: 2, offChart: 1 });
  });
});

describe('removeItems', () => {
  const labels = (n: number) => removeItems({ tools: n, indicators: n, onChart: n, offChart: n }).map((i) => i.label);

  it('names the counts, singular only for one', () => {
    expect(labels(0)).toEqual(['Remove 0 Tools', 'Remove 0 Indicators', 'Remove 0 On-chart Indicators', 'Remove 0 Off-chart Indicators', 'Remove All']);
    expect(labels(1)).toEqual(['Remove 1 Tool', 'Remove 1 Indicator', 'Remove 1 On-chart Indicator', 'Remove 1 Off-chart Indicator', 'Remove All']);
    expect(labels(2)).toEqual(['Remove 2 Tools', 'Remove 2 Indicators', 'Remove 2 On-chart Indicators', 'Remove 2 Off-chart Indicators', 'Remove All']);
  });

  it('disables exactly the items with nothing to remove', () => {
    const disabled = (tools: number, onChart: number, offChart: number) =>
      removeItems({ tools, indicators: onChart + offChart, onChart, offChart }).map((i) => i.disabled);
    expect(disabled(0, 0, 0)).toEqual([true, true, true, true, true]);
    expect(disabled(1, 0, 0)).toEqual([false, true, true, true, false]);
    expect(disabled(0, 1, 0)).toEqual([true, false, false, true, false]);
    expect(disabled(0, 0, 1)).toEqual([true, false, true, false, false]);
  });
});

describe('performRemove', () => {
  const actions = (answer = true) => ({
    confirm: vi.fn<RemoveActions['confirm']>(() => answer),
    removeDrawings: vi.fn<RemoveActions['removeDrawings']>(),
    removeIndicators: vi.fn<RemoveActions['removeIndicators']>(),
  });

  it("leaves Tools to the drawings' own confirm", () => {
    const a = actions();
    performRemove('tools', targets(), a);
    expect(a.confirm).not.toHaveBeenCalled();
    expect(a.removeDrawings.mock.calls).toEqual([[]]);
    expect(a.removeIndicators).not.toHaveBeenCalled();
  });

  it.each([
    ['indicators', ['sma', 'rsi', 'vol'], '3 indicators'],
    ['onChart', ['sma', 'vol'], '2 indicators'],
    ['offChart', ['rsi'], '1 indicator'],
  ] as const)('%s asks once, naming the count, and removes only those', (kind, ids, what) => {
    const a = actions();
    performRemove(kind, targets(), a);
    expect(a.confirm.mock.calls).toEqual([[`Remove ${what} from this chart?`]]);
    expect(a.removeIndicators.mock.calls).toEqual([[ids]]);
    expect(a.removeDrawings).not.toHaveBeenCalled();
  });

  it('Remove All asks once for drawings and indicators and tells the drawings not to ask again', () => {
    const a = actions();
    performRemove('all', targets(), a);
    expect(a.confirm.mock.calls).toEqual([['Remove 2 drawings and 3 indicators from this chart?']]);
    expect(a.removeDrawings.mock.calls).toEqual([[{ confirm: false }]]);
    expect(a.removeIndicators.mock.calls).toEqual([[['sma', 'rsi', 'vol']]]);
  });

  it('a refused confirm removes nothing', () => {
    const a = actions(false);
    performRemove('all', targets(), a);
    performRemove('indicators', targets(), a);
    expect(a.confirm).toHaveBeenCalledTimes(2);
    expect(a.removeDrawings).not.toHaveBeenCalled();
    expect(a.removeIndicators).not.toHaveBeenCalled();
  });

  it('does not ask with nothing to remove', () => {
    const a = actions();
    performRemove('offChart', targets({ subPaneIds: [] }), a);
    performRemove('all', targets({ drawingCount: 0, indicatorIds: [] }), a);
    expect(a.confirm).not.toHaveBeenCalled();
  });
});
