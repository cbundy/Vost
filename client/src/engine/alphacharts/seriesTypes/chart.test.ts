// @vitest-environment happy-dom
/** The series types on the real alphacharts, which draws them with their Canvas2D renderers here. */
import { AreaSeries, BaselineSeries, LineSeries, LineStyle, type UTCTimestamp } from 'lightweight-charts';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { coreOf, createAlphaChart } from '../chart';
import { nativeItem, seriesLook } from '../look';
import { setupAlphaDom } from '../testing/alphaDom';
import { BASELINE_TYPE } from './baseline';
import { AREA_TYPE, LINE_TYPE } from './line';

let dom: ReturnType<typeof setupAlphaDom>;
beforeAll(() => {
  dom = setupAlphaDom();
});
afterAll(() => dom.restore());

const time = (i: number) => (1_700_000_040 + i * 60) as UTCTimestamp;
const data = Array.from({ length: 40 }, (_, i) => ({ time: time(i), value: 100 + (i % 7) }));

/** A chart with one series, and what its canvases are asked to do from now on. */
async function mounted(definition = LineSeries, options: object = {}, items: object[] = data) {
  const element = document.createElement('div');
  document.body.appendChild(element);
  const chart = createAlphaChart(element, { width: 800, height: 400 });
  const series = chart.addSeries(definition, options);
  series.setData(items as never);
  await dom.flush();
  const contexts = [...element.querySelectorAll('canvas')].map((canvas) => canvas.getContext('2d')!);
  const spy = (name: 'arc' | 'stroke' | 'setLineDash' | 'createLinearGradient') => {
    const calls = vi.fn();
    for (const context of contexts) Object.assign(context, { [name]: calls });
    return calls;
  };
  const repaint = async () => {
    chart.applyOptions({});
    coreOf(chart).chart.render(7);
    await dom.flush();
  };
  return { chart, series, spy, repaint };
}

describe('a series on alphacharts', () => {
  it('maps lines, areas and baselines to the series types, with every line option', () => {
    const options = { lineStyle: 2, lineType: 1, lineVisible: false, pointMarkersVisible: true, pointMarkersRadius: 5 };
    const given = { ...options, priceFormat: { minMove: 0.01 }, color: '#123456', lineColor: '#123456' };

    for (const kind of [LINE_TYPE, AREA_TYPE, BASELINE_TYPE] as const) {
      expect(seriesLook(kind, given, {} as never)).toMatchObject(options);
    }
    expect(seriesLook(LINE_TYPE, given, {} as never)).toMatchObject({ color: '#123456' });

    const colors = {
      topLineColor: '#000001',
      topFillColor1: '#000002',
      topFillColor2: '#000003',
      bottomLineColor: '#000004',
      bottomFillColor1: '#000005',
      bottomFillColor2: '#000006',
    };
    const baseline = { ...given, ...colors, baseValue: { type: 'price', price: 104 } };
    expect(seriesLook(BASELINE_TYPE, baseline, {} as never)).toMatchObject({ ...colors, baseValue: 104 });
  });

  it.each([
    [LineSeries, LINE_TYPE],
    [AreaSeries, AREA_TYPE],
    [BaselineSeries, BASELINE_TYPE],
  ])('is drawn by the adapter’s own type (%#)', async (definition, type) => {
    const { chart } = await mounted(definition as typeof LineSeries);

    expect(coreOf(chart).series[0].native.type).toBe(type);
  });

  it('is dashed as asked, once the option is applied', async () => {
    const { series, spy, repaint } = await mounted(LineSeries, { lineWidth: 3 });
    const dashes = spy('setLineDash');

    series.applyOptions({ lineStyle: LineStyle.Dashed });
    await repaint();

    // Three CSS pixels at a pixel ratio of 2.
    expect(dashes).toHaveBeenCalledWith([12, 12]);
  });

  it.each([
    ['line', LineSeries],
    ['baseline', BaselineSeries],
  ])('is broken at its whitespace, whether set or updated, and joined over another series’ times (%s)', async (_, definition) => {
    const items = data.map((item, i) => (i === 20 ? { time: item.time } : item));
    const { chart, series, spy, repaint } = await mounted(definition as typeof LineSeries, { priceLineVisible: false }, items);
    // Half-minute times, which the line has no bar at.
    chart.addSeries(LineSeries, { visible: false }).setData(data.map((d) => ({ ...d, time: (d.time + 30) as UTCTimestamp })));
    const strokes = spy('stroke');
    const painted = async () => {
      await repaint();
      strokes.mockClear();
      coreOf(chart).chart.render(7);
      return strokes.mock.calls.length;
    };
    const broken = await painted();

    series.setData(data);
    const whole = await painted();
    series.update({ time: time(41) } as never);
    series.update({ time: time(42), value: 103 });
    const after = await painted();

    expect(broken).toBe(whole + 1);
    expect(after).toBe(whole + 1);
  });

  it('is split at a base value applied later', async () => {
    const { series, spy, repaint } = await mounted(BaselineSeries as unknown as typeof LineSeries);
    const gradients = spy('createLinearGradient').mockReturnValue({ addColorStop: () => {} });
    /** Where the fill above the base ends, in device pixels. */
    const split = async () => {
      gradients.mockClear();
      await repaint();
      return gradients.mock.calls[0][3] as number;
    };
    const splitAt = async (price: number) => {
      series.applyOptions({ baseValue: { type: 'price', price } } as never);
      return split();
    };

    const low = await splitAt(101);
    const high = await splitAt(105);

    // A higher price is higher up the pane.
    expect(high).toBeLessThan(low);
    // Device pixels, at a pixel ratio of 2.
    expect(low).toBeCloseTo(series.priceToCoordinate(101)! * 2, 0);
  });

  it('gets the crosshair’s dot while the crosshair is on a bar of it', async () => {
    const { chart, series, spy, repaint } = await mounted(LineSeries, { crosshairMarkerRadius: 11 });
    const arcs = spy('arc');
    const dots = async () => {
      arcs.mockClear();
      await repaint();
      return arcs.mock.calls.filter((call) => call[2] === 11).length;
    };

    expect(await dots()).toBe(0);
    chart.setCrosshairPosition(100, time(35), series);
    expect(await dots()).toBeGreaterThan(0);
    chart.clearCrosshairPosition();
    expect(await dots()).toBe(0);
  });

  it('keeps a clear point colour clear, which alphacharts would read as none', () => {
    const item = { time: time(0), value: 1, color: 'transparent' };

    expect(nativeItem(LINE_TYPE, item)).toMatchObject({ color: 'rgba(0,0,1,0)' });
    expect(nativeItem(LINE_TYPE, { ...item, color: '#ff0000' })).toMatchObject({ color: '#ff0000' });
  });
});
