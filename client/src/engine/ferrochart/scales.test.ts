// @vitest-environment happy-dom
/**
 * The adapter's own price scales on the real FerroChart: the fit it does in FerroChart's place, and the mapping of the
 * other scales' values onto the one FerroChart draws.
 */
import {
  CandlestickSeries,
  HistogramSeries,
  LineSeries,
  PriceScaleMode,
  type IChartApi,
  type ISeriesApi,
  type SeriesType,
  type UTCTimestamp,
} from 'lightweight-charts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { coreOf, createFerroChart } from './chart';
import { ferroChartSurface } from './surface';
import { canvasPointer, setupFerroDom } from './testing/ferroDom';

let dom: ReturnType<typeof setupFerroDom>;
beforeAll(() => {
  dom = setupFerroDom();
});
afterAll(() => dom.restore());

const time = (i: number) => (1_700_000_040 + i * 60) as UTCTimestamp;
const many = <T>(item: (i: number) => T) => Array.from({ length: 100 }, (_, i) => item(i));
/** About 100 to 110, rising to the right so that a narrower window holds other extremes. */
const price = (i: number) => 100 + i / 10;
const volume = (i: number) => i * 10_000;
const prices = many((i) => ({ time: time(i), value: price(i) }));
const volumes = many((i) => ({ time: time(i), value: volume(i) }));

function make(options: object = {}) {
  const element = document.createElement('div');
  document.body.appendChild(element);
  const chart = dom.track(createFerroChart(element, { width: 800, height: 400, ...options }));
  return { chart, element };
}

/** A price line on the right and a volume line below it, drawn. */
async function withVolume(options: object = {}) {
  const made = make(options);
  const series = made.chart.addSeries(LineSeries);
  const other = made.chart.addSeries(LineSeries, { priceScaleId: 'volume' });
  series.setData(prices);
  other.setData(volumes);
  made.chart.priceScale('volume').applyOptions({ scaleMargins: { top: 0.8, bottom: 0 } });
  await dom.flush();
  return { ...made, series, other };
}

type Series = ISeriesApi<SeriesType>;

/** Where FerroChart itself draws the series' value at a bar, from the top of its pane. */
function drawnAt(chart: IChartApi, series: Series, bar: number): number | null {
  const state = coreOf(chart).series.find((s) => s.api === series)!;
  const fc = coreOf(chart).fc!;
  const values = state.handle!.dataAt(fc.dataRange()!.from + bar) as { value?: number; close?: number } | null;
  if (!values) return null;
  return state.handle!.priceToCoordinate(values.value ?? values.close!)! - state.pane.rect!.y;
}

const height = (chart: IChartApi) => chart.paneSize(0).height;
const rightRange = (chart: IChartApi) => chart.priceScale('right').getVisibleRange()!;

