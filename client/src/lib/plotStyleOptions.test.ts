import { describe, expect, it } from 'vitest';
import { computeIndicator, defaultIndicator, type IndicatorSpec } from './indicatorCompute';
import type { PineSeriesDesc } from './pine/chartSeries';
import { plotRowsBuiltin, plotRowsPine, sanitizeIndicatorStyle, styledBuiltin, styledPine, type IndicatorStyle } from './plotStyle';
import { allPriceLines, breakColors, commonWidth, lineRows, nameTitle, resetLine, withPriceLines, withWidth } from './plotStyleOptions';
import { hideWeekendPoints, isWeekend } from './weekendGaps';
import type { Candle } from '../types';

const DAY = 86400;
/** 2024-01-01 is a Monday. */
const MONDAY = Date.UTC(2024, 0, 1) / 1000;
const candles: Candle[] = Array.from({ length: 60 }, (_, i) => ({ time: MONDAY + i * DAY, open: 100 + i, high: 103 + i, low: 98 + i, close: 101 + i, volume: 1000 + i }));
const times = candles.map((c) => c.time);
const spec = (kind: IndicatorSpec['kind']): IndicatorSpec => {
  const base = defaultIndicator(kind);
  // Short enough that the 60 bars here hold values.
  return { ...base, color: '#22d3ee', params: { ...base.params, ...('length' in base.params && { length: 3 }) } };
};
const styled = (kind: IndicatorSpec['kind'], style: IndicatorStyle | undefined) => computeIndicator(spec(kind), candles).map((cs) => styledBuiltin(cs, style, times));
const desc = (patch: Partial<PineSeriesDesc> = {}): PineSeriesDesc => ({
  key: '0_a', title: 'a', type: 'line', pane: 'price', color: '#ff0000', lineWidth: 1,
  data: candles.map((c) => ({ time: c.time, value: c.close })),
  ...patch,
});

describe('isWeekend', () => {
  it('is true from Saturday 00:00 to Sunday 23:59 UTC', () => {
    const saturday = MONDAY + 5 * DAY;
    expect([saturday - 1, saturday, saturday + 2 * DAY - 1, saturday + 2 * DAY].map(isWeekend)).toEqual([false, true, true, false]);
  });
});

describe('Hide weekends', () => {
  it('turns a built-in value on a Saturday or Sunday into whitespace and breaks the line before it', () => {
    const [st] = styled('ema', { hideWeekends: true });
    const on = st.data.filter((p) => isWeekend(p.time));
    expect(on.length).toBeGreaterThan(10);
    expect(on.every((p) => Object.keys(p).join() === 'time')).toBe(true);
    const broken = st.data.filter((p) => 'breakAfter' in p && p.breakAfter);
    // Every Friday with a later value: the last Friday of the data has nothing after it to join.
    expect(broken.length).toBeGreaterThan(6);
    expect(broken.every((p) => new Date(p.time * 1000).getUTCDay() === 5)).toBe(true);
  });

  it('keeps the histogram colours of the other bars', () => {
    const [plain] = styled('volume', undefined);
    const [st] = styled('volume', { hideWeekends: true });
    expect(st.data[5]).toEqual({ time: times[5] });
    expect(st.data[4]).toMatchObject(plain.data[4]);
  });

  it('leaves the newest value alone when only weekend bars follow it', () => {
    const data = [0, 1, 2, 3, 4, 5, 6].map((i) => ({ time: times[i], value: i }));
    expect(hideWeekendPoints(data).some((p) => p.breakAfter)).toBe(false);
  });

  it('turns a Pine value into a gap, keeping the break when the plot type drops whitespace', () => {
    for (const style of [{ hideWeekends: true }, { hideWeekends: true, plots: { '0_a': { plotType: 'line' } } }] as IndicatorStyle[]) {
      const { desc: out } = styledPine(desc(), style);
      expect(out.data.filter((p) => isWeekend(p.time) && p.value !== undefined)).toEqual([]);
      expect(out.data.find((p) => p.time === times[4])).toMatchObject({ value: 105, breakAfter: true });
    }
  });

  it('leaves a Pine hline and a bgcolor band as they are', () => {
    for (const d of [desc({ hline: true }), desc({ band: true, type: 'histogram' })]) expect(styledPine(d, { hideWeekends: true }).desc).toBe(d);
  });
});

