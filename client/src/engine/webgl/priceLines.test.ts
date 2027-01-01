import { CandlestickSeries, LineSeries, LineStyle, PriceScaleMode, type IPriceLine } from 'lightweight-charts';
import { describe, expect, it, vi } from 'vitest';
import { priceLineGeometry } from './geometry/priceLines';
import { bar } from './model/testData';
import { sinceClear } from './testing/frameLog';
import { gestures } from './testing/gestures';
import { ohlc, testChart, values } from './testing/testChart';
import { contrast } from './textLayer';

type Test = ReturnType<typeof testChart>;

/** 30 closes from 100 to 129, and nothing of the series' own on the pane or the axis but what a test adds. */
function lineChart(options: object = {}) {
  const t = testChart();
  const series = t.chart.addSeries(LineSeries, { color: '#123456', priceLineVisible: false, lastValueVisible: false, ...options });
  series.setData(values(30));
  t.runFrames();
  return { ...t, series };
}

/** The data of each draw of the next frame. */
function frame(t: Test): Float32Array[] {
  t.gl.take();
  t.chart.applyOptions({});
  t.runFrames();
  return t.gl.calls.filter((c) => c.name === 'draw').map((c) => t.gl.contents(c.id!).slice(0, c.vertexCount! * 6));
}

const mesh = (t: Test, lines: Parameters<typeof priceLineGeometry>[0]['lines']) =>
  priceLineGeometry({ lines, width: t.chart.paneSize().width, height: t.chart.paneSize().height, dpr: 1 });

/** The boxes and words on the text canvas after the next frame, those of `words` alone. */
function label(t: Test, words: string) {
  t.chart.applyOptions({});
  t.runFrames();
  const draws = sinceClear(t.contextOf(t.parts().textCanvas).draws);
  return draws.flatMap((draw, i) => (draw.op === 'fillText' && draw.text === words ? [{ box: draws.slice(0, i).filter((d) => d.op === 'fill').at(-1)!, text: draw }] : []));
}

/** Where a label at `y` is written: the library's box, 17 px tall at this font, is centred half a pixel below. */
const row = (y: number) => Math.round(y) + 0.5;

