import { LineSeries, PriceScaleMode } from 'lightweight-charts';
import { describe, expect, it } from 'vitest';
import { bar } from './model/testData';
import { CHAR_WIDTH, type Draw } from './testing/fakeHost';
import { at, testChart, values } from './testing/testChart';
import { drawPriceLabel, priceAxisWidth, timeAxisHeight } from './textLayer';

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
    const y = Math.round(t.line.priceToCoordinate(bar(99).close)!) + 0.5;
    const labels = texts(drawn).filter((d) => d.y === y);
    expect(labels.map((d) => d.text)).toEqual(['199.00', 'EMA']);
    // Dark text on a light colour.
    for (const d of labels) expect(d.fillStyle).toBe('#000000');
    const boxes = drawn.filter((d) => d.op === 'fill' && d.fillStyle === 'rgb(255, 238, 0)');
    expect(boxes).toHaveLength(2);
    const edge = t.chart.paneSize().width;
    expect(boxes[0].x).toBe(edge);
    // The title stops a pixel short of the edge, which the background parts from the axis.
    expect(boxes[1].x + boxes[1].width!).toBe(edge - 1);
    expect(drawn).toContainEqual(expect.objectContaining({ op: 'fillRect', x: edge - 1, width: 1, height: 17, fillStyle: '#FFFFFF' }));
    // Both boxes are the library's: 17 px at this font, rounded away from the edge, and as wide as digits of 0 make them.
    const corners = t.contextOf(t.parts().textCanvas).log.filter((c) => c.name === 'roundRect').slice(-2);
    expect(corners.map((c) => c.args.slice(3))).toEqual([[17, [0, 2, 2, 0]], [17, [2, 0, 0, 2]]]);

    t.line.applyOptions({ lastValueVisible: false, title: '' });
    expect(frame(t).filter((d) => d.fillStyle === 'rgb(255, 238, 0)')).toEqual([]);
  });

  it('writes the last value as a percentage on a percentage scale', () => {
    const t = lineChart({}, { lastValueVisible: true });
    t.chart.priceScale('right').applyOptions({ mode: PriceScaleMode.Percentage });
    const label = texts(frame(t)).find((d) => d.y === Math.round(t.line.priceToCoordinate(bar(99).close)!) + 0.5);
    expect(label!.text).toMatch(/^\d+\.\d\d%$/);
  });

  it('draws the borders in their colours, unless hidden', () => {
    const t = lineChart({ timeScale: { borderColor: '#222222' } });
    const rects = frame(t).filter((d) => d.op === 'fillRect');
    const { width, height } = t.chart.paneSize();
    expect(rects).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ fillStyle: '#111111', x: width, y: 0, width: 1, height }),
        // Under the pane and the corner of the price axis' border, not under the price axis.
        expect.objectContaining({ fillStyle: '#222222', x: 0, y: height, width: width + 1, height: 1 }),
      ]),
    );
    t.chart.applyOptions({ timeScale: { borderVisible: false }, rightPriceScale: { borderVisible: false } });
    t.runFrames();
    expect(frame(t).filter((d) => d.op === 'fillRect')).toEqual([]);
  });

  it('runs the time axis’ border one pixel into each bordered price axis’ corner', () => {
    const t = lineChart({ leftPriceScale: { visible: true }, timeScale: { borderColor: '#222222' } });
    const border = () => frame(t).find((d) => d.op === 'fillRect' && d.fillStyle === '#222222')!;
    const left = t.chart.priceScale('left').width();
    const pane = t.chart.paneSize().width;
    expect(border()).toMatchObject({ x: left - 1, width: pane + 2 });
    t.chart.priceScale('left').applyOptions({ borderVisible: false });
    t.chart.priceScale('right').applyOptions({ borderVisible: false });
    t.runFrames();
    expect(border()).toMatchObject({ x: left, width: pane });
  });

  it('leaves no time axis when the time scale is hidden', () => {
    const t = lineChart({ timeScale: { visible: false } });
    expect(t.chart.timeScale().height()).toBe(0);
    expect(t.chart.paneSize().height).toBe(400);
  });

  it('measures digits as zeros, so that a price axis keeps its width as the digits change', () => {
    // A font whose 1 is narrow and whose 8 is wide.
    const widths: Record<string, number> = { '0': 6, '1': 4, '8': 9 };
    const measureText = (s: string) => ({ width: [...s].reduce((w, c) => w + (widths[c] ?? 6), 0) });
    const ctx = { measureText, save() {}, restore() {} } as unknown as CanvasRenderingContext2D;
    const font = { size: 11, family: 'x' };
    expect(priceAxisWidth(ctx, font, ['888888888'])).toBe(priceAxisWidth(ctx, font, ['000000000']));
    // The 1 is measured as itself, as in the library.
    expect(priceAxisWidth(ctx, font, ['111111111'])).toBeLessThan(priceAxisWidth(ctx, font, ['000000000']));
  });

  it('centres a price mark and a label on their glyphs, not on the font box', () => {
    const t = lineChart({}, { lastValueVisible: true });
    const text = t.contextOf(t.parts().textCanvas) as unknown as { measureText(s: string): object };
    const flat = text.measureText.bind(text);
    const before = texts(frame(t)).filter((d) => !d.text!.startsWith('t'));
    text.measureText = (s) => ({ ...flat(s), actualBoundingBoxAscent: 5, actualBoundingBoxDescent: 3 });
    const after = texts(frame(t)).filter((d) => !d.text!.startsWith('t'));
    expect(after.map((d) => d.text)).toEqual(before.map((d) => d.text));
    expect(after.map((d, i) => d.y - before[i].y)).toEqual(before.map(() => 1));
  });

  it('gives a primitive’s price label a tick only on an axis that shows ticks', () => {
    const t = lineChart();
    const view = { coordinate: () => 100, text: () => 'mine', textColor: () => '#010203', backColor: () => '#040506' };
    t.line.attachPrimitive({ priceAxisViews: () => [view] });
    const ticks = () => frame(t).filter((d) => d.op === 'fillRect' && d.fillStyle === '#010203');
    expect(ticks()).toEqual([]);
    t.chart.priceScale('right').applyOptions({ ticksVisible: true });
    expect(ticks()).toHaveLength(1);
  });

  it('writes a label from its middle, whatever the canvas was left with', () => {
    const t = testChart(OPTIONS);
    const ctx = t.host.context2d(t.host.createElement('canvas'))!;
    ctx.textBaseline = 'alphabetic';
    let baseline = '';
    ctx.fillText = () => void (baseline = ctx.textBaseline);
    drawPriceLabel(ctx, 1, { size: 11, family: 'x' }, { text: 'High', textColor: '#fff', backColor: '#000', side: 'right', edge: 100, y: 50, separator: '#000' });
    expect(baseline).toBe('middle');
  });

  it('measures an empty axis and honours a minimum', () => {
    const ctx = { measureText: (s: string) => ({ width: s.length * 7 }), save() {}, restore() {} } as unknown as CanvasRenderingContext2D;
    const font = { size: 12, family: 'x' };
    expect(priceAxisWidth(ctx, font, [])).toBe(56);
    expect(priceAxisWidth(ctx, font, [], 90)).toBe(90);
    expect(timeAxisHeight(12)).toBe(28);
    expect(timeAxisHeight(12, 40)).toBe(40);
  });
});