describe('Smoothing effect', () => {
  it('curves line, line with breaks and area plots of a built-in, and no other type', () => {
    for (const [plotType, curved] of [['line', true], ['linebr', true], ['area', true], ['step', false], ['circles', false], ['histogram', false]] as const) {
      const [st] = styled('ema', { smoothing: 'smooth', plots: { ema_EMA: { plotType } } });
      expect([plotType, st.curved]).toEqual([plotType, curved]);
    }
    expect(styled('ema', { smoothing: 'smooth' })[0].curved).toBe(true);
    expect(styled('volume', { smoothing: 'smooth' })[0].curved).toBe(false);
    expect(styled('ema', undefined)[0].curved).toBe(false);
  });

  it('keeps the plain data of a built-in that is only smoothed', () => {
    const [cs] = computeIndicator(spec('ema'), candles);
    expect(styledBuiltin(cs, { smoothing: 'smooth' }, times).data).toBe(cs.data);
  });

  it('gives Pine lines and areas the curved line type, not steps, circles, histograms or hlines', () => {
    const type = (d: PineSeriesDesc) => styledPine(d, { smoothing: 'smooth' }).desc.lineType;
    expect([desc(), desc({ type: 'area', base: 0 })].map(type)).toEqual(['curved', 'curved']);
    expect([desc({ lineType: 'steps' }), desc({ pointsOnly: true }), desc({ type: 'histogram' }), desc({ hline: true })].map(type)).toEqual(['steps', undefined, undefined, undefined]);
  });
});

describe('Name label', () => {
  it('gives the name as the title only with the axis label on', () => {
    expect(nameTitle({ nameLabel: true }, true, 'EMA')).toEqual({ title: 'EMA' });
    expect(nameTitle({ nameLabel: true }, false, 'EMA')).toEqual({});
    expect(nameTitle(undefined, true, 'EMA')).toEqual({});
  });
});

describe('Width and Price line across plots', () => {
  const rows = plotRowsBuiltin(spec('bb'));
  const pine = plotRowsPine([desc(), desc({ key: '1_h', title: 'h', hline: true }), desc({ key: '2_v', title: 'v', type: 'histogram', lineWidth: 4 })]);

  it('writes the width into every line-drawn plot and shows it only when they agree', () => {
    expect(commonWidth(rows, { plots: { [rows[0].key]: { width: 3 } } })).toBeUndefined();
    const next = withWidth(undefined, rows, 3)!;
    expect(Object.values(next.plots!)).toEqual([{ width: 3 }, { width: 3 }, { width: 3 }]);
    expect(commonWidth(rows, next)).toBe(3);
    expect(lineRows(pine, undefined).map((r) => r.key)).toEqual(['0_a', '1_h']);
    expect(Object.keys(withWidth(undefined, pine, 2)!.plots!)).toEqual(['0_a', '1_h']);
    expect(commonWidth(plotRowsBuiltin(spec('volume')), undefined)).toBeUndefined();
  });

  it('Reset of the Line section clears smoothing and every width, and nothing else', () => {
    const style: IndicatorStyle = { smoothing: 'smooth', hideWeekends: true, plots: { a: { width: 4, color: '#ff0000' }, b: { width: 2 } } };
    expect(resetLine(style)).toEqual({ hideWeekends: true, plots: { a: { color: '#ff0000' } } });
    expect(resetLine({ smoothing: 'smooth' })).toBeUndefined();
  });

  it('switches the price line of every plottable row, checked only when all have it', () => {
    expect(allPriceLines(rows, { plots: { [rows[0].key]: { priceLine: true } } })).toBe(false);
    const on = withPriceLines(undefined, pine, true)!;
    expect(on.plots).toEqual({ '0_a': { priceLine: true }, '2_v': { priceLine: true } });
    expect(allPriceLines(pine, on)).toBe(true);
    expect(withPriceLines(on, pine, false)).toBeUndefined();
    expect(allPriceLines([], undefined)).toBe(false);
  });
});

describe('breakColors', () => {
  it('keeps the hue at no alpha for each series kind', () => {
    expect(breakColors('line', '#ff0000')).toEqual({ color: 'rgba(255,0,0,0)' });
    expect(Object.keys(breakColors('area', '#ff0000'))).toEqual(['lineColor', 'topColor', 'bottomColor']);
    expect(Object.values(breakColors('baseline', 'red'))).toEqual(Array(6).fill('transparent'));
  });
});

describe('the new style fields', () => {
  it('are kept with their valid values and dropped otherwise', () => {
    const good = { smoothing: 'smooth', hideWeekends: true, nameInLegend: false, nameLabel: true };
    expect(sanitizeIndicatorStyle(good)).toEqual(good);
    expect(sanitizeIndicatorStyle({ smoothing: 'x', hideWeekends: 1, nameInLegend: true, nameLabel: 'yes' })).toBeUndefined();
  });

  it('change nothing when absent', () => {
    for (const style of [undefined, { precision: 2 }]) {
      const [cs] = computeIndicator(spec('ema'), candles);
      expect(styledBuiltin(cs, style, times).data).toBe(cs.data);
      const d = desc();
      expect(styledPine(d, style).desc).toBe(d);
    }
  });
});
