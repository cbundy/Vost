import { describe, expect, it } from 'vitest';
import { cloneIndicatorSpecs } from './copyIndicators';
import { defaultIndicator, type IndicatorSpec } from './indicatorCompute';

const source = (): IndicatorSpec[] => [
  { ...defaultIndicator('ema'), params: { length: 34 }, color: '#123456', visible: false, showOn: ['1h'], style: { plots: { ema: { color: '#654321' } } } },
  { ...defaultIndicator('pine'), source: 'indicator("x")\nplot(close)', draft: 'edited', inputs: { Length: 3 }, calculation: { timeframe: '1d' } },
];

describe('cloneIndicatorSpecs', () => {
  it('keeps every setting and gives each copy its own new id', () => {
    const specs = source();
    const first = cloneIndicatorSpecs(specs);
    const second = cloneIndicatorSpecs(specs);
    expect(first.map(({ id: _id, ...rest }) => rest)).toEqual(specs.map(({ id: _id, ...rest }) => rest));
    const ids = [...specs, ...first, ...second].map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('copies deeply: changing a copy does not touch the source', () => {
    const specs = source();
    const before = structuredClone(specs);
    const [ema, pine] = cloneIndicatorSpecs(specs);
    ema.params.length = 1;
    ema.showOn!.push('1d');
    ema.style!.plots!.ema.color = '#000000';
    pine.inputs!.Length = 9;
    pine.calculation!.timeframe = '1w';
    expect(specs).toEqual(before);
  });
});