describe('two scales in a pane', () => {
  it('places each series in its own band, where FerroChart draws it, and answers on its own scale', async () => {
    const { chart, series, other } = await withVolume();
    const h = height(chart);
    // The right scale keeps 20% free above and 10% below, the volume scale is the bottom fifth.
    expect(series.priceToCoordinate(price(99))).toBeCloseTo(h * 0.2);
    expect(series.priceToCoordinate(price(0))).toBeCloseTo(h * 0.9);
    expect(other.priceToCoordinate(volume(99))).toBeCloseTo(h * 0.8);
    expect(other.priceToCoordinate(volume(0))).toBeCloseTo(h);
    for (const bar of [0, 37, 99]) {
      expect(drawnAt(chart, series, bar)).toBeCloseTo(series.priceToCoordinate(price(bar))!, 3);
      expect(drawnAt(chart, other, bar)).toBeCloseTo(other.priceToCoordinate(volume(bar))!, 3);
    }
    expect(series.coordinateToPrice(h * 0.2)).toBeCloseTo(price(99));
    expect(other.coordinateToPrice(h * 0.8)).toBeCloseTo(volume(99), 3);
    expect(other.priceScale().getVisibleRange()).toEqual({ from: 0, to: volume(99) });
    expect(chart.priceScale('volume').options()).toMatchObject({ scaleMargins: { top: 0.8, bottom: 0 }, autoScale: true });
    // The series' own data is untouched by what FerroChart is given.
    expect(other.data()).toEqual(volumes);
    chart.remove();
  });

  it('does not widen the right scale with the other’s values', async () => {
    const alone = make();
    alone.chart.addSeries(LineSeries).setData(prices);
    await dom.flush();
    const { chart } = await withVolume();
    expect(rightRange(chart)).toEqual(rightRange(alone.chart));
    const fc = coreOf(chart).fc!;
    expect(fc.priceScale(fc.mainPane)).toMatchObject({ autoScale: false, range: { low: price(0), high: price(99) } });
    // The right scale still fits, for all that FerroChart is told a range.
    expect(chart.priceScale('right').options().autoScale).toBe(true);
    chart.remove();
    alone.chart.remove();
  });

  it('maps candles, a histogram’s base and inverted and log scales', async () => {
    const { chart } = make();
    const series = chart.addSeries(LineSeries);
    const candles = chart.addSeries(CandlestickSeries, { priceScaleId: 'candles' });
    const histogram = chart.addSeries(HistogramSeries, { priceScaleId: 'volume' });
    series.setData(prices);
    candles.setData(many((i) => ({ time: time(i), open: i + 2, high: i + 4, low: i + 1, close: i + 3 })));
    histogram.setData(volumes);
    chart.priceScale('candles').applyOptions({ invertScale: true, mode: PriceScaleMode.Logarithmic });
    await dom.flush();
    const h = height(chart);
    expect(candles.priceToCoordinate(1)).toBeCloseTo(h * 0.1);
    expect(candles.priceToCoordinate(103)).toBeCloseTo(h * 0.8);
    expect(drawnAt(chart, candles, 50)).toBeCloseTo(candles.priceToCoordinate(53)!, 3);
    expect(candles.coordinateToPrice(candles.priceToCoordinate(53)!)).toBeCloseTo(53, 3);
    const state = coreOf(chart).series[2];
    const base = state.handle!.options().baseValue;
    expect(state.handle!.priceToCoordinate(base)! - state.pane.rect!.y).toBeCloseTo(histogram.priceToCoordinate(0)!, 3);
    chart.remove();
  });

  it('draws the right scale’s log and percent modes where it says, alone and beside another scale', async () => {
    for (const mode of [PriceScaleMode.Logarithmic, PriceScaleMode.Percentage, PriceScaleMode.IndexedTo100]) {
      const { chart } = make();
      // The title is placed while FerroChart builds the frame, when the adapter must not ask it anything.
      const series = chart.addSeries(LineSeries, { title: 'probe-title' });
      series.setData(prices);
      dom.takeText();
      chart.priceScale('right').applyOptions({ mode });
      chart.timeScale().setVisibleLogicalRange({ from: 19.6, to: 60 });
      await dom.flush();
      const alone = series.priceToCoordinate(price(40))!;
      expect(drawnAt(chart, series, 40)).toBeCloseTo(alone, 3);

      // Without its label on the price axis, which would widen the axis and so change the percent modes' first bar.
      const other = chart.addSeries(LineSeries, { priceScaleId: 'volume', lastValueVisible: false });
      other.setData(volumes);
      await dom.flush();
      expect(series.priceToCoordinate(price(40))).toBeCloseTo(alone, 3);
      expect(drawnAt(chart, series, 40)).toBeCloseTo(alone, 3);
      expect(series.coordinateToPrice(alone)).toBeCloseTo(price(40), 3);
      expect(drawnAt(chart, other, 40)).toBeCloseTo(other.priceToCoordinate(volume(40))!, 3);
      expect(chart.priceScale('right').options().mode).toBe(mode);
      expect(dom.takeText()).toContain('probe-title');

      chart.removeSeries(other);
      await dom.flush();
      expect(drawnAt(chart, series, 40)).toBeCloseTo(alone, 3);
      chart.remove();
    }
  });

  it('draws on another scale in a pane with nothing on the right one', async () => {
    const { chart } = make();
    const series = chart.addSeries(LineSeries, { priceScaleId: 'volume' });
    series.setData(volumes);
    await dom.flush();
    expect(series.priceToCoordinate(volume(99))).toBeCloseTo(height(chart) * 0.2);
    expect(drawnAt(chart, series, 99)).toBeCloseTo(height(chart) * 0.2, 3);
    chart.remove();
  });
});

describe('options of a scale', () => {
  it('are the scale’s own, with the chart’s for the right axis', async () => {
    const { chart } = await withVolume({ overlayPriceScales: { scaleMargins: { top: 0.5, bottom: 0.1 } } });
    chart.applyOptions({ rightPriceScale: { borderColor: '#123456' } });
    expect(chart.priceScale('right').options()).toMatchObject({ borderColor: '#123456', visible: true });
    const other = chart.addSeries(LineSeries, { priceScaleId: 'other' });
    expect(other.priceScale().options().scaleMargins).toEqual({ top: 0.5, bottom: 0.1 });
    chart.applyOptions({ overlayPriceScales: { scaleMargins: { top: 0.4 } } });
    expect(other.priceScale().options().scaleMargins).toEqual({ top: 0.4, bottom: 0.1 });
    chart.remove();
  });
});

