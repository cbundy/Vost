import { LineSeries, PriceScaleMode } from 'lightweight-charts';
import { describe, expect, it } from 'vitest';
import { bar } from './model/testData';
import { CHAR_WIDTH, type Draw } from './testing/fakeHost';
import { at, testChart, values } from './testing/testChart';
import { priceAxisWidth, timeAxisHeight } from './textLayer';

const OPTIONS = {
  autoSize: true,
  layout: { fontSize: 11, fontFamily: 'Inter', textColor: '#abcdef' },
  timeScale: { barSpacing: 12, timeVisible: true, tickMarkFormatter: (t: unknown) => `t${t}` },
  rightPriceScale: { borderColor: '#111111' },
};

const texts = (draws: Draw[]) => draws.filter((d) => d.op === 'fillText');

function lineChart(options = {}, seriesOptions = {}) {
  const t = testChart({ ...OPTIONS, ...options });
  const line = t.chart.addSeries(LineSeries, { lastValueVisible: false, priceLineVisible: false, ...seriesOptions });
  line.setData(values(100));
  t.runFrames();
  return { ...t, line };
}

/** One frame's text, taken after forcing another frame. */
function frame(t: ReturnType<typeof lineChart>) {
  t.parts().text.take();
  t.chart.applyOptions({});
  t.runFrames();
  return t.parts().text.take();
}

describe('axis text', () => {
  it('writes the time marks of the formatter and the price marks, in the layout’s font and colour', () => {
    const t = lineChart();
    const all = texts(frame(t));
    const time = all.filter((d) => d.text!.startsWith('t'));
    const price = all.filter((d) => !d.text!.startsWith('t'));
    const width = t.chart.paneSize().width;

    const range = t.chart.timeScale().getVisibleRange()!;
    expect(time.length).toBeGreaterThan(2);
    for (const d of time) {
      const seconds = Number(d.text!.slice(1));
      expect(seconds).toBeGreaterThanOrEqual(range.from as number);
      expect(d.x).toBe(t.chart.timeScale().timeToCoordinate(at(seconds)));
      expect(d.font).toMatch(/^(bold )?11px Inter$/);
      expect(d).toMatchObject({ fillStyle: '#abcdef', textAlign: 'center' });
    }
    expect(time.some((d) => d.font.startsWith('bold '))).toBe(true);
    expect(time.some((d) => !d.font.startsWith('bold '))).toBe(true);

    expect(price.length).toBeGreaterThan(2);
    for (const d of price) {
      // A mark says the price at its own height.
      expect(Number(d.text)).toBeCloseTo(t.line.coordinateToPrice(d.y)!, 1);
      expect(d).toMatchObject({ font: '11px Inter', fillStyle: '#abcdef', textAlign: 'left' });
      expect(d.x).toBeGreaterThan(width);
    }
  });

  it('measures the price axis from its labels', () => {
    const t = lineChart();
    const widest = Math.max(...texts(frame(t)).filter((d) => !d.text!.startsWith('t')).map((d) => d.text!.length));
    // Border 1, tick 5, padding 11 / 12 * 5 each side, 5 more, then rounded up to even.
    const expected = Math.ceil(1 + 5 + 2 * ((11 / 12) * 5) + 5 + widest * CHAR_WIDTH);
    expect(t.chart.priceScale('right').width()).toBe(expected + (expected % 2));
    expect(t.chart.priceScale('left').width()).toBe(0);

    t.line.applyOptions({ priceFormat: { type: 'price', minMove: 0.000001 } });
    expect(t.chart.priceScale('right').width()).toBeGreaterThan(expected + 2 * CHAR_WIDTH);
    expect(t.chart.paneSize().width).toBe(800 - t.chart.priceScale('right').width());
  });

  it('shows a left axis when its scale is visible', () => {
    const t = lineChart({ leftPriceScale: { visible: true }, rightPriceScale: { visible: false } });
    const left = t.chart.priceScale('left').width();
    expect(left).toBeGreaterThan(0);
    expect(t.chart.priceScale('right').width()).toBe(0);
    expect(t.line.options().priceScaleId).toBe('left');
    const price = texts(frame(t)).filter((d) => !d.text!.startsWith('t'));
    expect(price.length).toBeGreaterThan(2);
    for (const d of price) expect(d.textAlign).toBe('right');
  });

  it('labels the last value in the series’ colour, with its title beside it', () => {
    const t = lineChart({}, { lastValueVisible: true, title: 'EMA', color: '#ffee00' });
    const drawn = frame(t);
    const y = t.line.priceToCoordinate(bar(99).close)!;
    const labels = texts(drawn).filter((d) => d.y === y);
    expect(labels.map((d) => d.text)).toEqual(['199.00', 'EMA']);
    // Dark text on a light colour.
    for (const d of labels) expect(d.fillStyle).toBe('#000000');
    const boxes = drawn.filter((d) => d.op === 'fillRect' && d.fillStyle === 'rgb(255, 238, 0)');
    expect(boxes).toHaveLength(2);
    const edge = t.chart.paneSize().width;
    expect(boxes[0].x).toBe(edge);
    expect(boxes[1].x + boxes[1].width!).toBe(edge);

    t.line.applyOptions({ lastValueVisible: false, title: '' });
    expect(frame(t).filter((d) => d.fillStyle === 'rgb(255, 238, 0)')).toEqual([]);
  });

  it('writes the last value as a percentage on a percentage scale', () => {
    const t = lineChart({}, { lastValueVisible: true });
    t.chart.priceScale('right').applyOptions({ mode: PriceScaleMode.Percentage });
    const label = texts(frame(t)).find((d) => d.y === t.line.priceToCoordinate(bar(99).close));
    expect(label!.text).toMatch(/^\d+\.\d\d%$/);
  });

  it('draws the borders in their colours, unless hidden', () => {
    const t = lineChart({ timeScale: { borderColor: '#222222' } });
    const rects = frame(t).filter((d) => d.op === 'fillRect');
    const { width, height } = t.chart.paneSize();
    expect(rects).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ fillStyle: '#111111', x: width, y: 0, width: 1, height }),
        expect.objectContaining({ fillStyle: '#222222', x: 0, y: height, width: 800, height: 1 }),
      ]),
    );
    t.chart.applyOptions({ timeScale: { borderVisible: false }, rightPriceScale: { borderVisible: false } });
    t.runFrames();
    expect(frame(t).filter((d) => d.op === 'fillRect')).toEqual([]);
  });

  it('leaves no time axis when the time scale is hidden', () => {
    const t = lineChart({ timeScale: { visible: false } });
    expect(t.chart.timeScale().height()).toBe(0);
    expect(t.chart.paneSize().height).toBe(400);
  });

  it('measures an empty axis and honours a minimum', () => {
    const ctx = { measureText: (s: string) => ({ width: s.length * 7 }) } as CanvasRenderingContext2D;
    const font = { size: 12, family: 'x' };
    expect(priceAxisWidth(ctx, font, [])).toBe(56);
    expect(priceAxisWidth(ctx, font, [], 90)).toBe(90);
    expect(timeAxisHeight(12)).toBe(28);
    expect(timeAxisHeight(12, 40)).toBe(40);
  });
});
