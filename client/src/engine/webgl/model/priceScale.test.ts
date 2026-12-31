import { describe, expect, it } from 'vitest';
import { applyScaleMode, setPriceRange, type PriceScaleModeId } from '../../../lib/priceScaleMode.ts';
import { ChartModel } from './chartModel.ts';
import { points, T0 } from './testData.ts';
import { PriceScaleMode, type AutoscaleInfoProvider, type DeepPartial, type SeriesOptions } from './types.ts';

/** A line from 100 to 200 on a pane 401 px high: 20% margin above and 10% below. */
function chart(values = [100, 150, 200], options: DeepPartial<SeriesOptions> = {}) {
  const model = new ChartModel();
  model.resize({ width: 600, height: 401 });
  const series = model.addSeries({ kind: 'Line' }, options);
  series.setData(points(values));
  const scale = model.priceScale('right');
  return { model, series, scale };
}

const setMode = (model: ChartModel, mode: PriceScaleMode) => model.applyPriceScaleOptions('right', { mode });

/** The y of the top and bottom of the fitted data on a 401 px pane. */
const TOP = 80.2;
const BOTTOM = 401 - 1 - 40.1;

describe('autoscale', () => {
  it('fits the visible bars inside the scale margins', () => {
    const { series, scale } = chart();
    expect(scale.getVisibleRange()).toEqual({ from: 100, to: 200 });
    expect(series.priceToCoordinate(200)).toBeCloseTo(TOP, 8);
    expect(series.priceToCoordinate(100)).toBeCloseTo(BOTTOM, 8);
  });

  it('follows the bars in view', () => {
    const { model, scale } = chart([1, 2, 3, 100, 200, 300]);
    model.timeScale().setVisibleLogicalRange({ from: 3, to: 5 });
    expect(scale.getVisibleRange()).toEqual({ from: 100, to: 300 });
  });

  it('takes margins given later', () => {
    const { model, series } = chart();
    model.applyPriceScaleOptions('right', { scaleMargins: { top: 0.5, bottom: 0 } });
    expect(series.priceToCoordinate(200)).toBeCloseTo(200.5, 8);
    expect(series.priceToCoordinate(100)).toBeCloseTo(400, 8);
    expect(() => model.applyPriceScaleOptions('right', { scaleMargins: { top: 0.9, bottom: 0.2 } })).toThrow('margins');
  });

  it("asks autoscaleInfoProvider, with its range and its pixel margins", () => {
    const provider: AutoscaleInfoProvider = (base) => ({
      priceRange: { minValue: 0, maxValue: base()!.priceRange!.maxValue },
      margins: { above: 10, below: 30 },
    });
    const { series, scale } = chart(undefined, { autoscaleInfoProvider: provider });
    expect(scale.getVisibleRange()).toEqual({ from: 0, to: 200 });
    expect(series.priceToCoordinate(200)).toBeCloseTo(TOP + 10, 8);
    expect(series.priceToCoordinate(0)).toBeCloseTo(BOTTOM - 30, 8);
  });

  it("starts a histogram's range at its base, and fits highs and lows of bars", () => {
    const { model } = chart();
    model.addSeries({ kind: 'Histogram' }, { priceScaleId: 'h', base: 3 }).setData(points([5, 9, 7]));
    expect(model.priceScale('h').getVisibleRange()).toEqual({ from: 3, to: 9 });
    model.addSeries({ kind: 'Candlestick' }, { priceScaleId: 'c' }).setData([{ time: T0, open: 5, high: 8, low: 2, close: 6 }]);
    expect(model.priceScale('c').getVisibleRange()).toEqual({ from: 2, to: 8 });
  });

  it('opens a single price by five moves each way', () => {
    const { scale } = chart([10, 10]);
    expect(scale.getVisibleRange()).toEqual({ from: 9.95, to: 10.05 });
  });

  it('leaves out a hidden series', () => {
    const { model, scale } = chart();
    const other = model.addSeries({ kind: 'Line' }, { visible: false });
    other.setData(points([1000]));
    expect(scale.getVisibleRange()).toEqual({ from: 100, to: 200 });
    other.applyOptions({ visible: true });
    expect(scale.getVisibleRange()).toEqual({ from: 100, to: 1000 });
  });

  it('holds a range set by hand until autoscale is back', () => {
    const { series, scale } = chart();
    scale.setVisibleRange({ from: 0, to: 400 });
    series.update({ time: T0 + 99 * 3600, value: 900 });
    expect(scale.options().autoScale).toBe(false);
    expect(scale.getVisibleRange()).toEqual({ from: 0, to: 400 });
    scale.setAutoScale(true);
    expect(scale.getVisibleRange()).toEqual({ from: 100, to: 900 });
  });

  it('keeps what is shown when autoscale is switched off before anything read it', () => {
    const { series, scale } = chart();
    series.setData(points([1, 2]));
    scale.setAutoScale(false);
    series.setData(points([500, 600]));
    expect(scale.getVisibleRange()).toEqual({ from: 1, to: 2 });
  });

  it('turns upside down', () => {
    const { model, series } = chart();
    model.applyPriceScaleOptions('right', { invertScale: true });
    // The margins keep their sides of the pane; the prices swap ends within them.
    expect(series.priceToCoordinate(200)).toBeCloseTo(BOTTOM, 8);
    expect(series.priceToCoordinate(100)).toBeCloseTo(TOP, 8);
  });
});

