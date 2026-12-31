import {
  AreaSeries,
  BarSeries,
  BaselineSeries,
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  LineStyle,
  type IChartApi,
} from 'lightweight-charts';
import { describe, expect, expectTypeOf, it } from 'vitest';
import type { ChartEngine } from '../../lib/chartEngine';
import { createChartOn, createWebglChart } from './chart';
import { candleGeometry } from './geometry/candles';
import type { Call } from './gl/fakeGl';
import { bar, T0, HOUR } from './model/testData';
import { at, ohlc, testChart, values } from './testing/testChart';

/** The options `ChartPanel.tsx` creates its chart with, its theme's values written out. */
const APP_OPTIONS = {
  autoSize: true,
  layout: {
    background: { type: ColorType.Solid, color: '#0b0e14' },
    textColor: '#8b94a7',
    fontSize: 11,
    fontFamily: 'Inter, sans-serif',
    panes: { separatorColor: '#1c2130', separatorHoverColor: '#2a3142' },
  },
  grid: { vertLines: { color: '#141925' }, horzLines: { color: '#141925' } },
  crosshair: {
    mode: CrosshairMode.Normal,
    vertLine: { color: '#4b5468', labelBackgroundColor: '#2a3142' },
    horzLine: { color: '#4b5468', labelBackgroundColor: '#2a3142' },
  },
  rightPriceScale: { borderColor: '#1c2130' },
  timeScale: {
    borderColor: '#1c2130',
    timeVisible: true,
    secondsVisible: false,
    rightOffset: 8,
    tickMarkFormatter: (t: unknown) => `t${t}`,
  },
  localization: { locale: 'en-US', timeFormatter: (t: unknown) => `at ${t}` },
};

const draws = (calls: Call[]) => calls.filter((c) => c.name === 'draw');
const uploads = (calls: Call[]) => calls.filter((c) => c.name === 'bufferData' || c.name === 'bufferSubData');

/** Whether some live buffer starts with exactly this geometry. */
function holds(gl: ReturnType<typeof testChart>['gl'], data: Float32Array): boolean {
  return gl.live().some(({ kind, id }) => {
    if (kind !== 'buffer') return false;
    const content = gl.contents(id);
    return !!content && content.length >= data.length && data.every((v, i) => content[i] === v);
  });
}

