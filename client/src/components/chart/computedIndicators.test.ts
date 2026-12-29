import { describe, expect, it, vi } from 'vitest';
import type { IndicatorSpec } from '../../lib/indicatorCompute';
import { styledBuiltin } from '../../lib/plotStyle';
import { setPalette, volumeDownColor, volumeUpColor } from '../../lib/theme';
import { NO_OPTIONS_INPUTS } from '../options/optionsInputs';
import { candleTimes, computedIndicator, styledIndicator } from './computedIndicators';

vi.mock(import('../../lib/plotStyle'), { spy: true });

const candles = [1, 2, 3, 4].map((t) => ({ time: t * 60, open: 1, high: 2, low: 0, close: t, volume: 1 }));
const spec: IndicatorSpec = { id: 'a', kind: 'sma', params: { length: 2 }, color: '#fff', visible: true };

describe('computedIndicator', () => {
  it('computes once per indicator and set of bars', () => {
    const first = computedIndicator(spec, candles);
    expect(first[0].data.map((p) => p.value)).toEqual([1.5, 2.5, 3.5]);
    expect(computedIndicator(spec, candles)).toBe(first);
  });
  it('computes again for new bars or a changed indicator', () => {
    const first = computedIndicator(spec, candles);
    expect(computedIndicator(spec, candles.slice(0, 3))[0].data).toHaveLength(2);
    expect(computedIndicator({ ...spec, params: { length: 3 } }, candles)).not.toBe(first);
  });
  it('gives the volume bars new colours after a palette change', () => {
    const volume: IndicatorSpec = { id: 'v', kind: 'volume', params: {} as IndicatorSpec['params'], color: '#fff', visible: true };
    const bars = [{ time: 60, open: 1, high: 2, low: 0, close: 2, volume: 1 }, { time: 120, open: 2, high: 2, low: 0, close: 1, volume: 1 }];
    const painted = () => computedIndicator(volume, bars)[0].data.map((p) => p.color);
    expect(painted()).toEqual([volumeUpColor(), volumeDownColor()]);
    const before = painted();
    setPalette('volt');
    try {
      expect(painted()).toEqual([volumeUpColor(), volumeDownColor()]);
      expect(painted()[0]).not.toBe(before[0]);
      expect(painted()[1]).not.toBe(before[1]);
    } finally {
      setPalette('terracotta');
    }
  });
});

describe('computedIndicator with options inputs', () => {
  const exposure: IndicatorSpec = { id: 'e', kind: 'exposure-history', params: {}, color: '#fff', visible: true };
  const rsi: IndicatorSpec = { id: 'r', kind: 'rsi', params: { length: 2 }, color: '#fff', visible: true };
  const inputs = (total: number) => ({ ...NO_OPTIONS_INPUTS, optionsRows: [{ time: 60, spot: 1, total, above: 0, below: 0, strikes: [], atmIv: null, rr25: null }] });

  it('computes an Exposure History again for new rows, and nothing else', () => {
    const first = inputs(1);
    const before = computedIndicator(exposure, candles, first);
    const other = computedIndicator(rsi, candles, first);
    expect(computedIndicator(exposure, candles, first)).toBe(before);
    const after = computedIndicator(exposure, candles, inputs(2));
    expect(after).not.toBe(before);
    expect(after[0].data[0].value).toBe(2);
    expect(computedIndicator(rsi, candles, inputs(2))).toBe(other);
  });
});

describe('computedIndicator with the volatility history kinds', () => {
  it.each(['implied-volatility', 'risk-reversal-skew'] as const)('computes %s again for new rows', (kind) => {
    const spec: IndicatorSpec = { id: kind, kind, params: {}, color: '#fff', visible: true };
    const inputs = (figure: number) => ({ ...NO_OPTIONS_INPUTS, optionsRows: [{ time: 60, spot: 1, total: 0, above: 0, below: 0, strikes: [], atmIv: figure, rr25: figure }] });
    const first = inputs(0.5);
    const before = computedIndicator(spec, candles, first);
    expect(computedIndicator(spec, candles, first)).toBe(before);
    expect(computedIndicator(spec, candles, inputs(0.25))[0].data[0].value).toBe(25);
  });
});