describe('price lines', () => {
  it('draws each line after the series’ own, at its price, and labels it on the axis', () => {
    const t = lineChart({ priceLineVisible: true, priceLineColor: '#00ff00', priceLineStyle: LineStyle.Solid });
    const line = t.series.createPriceLine({ price: 111, color: '#ff0000', lineWidth: 2, lineStyle: LineStyle.Solid, title: 'entry' });
    const own = { y: t.series.priceToCoordinate(bar(29).close)!, color: '#00ff00', lineWidth: 1, lineStyle: LineStyle.Solid };
    const at = (price: number) => ({ y: t.series.priceToCoordinate(price)!, color: '#ff0000', lineWidth: 2, lineStyle: LineStyle.Solid });
    expect(frame(t)).toContainEqual(mesh(t, [own, at(111)]));
    const paneWidth = t.chart.paneSize().width;
    const [value] = label(t, '111.00');
    expect(value.box).toMatchObject({ fillStyle: 'rgb(255, 0, 0)', x: paneWidth, y: Math.round(at(111).y) - 8, height: 17 });
    expect(value.text).toMatchObject({ fillStyle: contrast('#ff0000').text, y: row(at(111).y) });
    const [title] = label(t, 'entry');
    // Parted from the axis by one pixel.
    expect(title.box.x + title.box.width!).toBe(paneWidth - 1);
    expect(title.text.y).toBe(row(at(111).y));

    line.applyOptions({ price: 121 });
    expect(frame(t)).toContainEqual(mesh(t, [own, at(121)]));
    expect(label(t, '111.00')).toEqual([]);
    expect(label(t, '121.00')[0].text.y).toBe(row(at(121).y));
    expect(label(t, 'entry')[0].text.y).toBe(row(at(121).y));

    t.series.removePriceLine(line);
    expect(frame(t)).toContainEqual(mesh(t, [own]));
    expect(label(t, '121.00')).toEqual([]);
    expect(label(t, 'entry')).toEqual([]);
  });

  it('gives the options the library’s chart gives, as a copy', () => {
    const { series } = lineChart();
    const line = series.createPriceLine({ price: 105 });
    expect(line.options()).toEqual({
      price: 105,
      color: '#FF0000',
      lineWidth: 1,
      lineStyle: LineStyle.Dashed,
      lineVisible: true,
      axisLabelVisible: true,
      title: '',
      axisLabelColor: '',
      axisLabelTextColor: '',
    });
    expect(line.options().id).toBeUndefined();
    (line.options() as { price: number }).price = 1;
    expect(line.options().price).toBe(105);
    line.applyOptions({ id: 'a', title: 'x', color: undefined });
    expect(line.options()).toMatchObject({ id: 'a', title: 'x', color: '#FF0000', price: 105 });
  });

  it('lists the lines in the order made, and asks for a frame when one changes', () => {
    const t = lineChart();
    const first = t.series.createPriceLine({ price: 105 });
    const second = t.series.createPriceLine({ price: 115 });
    expect(t.series.priceLines()).toEqual([first, second]);
    for (const change of [() => first.applyOptions({ price: 106 }), () => t.series.removePriceLine(first)]) {
      t.runFrames();
      change();
      expect(t.pendingFrames()).toBe(1);
    }
    expect(t.series.priceLines()).toEqual([second]);
  });

  it('takes the colour of the series’ own price line when it has none', () => {
    for (const [seriesOptions, colour] of [
      [{}, '#123456'],
      [{ priceLineColor: '#654321' }, '#654321'],
    ] as const) {
      const t = lineChart(seriesOptions);
      t.series.createPriceLine({ price: 110, color: '', lineStyle: LineStyle.Solid });
      expect(frame(t)).toContainEqual(mesh(t, [{ y: t.series.priceToCoordinate(110)!, color: colour, lineWidth: 1 }]));
      expect(label(t, '110.00')[0].box.fillStyle).toBe(contrast(colour).background);
    }
  });

  it('hides only the line, or the value box and with it the title', () => {
    const t = lineChart();
    const line = t.series.createPriceLine({ price: 110, color: '#ff0000', lineStyle: LineStyle.Solid, title: 'entry' });
    const drawn = mesh(t, [{ y: t.series.priceToCoordinate(110)!, color: '#ff0000', lineWidth: 1 }]);
    line.applyOptions({ lineVisible: false });
    expect(frame(t)).not.toContainEqual(drawn);
    expect(label(t, '110.00')).toHaveLength(1);
    expect(label(t, 'entry')).toHaveLength(1);
    line.applyOptions({ lineVisible: true, axisLabelVisible: false });
    expect(frame(t)).toContainEqual(drawn);
    expect(label(t, '110.00')).toEqual([]);
    expect(label(t, 'entry')).toEqual([]);
  });

  it('colours the value box and the text as asked', () => {
    const t = lineChart();
    t.series.createPriceLine({ price: 110, title: 'entry', axisLabelColor: '#0000ff', axisLabelTextColor: '#00ff00' });
    for (const words of ['110.00', 'entry']) {
      const [{ box, text }] = label(t, words);
      expect([box.fillStyle, text.fillStyle]).toEqual(['rgb(0, 0, 255)', '#00ff00']);
    }
  });

  it('widens the axis for a long value, and not for one whose box is hidden', () => {
    const t = lineChart();
    const width = () => (t.runFrames(), t.chart.priceScale('right').width());
    const narrow = width();
    const line = t.series.createPriceLine({ price: 123456789, axisLabelVisible: false });
    expect(width()).toBe(narrow);
    line.applyOptions({ axisLabelVisible: true });
    expect(width()).toBeGreaterThan(narrow);
    t.series.removePriceLine(line);
    expect(width()).toBe(narrow);
  });

  it('writes the value as a percentage on a percentage scale', () => {
    const t = lineChart();
    t.chart.priceScale('right').applyOptions({ mode: PriceScaleMode.Percentage });
    t.series.createPriceLine({ price: 111 });
    expect(label(t, '11.00%')).toHaveLength(1);
  });

  it('labels a series with a scale of its own on the pane’s visible axis', () => {
    const t = lineChart({ priceScaleId: 'own' });
    t.series.createPriceLine({ price: 110 });
    expect(label(t, '110.00')[0].box.x).toBe(t.chart.paneSize().width);
  });

  it('moves apart labels at nearly the same price', () => {
    const t = lineChart();
    t.series.createPriceLine({ price: 110 });
    t.series.createPriceLine({ price: 110.1 });
    const [first, second] = [label(t, '110.00')[0].text.y, label(t, '110.10')[0].text.y];
    expect(t.series.priceToCoordinate(110)! - t.series.priceToCoordinate(110.1)!).toBeLessThan(2);
    expect(Math.abs(first - second)).toBeGreaterThanOrEqual(17);
  });

  it('draws no line for a price off the pane, and nothing for a hidden series', () => {
    const t = lineChart();
    const none = frame(t);
    const off = t.series.createPriceLine({ price: 10_000, lineStyle: LineStyle.Solid, axisLabelVisible: false });
    expect(frame(t).filter((data) => data.length)).toEqual(none.filter((data) => data.length));
    off.applyOptions({ price: 111, axisLabelVisible: true });
    expect(label(t, '111.00')).toHaveLength(1);
    t.series.applyOptions({ visible: false });
    const hidden = frame(t).filter((data) => data.length);
    t.series.removePriceLine(off);
    expect(frame(t).filter((data) => data.length)).toEqual(hidden);
    t.series.createPriceLine({ price: 111 });
    expect(frame(t).filter((data) => data.length)).toEqual(hidden);
    expect(label(t, '111.00')).toEqual([]);
  });

  it('reports the line under the pointer by its id', () => {
    const t = lineChart();
    t.series.createPriceLine({ price: 120, id: 'target', lineWidth: 2 });
    const moved = vi.fn();
    t.chart.subscribeCrosshairMove(moved);
    const input = gestures(t);
    const x = t.chart.timeScale().timeToCoordinate(values(30)[2].time)!;
    const y = t.series.priceToCoordinate(120)!;
    const hovered = (dy: number) => (input.move(x, y + dy), moved.mock.lastCall![0]);
    for (const near of [0, 9, -9]) {
      expect(hovered(near)).toMatchObject({
        hoveredSeries: t.series,
        hoveredObjectId: 'target',
        hoveredInfo: { type: 'price-line', objectKind: 'custom-price-line', sourceKind: 'series', objectId: 'target' },
      });
    }
    for (const far of [10, -10]) {
      expect(hovered(far).hoveredObjectId).toBeUndefined();
      expect(hovered(far).hoveredSeries).toBeUndefined();
    }
  });

  it('prefers the nearer of two lines, and cannot be hovered where no line is shown', () => {
    const t = lineChart();
    const near = t.series.createPriceLine({ price: 120, id: 'near' });
    t.series.createPriceLine({ price: 120.5, id: 'above' });
    const moved = vi.fn();
    t.chart.subscribeCrosshairMove(moved);
    const input = gestures(t);
    const x = t.chart.timeScale().timeToCoordinate(values(30)[2].time)!;
    const hovered = (price: number) => (input.move(x, t.series.priceToCoordinate(price)!), moved.mock.lastCall![0].hoveredObjectId);
    expect(hovered(120)).toBe('near');
    expect(hovered(120.5)).toBe('above');
    near.applyOptions({ lineVisible: false });
    t.series.priceLines()[1].applyOptions({ lineVisible: false });
    expect(hovered(120)).toBeUndefined();
  });

  it('works on a candlestick series in another pane', () => {
    const t = testChart();
    t.chart.addSeries(LineSeries).setData(values(30));
    const candles = t.chart.addSeries(CandlestickSeries, { priceLineVisible: false }, 1);
    candles.setData(ohlc(30));
    candles.createPriceLine({ price: 110, color: '#ff00ff', lineStyle: LineStyle.Solid });
    t.runFrames();
    expect(frame(t)).toContainEqual(
      priceLineGeometry({
        lines: [{ y: candles.priceToCoordinate(110)!, color: '#ff00ff', lineWidth: 1 }],
        width: t.chart.paneSize(1).width,
        height: t.chart.paneSize(1).height,
        dpr: 1,
      }),
    );
  });

  it('drops the lines of a removed series', () => {
    const t = lineChart();
    const other = t.chart.addSeries(LineSeries);
    other.setData(values(30));
    const line = t.series.createPriceLine({ price: 110, color: '#ff0000' });
    t.chart.removeSeries(t.series);
    expect(t.series.priceLines()).toEqual([]);
    line.applyOptions({ price: 111 });
    expect(label(t, '111.00')).toEqual([]);
    expect(() => t.series.createPriceLine({ price: 1 })).toThrow('Series not found');
    expect(() => t.series.removePriceLine(line)).not.toThrow();
  });

  it('throws once the chart is removed', () => {
    const t = lineChart();
    const line: IPriceLine = t.series.createPriceLine({ price: 110 });
    t.chart.remove();
    for (const call of [
      () => t.series.createPriceLine({ price: 1 }),
      () => t.series.removePriceLine(line),
      () => t.series.priceLines(),
      () => line.applyOptions({ price: 1 }),
      () => line.options(),
    ]) {
      expect(call).toThrow('disposed');
    }
  });
});
