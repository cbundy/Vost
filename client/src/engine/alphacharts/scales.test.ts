// @vitest-environment happy-dom
/** The left and overlay price scales on the real alphacharts. */
import { LineSeries, PriceScaleMode, type IChartApi, type UTCTimestamp } from 'lightweight-charts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { coreOf, createAlphaChart } from './chart';
import { setupAlphaDom } from './testing/alphaDom';

let dom: ReturnType<typeof setupAlphaDom>;
beforeAll(() => {
  dom = setupAlphaDom();
});
afterAll(() => dom.restore());

const time = (i: number) => (1_700_000_040 + i * 60) as UTCTimestamp;
const many = (value: (i: number) => number) => Array.from({ length: 100 }, (_, i) => ({ time: time(i), value: value(i) }));
/** About 100 to 110. */
const price = (i: number) => 100 + i / 10;
const volume = (i: number) => i * 10_000;

function make(options: object = {}) {
  const element = document.createElement('div');
  document.body.appendChild(element);
  return createAlphaChart(element, { width: 800, height: 400, ...options });
}

/** A series on the right scale and one on `id`. */
async function two(id: string, options: object = {}) {
  const chart = make(options);
  const right = chart.addSeries(LineSeries);
  right.setData(many(price));
  const other = chart.addSeries(LineSeries, { priceScaleId: id });
  other.setData(many(volume));
  await dom.flush();
  return { chart, right, other };
}

/** Where the right series is drawn: its lowest and highest price. */
const placed = ({ right }: Awaited<ReturnType<typeof two>>) => [right.priceToCoordinate(price(0))!, right.priceToCoordinate(price(99))!];

/** alphacharts' own scale of the first pane. */
const nativeScale = (chart: IChartApi, id: string) =>
  (coreOf(chart).chart as unknown as { panes: { scales: Map<string, { options: Record<string, any> }> }[] }).panes[0].scales.get(id)!;

/** What the right series is placed as with nothing else on the chart, on an axis of this width. */
async function alone(options: object = {}) {
  const chart = make(options);
  const right = chart.addSeries(LineSeries);
  right.setData(many(price));
  await dom.flush();
  const at = [right.priceToCoordinate(price(0))!, right.priceToCoordinate(price(99))!];
  chart.remove();
  return at;
}

describe('a series on the left scale', () => {
  it('gets the left axis, and each scale fits its own data', async () => {
    const made = await two('left', { leftPriceScale: { visible: true } });
    const { chart, right, other } = made;
    expect(chart.priceScale('left').width()).toBeGreaterThan(0);
    expect(chart.priceScale('right').width()).toBeGreaterThan(0);
    // Both rise over the whole of their own scale.
    expect(other.priceToCoordinate(volume(0))).toBeCloseTo(right.priceToCoordinate(price(0))!, 6);
    expect(other.priceToCoordinate(volume(99))).toBeCloseTo(right.priceToCoordinate(price(99))!, 6);
    expect(placed(made)).toEqual(await alone());
    chart.remove();
  });

  it('keeps its own margins, mode and visibility', async () => {
    const made = await two('left', { leftPriceScale: { visible: true } });
    const { chart, other } = made;
    const before = placed(made);
    chart.applyOptions({ leftPriceScale: { scaleMargins: { top: 0.8, bottom: 0 } } });
    await dom.flush();
    const height = chart.paneSize(0).height;
    expect(other.priceToCoordinate(volume(99))).toBeCloseTo(height * 0.8, 0);
    chart.priceScale('left').applyOptions({ mode: PriceScaleMode.Percentage });
    await dom.flush();
    expect(nativeScale(chart, 'left').options.mode).toBe('percent');
    expect(nativeScale(chart, 'right').options.mode).toBe('linear');
    expect(placed(made)).toEqual(before);
    chart.applyOptions({ leftPriceScale: { visible: false } });
    await dom.flush();
    expect(chart.priceScale('left').width()).toBe(0);
    expect(placed(made)).toEqual(before);
    chart.remove();
  });
});

describe('a series on an overlay scale', () => {
  const margins = { overlayPriceScales: { scaleMargins: { top: 0.8, bottom: 0 } } };

  it('has a scale of its own with no axis, placed by overlayPriceScales', async () => {
    const made = await two('vol', margins);
    const { chart, other } = made;
    const height = chart.paneSize(0).height;
    expect(other.priceToCoordinate(volume(99))).toBeCloseTo(height * 0.8, 0);
    expect(other.priceToCoordinate(volume(0))).toBeCloseTo(height, 0);
    expect(chart.priceScale('vol').width()).toBe(0);
    expect(chart.priceScale('left').width()).toBe(0);
    expect(placed(made)).toEqual(await alone());
    chart.remove();
  });

  it('takes its own options without moving the right scale', async () => {
    const made = await two('vol');
    const { chart, other } = made;
    const before = placed(made);
    const scale = chart.priceScale('vol', 0);
    scale.applyOptions({ scaleMargins: { top: 0.8, bottom: 0 } });
    await dom.flush();
    expect(other.priceToCoordinate(volume(99))).toBeCloseTo(chart.paneSize(0).height * 0.8, 0);
    scale.applyOptions({ mode: PriceScaleMode.Percentage });
    await dom.flush();
    expect(scale.options().mode).toBe(PriceScaleMode.Percentage);
    expect(nativeScale(chart, 'vol').options.mode).toBe('percent');
    expect(nativeScale(chart, 'right').options.mode).toBe('linear');
    scale.applyOptions({ visible: false });
    await dom.flush();
    expect(scale.options().visible).toBe(false);
    expect(placed(made)).toEqual(before);
    chart.remove();
  });

  it('takes a change of overlayPriceScales only when it is new, as lightweight-charts does', async () => {
    const made = await two('vol');
    const { chart, other } = made;
    const before = other.priceToCoordinate(volume(99));
    chart.applyOptions(margins);
    const later = chart.addSeries(LineSeries, { priceScaleId: 'later' });
    later.setData(many(volume));
    await dom.flush();
    expect(other.priceToCoordinate(volume(99))).toBe(before);
    expect(later.priceToCoordinate(volume(99))).toBeCloseTo(chart.paneSize(0).height * 0.8, 0);
    chart.remove();
  });
});