describe('fitting', () => {
  it('takes an autoscaleInfoProvider on the right scale and on another, until it is removed', async () => {
    const { chart, series, other } = await withVolume();
    const old = [rightRange(chart), other.priceScale().getVisibleRange()];
    series.applyOptions({ autoscaleInfoProvider: () => ({ priceRange: { minValue: 0, maxValue: 110 } }) });
    other.applyOptions({ autoscaleInfoProvider: () => ({ priceRange: { minValue: 0, maxValue: 2e6 }, margins: { above: 10, below: 0 } }) });
    await dom.flush();
    expect(rightRange(chart)).toEqual({ from: 0, to: 110 });
    expect(other.priceScale().getVisibleRange()).toEqual({ from: 0, to: 2e6 });
    // The pixels asked for above are kept on top of the scale's margins.
    expect(other.priceToCoordinate(2e6)).toBeCloseTo(height(chart) * 0.8 + 10);
    expect(drawnAt(chart, series, 50)).toBeCloseTo(series.priceToCoordinate(price(50))!, 3);
    series.applyOptions({ autoscaleInfoProvider: undefined });
    other.applyOptions({ autoscaleInfoProvider: undefined });
    await dom.flush();
    expect([rightRange(chart), other.priceScale().getVisibleRange()]).toEqual(old);
    chart.remove();
  });

  it('feeds the fit with what the shared overlay asks of a series', async () => {
    const { chart, element } = make();
    const series = chart.addSeries(LineSeries);
    series.setData(prices);
    await dom.flush();
    ferroChartSurface(chart, element).series(series).setAutoscaleProvider(() => ({ priceRange: { minValue: 50, maxValue: 150 } }));
    await dom.flush();
    expect(rightRange(chart)).toEqual({ from: 50, to: 150 });
    chart.remove();
  });

  it('leaves a hidden series out of the fit and the drawing, and keeps its times', async () => {
    const { chart } = make();
    const series = chart.addSeries(LineSeries);
    series.setData(prices.slice(0, 50));
    const wide = chart.addSeries(LineSeries);
    wide.setData(volumes);
    await dom.flush();
    const bars = () => {
      const range = coreOf(chart).fc!.dataRange()!;
      return range.to - range.from + 1;
    };
    const shown = rightRange(chart);
    wide.applyOptions({ visible: false });
    await dom.flush();
    expect(rightRange(chart)).toEqual({ from: price(0), to: price(49) });
    expect(drawnAt(chart, wide, 99)).toBeNull();
    expect(bars()).toBe(100);
    wide.update({ time: time(100), value: 5 });
    await dom.flush();
    expect(bars()).toBe(101);
    expect(drawnAt(chart, wide, 100)).toBeNull();
    wide.applyOptions({ visible: true });
    await dom.flush();
    expect(drawnAt(chart, wide, 100)).not.toBeNull();
    expect(rightRange(chart).to).toBe(shown.to);
    chart.remove();
  });

  it('refits another scale to the bars in view within a frame', async () => {
    const { chart, other } = await withVolume();
    chart.timeScale().setVisibleLogicalRange({ from: 10, to: 30 });
    await dom.flush();
    expect(other.priceScale().getVisibleRange()).toEqual({ from: volume(10), to: volume(30) });
    expect(drawnAt(chart, other, 30)).toBeCloseTo(height(chart) * 0.8, 3);
    // A pan by the user reaches the adapter as a frame only.
    const fc = coreOf(chart).fc!;
    const offset = fc.dataRange()!.from;
    fc.setVisibleLogicalRange(offset + 39.5, offset + 60.5);
    await dom.flush();
    expect(other.priceScale().getVisibleRange()).toEqual({ from: volume(40), to: volume(60) });
    expect(drawnAt(chart, other, 60)).toBeCloseTo(height(chart) * 0.8, 3);
    chart.remove();
  });

  it('follows updates of either series', async () => {
    const { chart, series, other } = await withVolume();
    other.update({ time: time(100), value: 500_000 });
    series.update({ time: time(100), value: 108 });
    await dom.flush();
    expect(drawnAt(chart, other, 100)).toBeCloseTo(other.priceToCoordinate(500_000)!, 3);
    // A new high moves the scale, and with it every value drawn before.
    other.update({ time: time(100), value: 5e6 });
    series.update({ time: time(100), value: 200 });
    await dom.flush();
    expect(drawnAt(chart, other, 100)).toBeCloseTo(height(chart) * 0.8, 3);
    expect(drawnAt(chart, other, 50)).toBeCloseTo(other.priceToCoordinate(volume(50))!, 3);
    expect(drawnAt(chart, series, 100)).toBeCloseTo(height(chart) * 0.2, 3);
    chart.remove();
  });

  it('draws data and updates given before FerroChart is there', async () => {
    const { chart } = make();
    const series = chart.addSeries(LineSeries);
    const other = chart.addSeries(LineSeries, { priceScaleId: 'volume' });
    series.setData(prices);
    other.setData(volumes);
    chart.timeScale().setVisibleLogicalRange({ from: 10, to: 101 });
    other.update({ time: time(100), value: 1 });
    other.update({ time: time(101), value: 2e6 });
    await dom.flush();
    expect(drawnAt(chart, other, 101)).toBeCloseTo(other.priceToCoordinate(2e6)!, 3);
    expect(drawnAt(chart, other, 100)).toBeCloseTo(other.priceToCoordinate(1)!, 3);
    expect(chart.timeScale().getVisibleLogicalRange()!.from).toBeCloseTo(10);
    chart.remove();
  });
});