describe('the chart object', () => {
  it('is the engine seam’s createChart without a cast', () => {
    const engine: ChartEngine['createChart'] = createWebglChart;
    expectTypeOf(engine).returns.toEqualTypeOf<IChartApi>();
  });

  it('takes the app’s options and every built-in series, and draws each pane in its own rectangle', () => {
    const t = testChart(APP_OPTIONS);
    const { chart } = t;
    const candles = chart.addSeries(CandlestickSeries, {});
    const series = [
      candles,
      chart.addSeries(BarSeries, {}),
      chart.addSeries(LineSeries, {}),
      chart.addSeries(AreaSeries, {}),
      chart.addSeries(BaselineSeries, { baseValue: { type: 'price', price: 120 } }),
      chart.addSeries(HistogramSeries, {}, 1),
    ];
    candles.setData(ohlc(50));
    series[1].setData(ohlc(50));
    for (const s of series.slice(2)) s.setData(values(50));
    candles.update({ ...bar(50), time: at(bar(50).time) });
    t.runFrames();

    expect(candles.data()).toHaveLength(51);
    const top = chart.paneSize(0);
    const bottom = chart.paneSize(1);
    expect(top.width).toBe(800 - chart.priceScale('right').width());
    expect(top.width).toBe(chart.timeScale().width());
    expect(top.height + 1 + bottom.height + chart.timeScale().height()).toBe(400);
    // Twice the stretch of the pane added later.
    expect(Math.abs(top.height - 2 * bottom.height)).toBeLessThanOrEqual(2);

    const regions = draws(t.gl.calls).map((c) => c.region!);
    expect(new Set(regions.map((r) => `${r.x},${r.y},${r.width},${r.height}`))).toEqual(
      new Set([`0,0,${top.width},${top.height}`, `0,${top.height + 1},${bottom.width},${bottom.height}`, '0,0,800,400']),
    );

    const time = chart.timeScale();
    // The newest bar sits `rightOffset` bars left of the pane's edge.
    expect(time.timeToCoordinate(at(bar(50).time))).toBe(top.width - 8.5 * 6 - 1);
    const range = time.getVisibleLogicalRange()!;
    const expected = candleGeometry({
      bars: ohlc(51)
        .filter((_, i) => i >= Math.floor(range.from) - 1)
        .map((b) => ({
          x: time.timeToCoordinate(b.time)!,
          openY: candles.priceToCoordinate(b.open)!,
          highY: candles.priceToCoordinate(b.high)!,
          lowY: candles.priceToCoordinate(b.low)!,
          closeY: candles.priceToCoordinate(b.close)!,
          up: true,
        })),
      barSpacing: 6,
      dpr: 1,
      upColor: '#26a69a',
      downColor: '#ef5350',
      borderUpColor: '#26a69a',
      borderDownColor: '#ef5350',
      wickUpColor: '#26a69a',
      wickDownColor: '#ef5350',
      wickVisible: true,
      borderVisible: true,
    });
    expect(holds(t.gl, expected)).toBe(true);
    expect(chart.options().localization.timeFormatter!(at(5))).toBe('at 5');
    expect(t.parts().root.style.backgroundColor).toBe('#0b0e14');
  });

  it('draws nothing for a hidden series', () => {
    const t = testChart();
    const line = t.chart.addSeries(LineSeries, { priceLineVisible: false });
    line.setData(values(20));
    t.runFrames();
    const shown = draws(t.gl.take()).length;
    line.applyOptions({ visible: false });
    t.runFrames();
    expect(draws(t.gl.take()).length).toBeLessThan(shown);
  });

  it('batches the changes of one task into one frame', () => {
    const t = testChart();
    const line = t.chart.addSeries(LineSeries);
    line.setData(values(20));
    t.runFrames();
    expect(t.pendingFrames()).toBe(0);
    for (let i = 20; i < 25; i++) line.update({ time: at(T0 + i * HOUR), value: i });
    t.chart.applyOptions({ layout: { fontSize: 14 } });
    t.chart.timeScale().fitContent();
    expect(t.pendingFrames()).toBe(1);
  });

  it('uploads again only what an option changes', () => {
    const t = testChart();
    const line = t.chart.addSeries(LineSeries, { priceLineVisible: false });
    line.setData(values(20));
    t.runFrames();
    const [grid, stroke] = draws(t.gl.take()).map((c) => c.id);

    t.chart.applyOptions({ grid: { vertLines: { color: '#ff0000' } } });
    t.runFrames();
    expect(uploads(t.gl.take()).map((c) => c.id)).toEqual([grid]);
    expect(t.chart.options().grid.vertLines).toMatchObject({ color: '#ff0000', visible: true });
    expect(t.chart.options().grid.horzLines.color).toBe('#D6DCDE');

    line.applyOptions({ color: '#00ff00' });
    t.runFrames();
    expect(uploads(t.gl.take()).map((c) => c.id)).toEqual([stroke]);
    expect(line.options()).toMatchObject({ color: '#00ff00', lineWidth: 3, lastValueVisible: true });
  });

  it('follows its container in device pixels', () => {
    const t = testChart({ autoSize: true }, { dpr: 2 });
    t.runFrames();
    expect(t.parts().glCanvas).toMatchObject({ width: 1600, height: 800 });
    expect(t.chart.autoSizeActive()).toBe(true);
    t.resize({ width: 500, height: 300 });
    t.runFrames();
    const { root, glCanvas, textCanvas } = t.parts();
    for (const canvas of [glCanvas, textCanvas]) expect(canvas).toMatchObject({ width: 1000, height: 600 });
    expect(root.style).toMatchObject({ width: '500px', height: '300px' });
    expect(t.chart.paneSize().width).toBe(500 - t.chart.priceScale('right').width());

    t.setDevicePixelRatio(1);
    t.chart.applyOptions({});
    t.runFrames();
    expect(t.parts().glCanvas).toMatchObject({ width: 500, height: 300 });
  });

  it('draws an even number of pixels each way, as the library does', () => {
    const followed = testChart({ autoSize: true }, { size: { width: 801, height: 401 } });
    followed.runFrames();
    expect(followed.parts().glCanvas).toMatchObject({ width: 800, height: 400 });
    followed.resize({ width: 503.9, height: 299 });
    followed.runFrames();
    expect(followed.parts().glCanvas).toMatchObject({ width: 502, height: 298 });
    const given = testChart({ width: 641, height: 481 });
    given.runFrames();
    expect(given.parts().glCanvas).toMatchObject({ width: 640, height: 480 });
    given.chart.resize(333, 221);
    given.runFrames();
    expect(given.parts().glCanvas).toMatchObject({ width: 332, height: 220 });
  });

  it('takes the size it is given when autoSize is off', () => {
    const t = testChart({ width: 300, height: 200 });
    expect(t.observers).toEqual([]);
    t.runFrames();
    expect(t.parts().glCanvas).toMatchObject({ width: 300, height: 200 });
    t.chart.resize(640, 480);
    t.runFrames();
    expect(t.parts().glCanvas).toMatchObject({ width: 640, height: 480 });
    t.chart.applyOptions({ autoSize: true });
    t.runFrames();
    expect(t.parts().glCanvas).toMatchObject({ width: 800, height: 400 });
  });

  it('accepts an element id, and says when there is no such element', () => {
    const t = testChart();
    expect(() => createChartOn(t.host, 'chart')).not.toThrow();
    expect(() => createChartOn(t.host, 'nowhere')).toThrow('nowhere');
  });

  it('gives each pane an element over its rectangle, gone with the pane', () => {
    const t = testChart();
    t.chart.addSeries(LineSeries).setData(values(20));
    const study = t.chart.addSeries(LineSeries, {}, 1);
    study.setData(values(20));
    const panes = t.chart.panes();
    const element = panes[1].getHTMLElement() as unknown as { style: Record<string, string> };
    expect(element).toBe(study.getPane().getHTMLElement());
    expect(element.style).toMatchObject({
      left: '0px',
      top: `${panes[0].getHeight() + 1}px`,
      width: `${t.chart.paneSize().width}px`,
      height: `${panes[1].getHeight()}px`,
    });
    panes[0].getHTMLElement();
    expect(t.parts().panes).toHaveLength(2);
    t.chart.removeSeries(study);
    t.runFrames();
    expect(t.parts().panes).toHaveLength(1);
    expect(panes[1].getHTMLElement()).toBeNull();
  });

  it('frees the buffers of a removed series and refuses it further data', () => {
    const t = testChart();
    t.chart.addSeries(LineSeries).setData(values(20));
    const extra = t.chart.addSeries(AreaSeries);
    extra.setData(values(40));
    t.runFrames();
    const buffers = () => t.gl.live().filter((h) => h.kind === 'buffer').length;
    const before = buffers();
    t.chart.removeSeries(extra);
    t.runFrames();
    // Its area fill, its line, and its price line.
    expect(buffers()).toBe(before - 4);
    expect(() => extra.setData(values(3))).toThrow('Series not found');
    expect(() => extra.update({ time: at(T0), value: 1 })).toThrow('Series not found');
    expect(() => t.chart.removeSeries(extra)).toThrow('Series not found');
  });

  it('leaves nothing behind when removed', () => {
    const t = testChart();
    const line = t.chart.addSeries(LineSeries);
    line.setData(values(20));
    const time = t.chart.timeScale();
    const scale = t.chart.priceScale('right');
    const pane = t.chart.panes()[0];
    t.runFrames();
    line.update({ time: at(T0 + 20 * HOUR), value: 1 });
    expect(t.pendingFrames()).toBe(1);
    t.chart.remove();
    expect(t.pendingFrames()).toBe(0);
    expect(t.container.children).toEqual([]);
    expect(t.observers[0].disconnected).toBe(true);
    expect(t.gl.live()).toEqual([]);
    for (const call of [
      () => t.chart.addSeries(LineSeries),
      () => t.chart.options(),
      () => t.chart.remove(),
      () => line.setData([]),
      () => time.fitContent(),
      () => scale.width(),
      () => pane.getHeight(),
    ]) {
      expect(call).toThrow('disposed');
    }
  });

  it('draws again after the GPU context comes back', () => {
    const t = testChart();
    t.chart.addSeries(LineSeries).setData(values(20));
    t.runFrames();
    expect(t.gl.lose()).toBe(true);
    t.gl.take();
    t.gl.restore();
    expect(t.pendingFrames()).toBe(1);
    t.runFrames();
    expect(draws(t.gl.calls).length).toBeGreaterThan(0);
  });

  it('screenshots the background, then the drawing, then the text', () => {
    const t = testChart({ autoSize: true, layout: { background: { type: ColorType.Solid, color: '#123456' } } }, { dpr: 2 });
    t.chart.addSeries(LineSeries, { lineStyle: LineStyle.Dashed }).setData(values(20));
    const shot = t.chart.takeScreenshot();
    const { glCanvas, textCanvas } = t.parts();
    expect(shot).toMatchObject({ width: 1600, height: 800 });
    expect(t.contextOf(shot).draws).toMatchObject([
      { op: 'fillRect', fillStyle: '#123456', x: 0, y: 0, width: 1600, height: 800 },
      { op: 'drawImage', image: glCanvas },
      { op: 'drawImage', image: textCanvas },
    ]);
    // The WebGL canvas was drawn in the same task, and the frame that was waiting is not drawn twice.
    expect(draws(t.gl.calls).length).toBeGreaterThan(0);
    expect(t.pendingFrames()).toBe(0);
  });

  it('refuses a background it cannot paint, changing nothing', () => {
    const gradient = { type: ColorType.VerticalGradient, topColor: '#000', bottomColor: '#fff' } as const;
    expect(() => testChart({ layout: { background: gradient } })).toThrow('gradient');
    const t = testChart();
    expect(() => t.chart.applyOptions({ layout: { background: gradient, textColor: '#000000' } })).toThrow('gradient');
    expect(t.chart.options().layout).toMatchObject({ textColor: '#191919', background: { type: ColorType.Solid } });
  });

  it('names who every missing member waits on', () => {
    const t = testChart();
    const chart = t.chart as unknown as Record<string, () => void>;
    const series = t.chart.addSeries(LineSeries) as unknown as Record<string, () => void>;
    const pane = t.chart.panes()[0] as unknown as Record<string, () => void>;
    const time = t.chart.timeScale() as unknown as Record<string, () => void>;
    const missing: [Record<string, () => void>, string, string][] = [
      [chart, 'swapPanes', 'not used by the app'],
      [chart, 'horzBehaviour', 'not used by the app'],
      [series, 'setSeriesOrder', 'not used by the app'],
      [series, 'barsInLogicalRange', 'not used by the app'],
      [series, 'pop', 'not used by the app'],
      [series, 'lastValueData', 'not used by the app'],
      [pane, 'setHeight', 'not used by the app'],
      [pane, 'moveTo', 'not used by the app'],
      [pane, 'setPreserveEmptyPane', 'not used by the app'],
      [time, 'scrollToPosition', 'not used by the app'],
      [time, 'resetTimeScale', 'not used by the app'],
      [time, 'subscribeSizeChange', 'not used by the app'],
      [time, 'unsubscribeSizeChange', 'not used by the app'],
    ];
    for (const [api, member, owner] of missing) {
      expect(() => api[member](), member).toThrow(new RegExp(`${member} is not implemented yet in the WebGL engine \\(${owner}\\)`));
    }
  });
});
