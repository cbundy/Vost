import { describe, expect, it } from 'vitest';
import { ChartModel, type Series } from './model/chartModel';
import { bar, bars, points, HOUR, T0 } from './model/testData';
import type { SeriesKind } from './model/types';
import { areaInput, barInput, baselineInput, candleInput, histogramInput, lastValue, lineInput } from './seriesViews';

const ENV = { barSpacing: 6, dpr: 1, paneHeight: 300 };

function view(kind: SeriesKind, data: readonly { time: number }[], options: object = {}) {
  const model = new ChartModel();
  model.resize({ width: 600, height: 300 });
  const series: Series = model.addSeries({ kind }, options);
  series.setData(data as never);
  const x = (i: number) => model.timeScale().logicalToCoordinate(i)!;
  const y = (price: number) => series.priceToCoordinate(price)!;
  return { model, series, x, y };
}

describe('series views', () => {
  it('puts candles and bars through both scales, with their own colours', () => {
    const data = [bar(0), { ...bar(1), color: '#111111', borderColor: '#222222', wickColor: '#333333' }, { ...bar(2), open: 200 }];
    const { model, series, x, y } = view('Candlestick', data, { upColor: '#0f0' });
    const { bars: drawn, upColor } = candleInput(model, series, ENV);
    expect(upColor).toBe('#0f0');
    expect(drawn[0]).toMatchObject({ x: x(0), openY: y(99), highY: y(102), lowY: y(97), closeY: y(100), up: true });
    expect(drawn[1]).toMatchObject({ color: '#111111', borderColor: '#222222', wickColor: '#333333' });
    expect(drawn[2].up).toBe(false);
    expect(barInput(model, series, ENV).bars[1]).toMatchObject({ x: x(1), closeY: y(101), color: '#111111' });
  });

  it('keeps one bar beyond each side of the view', () => {
    const { model, series } = view('Candlestick', bars(100));
    model.timeScale().setVisibleLogicalRange({ from: 20, to: 39 });
    const drawn = candleInput(model, series, ENV).bars;
    expect(drawn).toHaveLength(22);
  });

  it('joins a line across whitespace and colours it by point', () => {
    const data: { time: number }[] = [{ time: T0, value: 1 } as { time: number }, { time: T0 + HOUR }, { time: T0 + 2 * HOUR, value: 3, color: '#f00', lineColor: '#00f' } as { time: number }];
    const { model, series, x, y } = view('Line', data);
    expect(lineInput(model, series, ENV).points).toEqual([
      { x: x(0), y: y(1), color: undefined },
      { x: x(2), y: y(3), color: '#f00' },
    ]);
    expect(areaInput(model, series, ENV).points[1].color).toBe('#00f');
  });

  it('gives a histogram one point per bar slot, with whitespace and per bar colours', () => {
    const { model, series, x, y } = view('Histogram', [{ time: T0, value: 4, color: '#f00' } as { time: number }, { time: T0 + HOUR }, { time: T0 + 2 * HOUR, value: 6 } as { time: number }], {
      color: '#0f0',
      base: 2,
    });
    const input = histogramInput(model, series, ENV);
    const slot = (i: number) => input.points.find((p) => p.x === x(i));
    expect(slot(0)).toMatchObject({ y: y(4), color: '#f00' });
    expect(slot(1)).toMatchObject({ y: null });
    expect(slot(2)).toMatchObject({ y: y(6), color: undefined });
    expect(input.baseY).toBe(y(2));
    expect(input.color).toBe('#0f0');
  });

  it('puts a baseline’s base on the price scale', () => {
    const { model, series, y } = view('Baseline', points([1, 2, 3]), { baseValue: { price: 2 } });
    expect(baselineInput(model, series, ENV).baseY).toBe(y(2));
  });

  it('takes the last value of the series, or of the view', () => {
    const { model, series, y } = view('Candlestick', bars(100), { upColor: '#0f0' });
    model.timeScale().setVisibleLogicalRange({ from: 20, to: 39 });
    expect(lastValue(model, series, true)).toMatchObject({ price: 199, color: '#0f0', text: '199.00' });
    expect(lastValue(model, series, false)).toMatchObject({ price: 139, y: y(139) });
    series.applyOptions({ priceLineColor: '#abc' } as never);
    expect(lastValue(model, series, false)!.color).toBe('#abc');
    series.applyOptions({ visible: false });
    expect(lastValue(model, series, false)).toBeNull();
  });
});
