/** lightweight-charts' own series markers on an engine series: the primitive is the library's, the host is the engine's. */
import { CandlestickSeries, createSeriesMarkers, type Logical, type SeriesMarker, type SeriesMarkerBar, type Time } from 'lightweight-charts';
import { describe, expect, it, vi } from 'vitest';
import { bar } from './model/testData';
import { sinceClear } from './testing/frameLog';
import { gestures } from './testing/gestures';
import { at, ohlc, testChart } from './testing/testChart';

const BARS = 30;

function chart() {
  const t = testChart({ autoSize: true, timeScale: { barSpacing: 20 } });
  const series = t.chart.addSeries(CandlestickSeries, { priceLineVisible: false });
  series.setData(ohlc(BARS));
  t.runFrames();
  const xOf = (i: number) => t.chart.timeScale().logicalToCoordinate(i as Logical)!;
  const yOf = (price: number) => series.priceToCoordinate(price)!;
  /** What the next frame draws in `color` on the pane's 2D layers. */
  function drawn(color: string) {
    t.gl.take();
    t.chart.applyOptions({});
    t.runFrames();
    return t.gl.calls
      .filter((c) => c.name === 'textureSource')
      .flatMap((c) => sinceClear(t.contextOf(c.source as object).draws))
      .filter((d) => d.fillStyle === color);
  }
  return { ...t, series, xOf, yOf, drawn };
}

const marker = (i: number, rest: Omit<SeriesMarkerBar<Time>, 'time'>): SeriesMarker<Time> => ({ time: at(bar(i).time), ...rest });

/** The middle of a filled shape. */
const middle = (path: [number, number][]) => {
  const xs = path.map(([x]) => x);
  const ys = path.map(([, y]) => y);
  return { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
};

describe('the library’s series markers', () => {
  it('draws arrows, circles, squares and text above, below and in their bars', () => {
    const t = chart();
    createSeriesMarkers(t.series, [
      marker(5, { position: 'aboveBar', shape: 'arrowDown', color: '#110000', text: 'sell' }),
      marker(10, { position: 'belowBar', shape: 'arrowUp', color: '#220000', text: 'buy' }),
      marker(15, { position: 'inBar', shape: 'circle', color: '#330000' }),
      marker(20, { position: 'aboveBar', shape: 'square', color: '#440000' }),
    ]);
    const [sellText, sell] = t.drawn('#110000');
    expect([sellText.op, sellText.text, sell.op]).toEqual(['fillText', 'sell', 'fill']);
    expect(middle(sell.path!).x).toBeCloseTo(t.xOf(5), -0.5);
    expect(Math.max(...sell.path!.map(([, y]) => y))).toBeLessThan(t.yOf(bar(5).high));
    expect(sellText.y).toBeLessThan(middle(sell.path!).y);

    const [buyText, buy] = t.drawn('#220000');
    expect([buyText.text, buy.op]).toEqual(['buy', 'fill']);
    expect(middle(buy.path!).x).toBeCloseTo(t.xOf(10), -0.5);
    expect(Math.min(...buy.path!.map(([, y]) => y))).toBeGreaterThan(t.yOf(bar(10).low));
    expect(buyText.y).toBeGreaterThan(middle(buy.path!).y);

    const [circle] = t.drawn('#330000');
    expect(circle.radius).toBeGreaterThan(0);
    expect(circle.x).toBeCloseTo(t.xOf(15), -0.5);
    expect(circle.y).toBeCloseTo(t.yOf(bar(15).close));

    const [square] = t.drawn('#440000');
    expect(square.op).toBe('fillRect');
    expect(square.x + square.width! / 2).toBeCloseTo(t.xOf(20), -0.5);
    expect(square.y + square.height!).toBeLessThan(t.yOf(bar(20).high));
  });

  it('replaces them, makes room for them on the scale and clears them', () => {
    const t = chart();
    const top = bar(BARS - 1).high;
    const bare = t.yOf(top);
    const markers = createSeriesMarkers(t.series, []);
    markers.setMarkers([marker(BARS - 1, { position: 'aboveBar', shape: 'circle', color: '#110000' })]);
    expect(t.drawn('#110000')).toHaveLength(1);
    const roomy = t.yOf(top);
    expect(roomy).toBeGreaterThan(bare);
    expect(t.drawn('#110000')[0].y).toBeGreaterThan(0);

    markers.setMarkers([marker(2, { position: 'belowBar', shape: 'circle', color: '#220000' })]);
    expect(t.drawn('#110000')).toEqual([]);
    expect(t.drawn('#220000')).toHaveLength(1);
    expect(t.yOf(top)).toBe(bare);

    markers.setMarkers([]);
    expect(t.drawn('#220000')).toEqual([]);
    expect(t.yOf(bar(0).low)).toBeCloseTo(chart().yOf(bar(0).low));
  });

  it('follows new data, and reports the marker under the pointer', () => {
    const t = chart();
    createSeriesMarkers(t.series, [marker(BARS, { position: 'inBar', shape: 'square', color: '#110000', id: 'trade' })]);
    t.series.update({ ...bar(BARS), time: at(bar(BARS).time) });
    const [square] = t.drawn('#110000');
    expect(square.x + square.width! / 2).toBeCloseTo(t.xOf(BARS), -0.5);
    const moved = vi.fn();
    t.chart.subscribeCrosshairMove(moved);
    gestures(t).move(t.xOf(BARS), t.yOf(bar(BARS).close));
    expect(moved.mock.lastCall![0]).toMatchObject({ hoveredSeries: t.series, hoveredObjectId: 'trade', hoveredInfo: { objectKind: 'series-marker' } });
  });
});