describe('the four modes', () => {
  it.each([
    ['normal', PriceScaleMode.Normal],
    ['logarithmic', PriceScaleMode.Logarithmic],
    ['percentage', PriceScaleMode.Percentage],
    ['indexed to 100', PriceScaleMode.IndexedTo100],
  ])('%s: goes from a price to a coordinate and back', (_name, mode) => {
    const { model, series } = chart();
    setMode(model, mode);
    expect(series.priceToCoordinate(200)).toBeCloseTo(TOP, 8);
    expect(series.priceToCoordinate(100)).toBeCloseTo(BOTTOM, 8);
    for (const price of [100, 137.5, 200]) expect(series.coordinateToPrice(series.priceToCoordinate(price)!)).toBeCloseTo(price, 6);
    const middle = series.coordinateToPrice((TOP + BOTTOM) / 2)!;
    expect(middle).toBeCloseTo(mode === PriceScaleMode.Logarithmic ? Math.sqrt(100.0001 * 200.0001) - 0.0001 : 150, 6);
  });

  it('measures percentages and the index from the first visible value', () => {
    const { model, scale } = chart();
    setMode(model, PriceScaleMode.Percentage);
    expect(scale.getVisibleRange()).toEqual({ from: 0, to: 100 });
    expect(scale.tickMarks()[0].label).toMatch(/^\d+\.00%$/);
    setMode(model, PriceScaleMode.IndexedTo100);
    expect(scale.getVisibleRange()).toEqual({ from: 100, to: 200 });
    expect(scale.tickMarks()[0].label).toMatch(/^\d+\.00$/);
  });

  it('labels a log scale with prices, more of them where they are spread out', () => {
    const { model, scale } = chart([1, 10, 1000]);
    setMode(model, PriceScaleMode.Logarithmic);
    expect(scale.getVisibleRange()).toEqual({ from: 1, to: 1000 });
    const marks = scale.tickMarks();
    expect(marks.map((m) => m.label)).toEqual(marks.map((m) => m.value.toFixed(2)));
    expect(marks[0].value / marks[1].value).toBeLessThan(marks.at(-2)!.value / marks.at(-1)!.value * 2);
    expect(marks.at(-1)!.value).toBeLessThan(2);
  });
});

/* `lib/priceScaleMode.ts` works around how the library keeps a log range; the app runs it on our engine unchanged. */
describe("the app's price scale mode helpers", () => {
  function handle(model: ChartModel) {
    const scale = model.priceScale('right');
    return {
      options: () => scale.options(),
      applyOptions: (o: object) => model.applyPriceScaleOptions('right', o),
      getVisibleRange: () => scale.getVisibleRange(),
      setVisibleRange: (r: { from: number; to: number }) => scale.setVisibleRange(r),
      setAutoScale: (on: boolean) => scale.setAutoScale(on),
    } as unknown as Parameters<typeof applyScaleMode>[0];
  }

  it('keeps a held range meaning the same prices between linear and log', () => {
    const { model, series, scale } = chart();
    const target = handle(model);
    const go = (mode: PriceScaleModeId) => applyScaleMode(target, mode);
    setPriceRange(target, 50, 400);
    go('log');
    expect(scale.getVisibleRange()).toEqual({ from: 50, to: 400 });
    expect(series.priceToCoordinate(400)).toBeCloseTo(TOP, 6);
    expect(series.priceToCoordinate(50)).toBeCloseTo(BOTTOM, 6);
    go('linear');
    expect(scale.getVisibleRange()).toEqual({ from: 50, to: 400 });
  });
});