describe('computedIndicator with both server-fed kinds', () => {
  const exposure: IndicatorSpec = { id: 'e2', kind: 'exposure-history', params: {}, color: '#fff', visible: true };
  const net: IndicatorSpec = { id: 'n', kind: 'net-flow', params: {}, color: '#fff', visible: true };
  const rows = [{ time: 60, spot: 1, total: 1, above: 0, below: 0, strikes: [], atmIv: null, rr25: null }];
  const flow = (amount: number) => ({ from: 0, to: 600_000, complete: true, contracts: [], minutes: [[60_000, amount, amount] as [number, number, number]], strikeMinutes: [] });

  it('computes each again for its own figures alone', () => {
    const first = { ...NO_OPTIONS_INPUTS, optionsRows: rows, flow: flow(5) };
    const lines = computedIndicator(exposure, candles, first);
    const line = computedIndicator(net, candles, first);
    expect(line[0].data[0].value).toBe(5);

    const newFlow = { ...first, flow: flow(7) };
    expect(computedIndicator(exposure, candles, newFlow)).toBe(lines);
    const after = computedIndicator(net, candles, newFlow);
    expect(after).not.toBe(line);
    expect(after[0].data[0].value).toBe(7);

    const newRows = { ...newFlow, optionsRows: [{ ...rows[0], total: 2 }] };
    expect(computedIndicator(net, candles, newRows)).toBe(after);
    expect(computedIndicator(exposure, candles, newRows)).not.toBe(lines);
  });
});

describe('candleTimes', () => {
  it('lists the times once per set of bars', () => {
    expect(candleTimes(candles)).toEqual([60, 120, 180, 240]);
    expect(candleTimes(candles)).toBe(candleTimes(candles));
    expect(candleTimes(candles.slice())).not.toBe(candleTimes(candles));
  });
});

describe('styledIndicator', () => {
  const bars = Array.from({ length: 30 }, (_, i) => ({ time: (i + 1) * 60, open: 1, high: 2, low: 0, close: i % 5, volume: i }));
  const bb: IndicatorSpec = { id: 'b', kind: 'bb', params: { length: 5, mult: 2 }, color: '#0ff', visible: true };

  it('styles each series once per indicator and set of bars', () => {
    vi.mocked(styledBuiltin).mockClear();
    const first = styledIndicator(bb, bars);
    expect(first).toHaveLength(3);
    for (let i = 0; i < first.length; i++) expect(styledIndicator(bb, bars)).toBe(first);
    expect(styledBuiltin).toHaveBeenCalledTimes(3);
  });
  it('styles again for new bars or a changed indicator', () => {
    const first = styledIndicator(bb, bars);
    expect(styledIndicator(bb, bars.slice())).not.toBe(first);
    expect(styledIndicator({ ...bb, style: { plots: {} } }, bars)).not.toBe(first);
  });
  it('styles the volume bars again after a palette change', () => {
    const volume: IndicatorSpec = { id: 'v', kind: 'volume', params: {} as IndicatorSpec['params'], color: '#fff', visible: true };
    const painted = () => styledIndicator(volume, bars)[0].st.data.map((p) => ('color' in p ? p.color : undefined));
    const before = painted();
    setPalette('volt');
    try {
      expect(painted()).toContain(volumeUpColor());
      expect(painted()).toContain(volumeDownColor());
      expect(painted()).not.toEqual(before);
    } finally {
      setPalette('terracotta');
    }
  });
  it('lists the bar times once for every styled indicator on the same bars', () => {
    const fresh = bars.slice();
    const styled = (id: string): IndicatorSpec => ({ ...bb, id, style: { plots: { upper: { plotType: 'linebr' } } } });
    const specs = [styled('x'), styled('y')];
    for (const spec of specs) computedIndicator(spec, fresh); // computing walks the bars too: not what is counted
    const listed = vi.spyOn(fresh, 'map');
    for (const spec of specs) styledIndicator(spec, fresh);
    candleTimes(fresh);
    expect(listed.mock.calls.length).toBe(1);
  });
  it('gives the data styledBuiltin gives for a line with breaks and a faded histogram', () => {
    const sma: IndicatorSpec = { id: 's', kind: 'sma', params: { length: 3 }, color: '#f00', visible: true, style: { plots: { sma_SMA: { plotType: 'linebr' } } } };
    const vol: IndicatorSpec = { id: 'v', kind: 'volume', params: {}, color: '#888', visible: true, style: { plots: { volume: { opacity: 40 } } } };
    for (const spec of [sma, vol]) {
      const computed = computedIndicator(spec, bars);
      expect(spec.style!.plots![computed[0].key]).toBeDefined();
      expect(styledIndicator(spec, bars)).toEqual(computed.map((cs) => ({ cs, st: styledBuiltin(cs, spec.style, bars.map((c) => c.time)) })));
    }
    expect(styledIndicator(sma, bars)[0].st.data).toHaveLength(bars.length);
    expect(styledIndicator(vol, bars)[0].st.data[0]).not.toEqual(computedIndicator(vol, bars)[0].data[0]);
  });
});
