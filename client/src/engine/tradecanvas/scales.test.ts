// @vitest-environment happy-dom
import { PriceScaleMode, type UTCTimestamp } from 'lightweight-charts';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { LineSeries } from '../../lib/chartEngine';
import { coreOf, createTradeChart } from './chart';
import { setupTradeDom } from './testing/tradeDom';

let dom: ReturnType<typeof setupTradeDom>;
beforeAll(() => {
  dom = setupTradeDom();
});
afterAll(() => dom.restore());
afterEach(() => document.body.replaceChildren());

const at = (i: number) => (1_700_000_040 + i * 60) as UTCTimestamp;
const line = (value: (i: number) => number) => Array.from({ length: 100 }, (_, i) => ({ time: at(i), value: value(i) }));

async function mount(options: object = {}) {
  const element = document.createElement('div');
  document.body.appendChild(element);
  const chart = createTradeChart(element, options);
  const series = chart.addSeries(LineSeries);
  series.setData(line((i) => 100 + (i % 10)));
  const add = (given: object = {}, paneIndex = 0, value = (i: number) => 100 + (i % 10)) => {
    const made = chart.addSeries(LineSeries, given, paneIndex);
    made.setData(line(value));
    return made;
  };
  await dom.flush();
  const written = async () => {
    dom.takeText();
    coreOf(chart).chart.requestRender();
    await dom.flush();
    return dom.takeText();
  };
  return { chart, series, add, written, scale: chart.timeScale() };
}

describe('the left scale', () => {
  it('takes room only while it is visible and has a series', async () => {
    const { chart, add, scale } = await mount();
    const width = scale.width();
    chart.applyOptions({ leftPriceScale: { visible: true } });
    await dom.flush();
    expect(chart.priceScale('left').width()).toBe(0);
    expect(scale.width()).toBe(width);
    const left = add({ priceScaleId: 'left' }, 0, (i) => 1000 + i);
    await dom.flush();
    expect(chart.priceScale('left').width()).toBeGreaterThan(0);
    expect(scale.width()).toBe(width - chart.priceScale('left').width());
    chart.applyOptions({ leftPriceScale: { visible: false } });
    await dom.flush();
    expect(chart.priceScale('left').width()).toBe(0);
    expect(left.priceToCoordinate(1050)).toEqual(expect.any(Number));
  });

  it('places its series on a range of its own, which can be set, and labels it', async () => {
    const { series, add, written } = await mount({ leftPriceScale: { visible: true } });
    const before = series.priceToCoordinate(105)!;
    const left = add({ priceScaleId: 'left', priceFormat: { type: 'custom', minMove: 1, formatter: (v: number) => `L${Math.round(v)}` } }, 0, (i) => 1000 + i);
    await dom.flush();
    expect(series.priceToCoordinate(105)).toBeCloseTo(before, 6);
    expect(left.coordinateToPrice(left.priceToCoordinate(1050)!)).toBeCloseTo(1050, 6);
    const { from, to } = left.priceScale().getVisibleRange()!;
    expect(from).toBe(1000);
    expect(to).toBe(1099);
    // Ticks on the axis, beside the last value.
    expect((await written()).filter((text) => text.startsWith('L')).length).toBeGreaterThan(1);
    left.priceScale().setVisibleRange({ from: 0, to: 2000 });
    await dom.flush();
    expect(left.priceScale().options().autoScale).toBe(false);
    expect(left.priceScale().getVisibleRange()).toEqual({ from: 0, to: 2000 });
    left.priceScale().setAutoScale(true);
    expect(left.priceScale().getVisibleRange()).toEqual({ from: 1000, to: 1099 });
  });

  it('is written on a further pane as well', async () => {
    const { add, written } = await mount({ leftPriceScale: { visible: true } });
    add({ priceScaleId: 'left', priceFormat: { type: 'custom', minMove: 1, formatter: (v: number) => `L${Math.round(v)}` } }, 1, (i) => 1000 + i);
    await dom.flush();
    expect((await written()).filter((text) => text.startsWith('L')).length).toBeGreaterThan(1);
  });
});

describe('an overlay scale', () => {
  it('moves with its margins and leaves the right scale alone, on a further pane', async () => {
    const { chart, add } = await mount();
    const volume = add({ priceScaleId: 'volume' }, 1, (i) => i);
    const right = add({}, 1);
    const before = [volume.priceToCoordinate(50)!, right.priceToCoordinate(105)!];
    const height = chart.panes()[1].getHeight();
    chart.priceScale('volume', 1).applyOptions({ scaleMargins: { top: 0.8, bottom: 0 } });
    expect(volume.priceToCoordinate(99)!).toBeCloseTo(0.8 * height, 0);
    expect(volume.priceToCoordinate(50)).not.toBeCloseTo(before[0], 0);
    expect(right.priceToCoordinate(105)).toBeCloseTo(before[1], 6);
    expect(chart.priceScale('volume', 1).width()).toBe(0);
    expect(() => chart.priceScale('nothing', 1)).toThrow('no price scale');
  });

  it('takes a series that moves to it', async () => {
    const { series, add } = await mount();
    const other = add({}, 0, (i) => i * 1000);
    await dom.flush();
    const squeezed = series.priceToCoordinate(100)! - series.priceToCoordinate(109)!;
    other.applyOptions({ priceScaleId: 'volume' });
    expect(series.priceToCoordinate(100)! - series.priceToCoordinate(109)!).toBeGreaterThan(squeezed * 10);
    expect(other.priceToCoordinate(99_000)!).toBeGreaterThanOrEqual(0);
  });
});

describe('the right scale of a further pane', () => {
  it('is fitted by the adapter, with the autoscale provider of its series', async () => {
    const { chart, add } = await mount();
    const other = add({}, 1);
    const height = chart.panes()[1].getHeight();
    // lightweight-charts' margins, 0.2 above and 0.1 below, and not TradeCanvas's raw fit.
    // The last pixel of the pane is its height less one, as in lightweight-charts.
    expect(other.priceToCoordinate(109)!).toBeCloseTo(0.2 * (height - 1), -0.5);
    expect(Math.abs(other.priceToCoordinate(100)! - 0.9 * height)).toBeLessThan(1.5);
    other.applyOptions({ autoscaleInfoProvider: () => ({ priceRange: { minValue: 0, maxValue: 200 } }) });
    expect(other.priceToCoordinate(100)!).toBeLessThan(0.7 * height);
    const native = coreOf(chart).inner.panes.panels(() => coreOf(chart).inner.viewport.getState())[0];
    expect(native.viewport.priceRange.max).toBeGreaterThan(200);
  });

  it('counts each series from its own first value in the percent modes, on the price pane too', async () => {
    const { chart, series, add } = await mount();
    const doubled = add({}, 0, (i) => 200 + (i % 10) * 2);
    chart.priceScale('right').applyOptions({ mode: PriceScaleMode.Percentage });
    await dom.flush();
    // Both rose by 5% from their own first values.
    expect(doubled.priceToCoordinate(210)).toBeCloseTo(series.priceToCoordinate(105)!, 6);
    expect(doubled.coordinateToPrice(doubled.priceToCoordinate(210)!)).toBeCloseTo(210, 6);
  });
});