describe('scales of a pane', () => {
  it('fits an overlay scale apart from the right one', () => {
    const { model, series } = chart();
    const volume = model.addSeries({ kind: 'Histogram' }, { priceScaleId: 'volume', priceFormat: { type: 'volume' } });
    volume.setData(points([1000, 5000, 2000]));
    model.applyPriceScaleOptions('volume', { scaleMargins: { top: 0.8, bottom: 0 } });
    expect(model.priceScale('right').getVisibleRange()).toEqual({ from: 100, to: 200 });
    expect(model.priceScale('volume').getVisibleRange()).toEqual({ from: 0, to: 5000 });
    expect(volume.priceToCoordinate(0)).toBeCloseTo(400, 8);
    expect(series.priceToCoordinate(100)).toBeCloseTo(BOTTOM, 8);
    expect(volume.priceFormatter().format(5000)).toBe('5K');
  });

  it('has a left scale too, and an overlay only while a series is on it', () => {
    const { model } = chart();
    const left = model.addSeries({ kind: 'Line' }, { priceScaleId: 'left' });
    left.setData(points([7, 8]));
    expect(model.priceScale('left').getVisibleRange()).toEqual({ from: 7, to: 8 });
    const overlay = model.addSeries({ kind: 'Line' }, { priceScaleId: 'o' });
    expect(model.priceScale('o')).toBeDefined();
    model.removeSeries(overlay);
    expect(() => model.priceScale('o')).toThrow('No price scale');
  });

  it('labels the axis with the format of its first series', () => {
    const { scale } = chart([1, 2], { priceFormat: { type: 'custom', minMove: 1, formatter: (v: number) => `$${v}` } });
    expect(scale.tickMarks().map((m) => m.label)).toEqual(['$2', '$1'].slice(-scale.tickMarks().length));
  });

  it('starts a later pane from the options last given to the right scale', () => {
    const { model } = chart();
    setMode(model, PriceScaleMode.Logarithmic);
    model.addPane();
    expect(model.priceScale('right', 1).options().mode).toBe(PriceScaleMode.Logarithmic);
  });
});

describe('drags', () => {
  it('opens and closes the range around its middle', () => {
    const { series, scale } = chart();
    scale.startScale(100);
    // The press alone changes nothing.
    expect(scale.options().autoScale).toBe(true);
    scale.scaleTo(200);
    const factor = (401 - 100 + 80) / (401 - 200 + 80);
    expect(scale.getVisibleRange()).toEqual({ from: expect.closeTo(150 - 50 * factor, 8), to: expect.closeTo(150 + 50 * factor, 8) });
    expect(scale.options().autoScale).toBe(false);
    expect(series.priceToCoordinate(150)).toBeCloseTo(TOP + (BOTTOM - TOP) / 2, 8);
    // Far up, it closes no further than a tenth.
    scale.endScale();
    scale.startScale(400);
    scale.scaleTo(-10_000);
    const range = scale.getVisibleRange()!;
    expect(range.to - range.from).toBeGreaterThanOrEqual(10 * factor - 1e-9);
  });

  it('moves a held range with the pointer, and leaves a fitted one', () => {
    for (const invertScale of [false, true]) {
      const { model, series, scale } = chart();
      model.applyPriceScaleOptions('right', { invertScale });
      scale.startScroll(100);
      scale.scrollTo(150);
      expect(scale.getVisibleRange()).toEqual({ from: 100, to: 200 });
      scale.endScroll();
      scale.setAutoScale(false);
      const y = series.priceToCoordinate(150)!;
      scale.startScroll(100);
      scale.scrollTo(150);
      expect(series.priceToCoordinate(150)).toBeCloseTo(y + 50, 8);
    }
  });

  it('does not scale in the percent modes', () => {
    const { model, scale } = chart();
    setMode(model, PriceScaleMode.Percentage);
    const range = scale.getVisibleRange();
    scale.startScale(100);
    scale.scaleTo(300);
    expect(scale.options().autoScale).toBe(true);
    expect(scale.getVisibleRange()).toEqual(range);
  });
});