describe('moving a series between scales', () => {
  it('goes with applyOptions, and the scale left empty is forgotten', async () => {
    const { chart, other } = await withVolume();
    const apart = rightRange(chart);
    other.applyOptions({ priceScaleId: 'right' });
    await dom.flush();
    expect(rightRange(chart)).toEqual({ from: 0, to: volume(99) });
    expect(() => chart.priceScale('volume')).toThrow('no price scale');
    expect(drawnAt(chart, other, 99)).toBeCloseTo(height(chart) * 0.2, 3);
    other.applyOptions({ priceScaleId: 'volume' });
    await dom.flush();
    expect(rightRange(chart)).toEqual(apart);
    expect(other.priceScale().getVisibleRange()).toEqual({ from: 0, to: volume(99) });
    expect(drawnAt(chart, other, 99)).toBeCloseTo(other.priceToCoordinate(volume(99))!, 3);
    chart.remove();
  });
});

describe('the user’s hand on the right scale', () => {
  const drag = async (element: HTMLElement, from: [number, number], to: [number, number]) => {
    const canvas = element.querySelector('canvas')!;
    const send = (type: string, [x, y]: [number, number], buttons: number) => {
      const event = new PointerEvent(type, { bubbles: true, clientX: x, clientY: y, pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0, buttons });
      Object.defineProperties(event, { offsetX: { value: x }, offsetY: { value: y } });
      canvas.dispatchEvent(event);
    };
    send('pointerenter', from, 0);
    send('pointerdown', from, 1);
    send('pointermove', to, 1);
    send('pointerup', to, 0);
    await dom.flush();
  };
  const onAxis = (chart: IChartApi) => chart.timeScale().width() + 10;

  it('holds the scale after a drag of the axis, and fits again when asked or on the axis’ reset', async () => {
    const { chart, element, series, other } = await withVolume();
    const fitted = rightRange(chart);
    await drag(element, [onAxis(chart), 100], [onAxis(chart), 180]);
    expect(chart.priceScale('right').options().autoScale).toBe(false);
    expect(rightRange(chart).to).toBeGreaterThan(fitted.to);
    // The other scale is still fitted, and drawn on the dragged one.
    expect(drawnAt(chart, other, 99)).toBeCloseTo(height(chart) * 0.8, 3);
    expect(drawnAt(chart, series, 99)).toBeCloseTo(series.priceToCoordinate(price(99))!, 3);

    chart.priceScale('right').setAutoScale(true);
    await dom.flush();
    expect(rightRange(chart)).toEqual(fitted);

    await drag(element, [onAxis(chart), 100], [onAxis(chart), 180]);
    const pointer = new MouseEvent('dblclick', { bubbles: true, clientX: onAxis(chart), clientY: 100 });
    Object.defineProperties(pointer, { offsetX: { value: onAxis(chart) }, offsetY: { value: 100 } });
    element.querySelector('canvas')!.dispatchEvent(pointer);
    await dom.flush();
    expect(chart.priceScale('right').options().autoScale).toBe(true);
    expect(rightRange(chart)).toEqual(fitted);
    chart.remove();
  });

  it('leaves a fitted scale where it is when the pane is dragged, and moves a held one', async () => {
    const { chart, element } = await withVolume();
    const fc = () => coreOf(chart).fc!.priceScale(coreOf(chart).fc!.mainPane).range!;
    const fitted = fc();
    await drag(element, [300, 100], [250, 160]);
    expect(chart.priceScale('right').options().autoScale).toBe(true);
    expect(fc().high).toBeCloseTo(price(99));
    expect(fc().high - fc().low).toBeCloseTo(fitted.high - fitted.low);

    chart.priceScale('right').setVisibleRange({ from: 90, to: 120 });
    await drag(element, [300, 100], [300, 160]);
    expect(rightRange(chart).to).toBeGreaterThan(120);
    expect(rightRange(chart).to - rightRange(chart).from).toBeCloseTo(30);
    chart.remove();
  });

  it('does not take the crosshair moving for a change', async () => {
    const { chart, element } = await withVolume();
    canvasPointer(() => element.querySelector('canvas')!).move(300, 100);
    await dom.flush();
    expect(chart.priceScale('right').options().autoScale).toBe(true);
    chart.remove();
  });
});
