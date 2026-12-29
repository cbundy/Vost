import { describe, expect, it } from 'vitest';
import { drawnSignature } from './drawnIndicators';
import type { IndicatorSpec } from './indicatorCompute';
import { indicatorDrawn } from './indicatorSettings';

const sma: IndicatorSpec = { id: 'a', kind: 'sma', params: { length: 20 }, color: '#fff', visible: true };
const pine: IndicatorSpec = { id: 'p', kind: 'pine', params: {}, color: '#0ff', visible: true, source: 'plot(close)', inputs: {} };
const on = (list: IndicatorSpec[], timeframe: string) => drawnSignature(list.filter((i) => indicatorDrawn(i, timeframe)));

describe('drawnSignature', () => {
  it('is the same on another timeframe that draws the same set', () => {
    const list = [{ ...sma, showOn: ['1h' as const, '1d' as const] }, pine];
    expect(on(list, '1h')).toBe(on(list, '1d'));
  });

  it('changes when a visibility rule changes what is drawn', () => {
    const list = [{ ...sma, showOn: ['1d' as const] }, pine];
    expect(on(list, '1h')).not.toBe(on(list, '1d'));
  });

  it('changes on add, remove, reorder, restyle, hide and every input of what is drawn', () => {
    const base = on([sma, pine], '1d');
    for (const list of [
      [sma],
      [sma, pine, { ...sma, id: 'b' }],
      [pine, sma],
      [{ ...sma, params: { length: 21 } }, pine],
      [{ ...sma, color: '#000' }, pine],
      [{ ...sma, style: { precision: 3 } }, pine],
      [{ ...sma, visible: false }, pine],
      [sma, { ...pine, source: 'plot(open)' }],
      [sma, { ...pine, inputs: { Len: 3 } }],
      [sma, { ...pine, calculation: { timeframe: '1h' } }],
    ]) {
      expect(on(list as IndicatorSpec[], '1d')).not.toBe(base);
    }
  });

  it("ignores the editor's unapplied text", () => {
    expect(on([{ ...pine, draft: 'plot(high)' }], '1d')).toBe(on([pine], '1d'));
  });
});
