/** The hovered series is drawn over the others, as the library's `hoveredSeriesOnTop` has it. */
import { AreaSeries, LineSeries } from 'lightweight-charts';
import { describe, expect, it } from 'vitest';
import { frameLog } from './testing/frameLog';
import { gestures } from './testing/gestures';
import { testChart, values } from './testing/testChart';

const RED = '#ff0000';
const BLUE = '#0000ff';
const PLAIN = { priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false };
const NAMES = { [RED]: 'red', [BLUE]: 'blue' };
/** The series' own draws: the grid and separators are other colours. */
const drawn = (t: ReturnType<typeof testChart>) => frameLog(t, NAMES).filter((entry) => entry === 'red' || entry === 'blue');

/** A red series under a blue one, which lies 40 higher. */
function chart(bottom: typeof LineSeries | typeof AreaSeries) {
  const t = testChart({ autoSize: true });
  const red = t.chart.addSeries(bottom, { ...PLAIN, color: RED, lineColor: RED, topColor: '#00ff00', bottomColor: '#00ff00' });
  red.setData(values(100));
  const blue = t.chart.addSeries(LineSeries, { ...PLAIN, color: BLUE });
  blue.setData(values(100).map((v) => ({ ...v, value: v.value + 40 })));
  t.runFrames();
  const input = gestures(t);
  const x = t.chart.timeScale().logicalToCoordinate(80 as never)!;
  const move = (y: number) => {
    input.move(x, y);
    t.runFrames();
  };
  return { ...t, red, move, onRed: () => move(red.priceToCoordinate(180)!), away: () => move(380) };
}

describe('the hovered series', () => {
  it('is drawn last while the pointer is on it, and back in its place after', () => {
    const t = chart(LineSeries);
    expect(drawn(t)).toEqual(['red', 'blue']);
    t.onRed();
    expect(drawn(t)).toEqual(['blue', 'red']);
    t.away();
    expect(drawn(t)).toEqual(['red', 'blue']);
  });

  it('asks for the whole chart to be drawn again only when that changes the order', () => {
    const t = chart(LineSeries);
    const draws = () => t.gl.calls.filter((call) => call.name === 'draw').length;
    t.gl.take();
    t.away();
    expect(draws()).toBe(0);
    t.onRed();
    expect(draws()).toBeGreaterThan(0);
  });

  it('has its top primitive views drawn over the others’', () => {
    const t = chart(LineSeries);
    const order: string[] = [];
    const primitive = (name: string) => ({ paneViews: () => [{ zOrder: () => 'top' as const, renderer: () => ({ draw: () => void order.push(name) }) }] });
    t.red.attachPrimitive(primitive('red'));
    t.chart.panes()[0].getSeries()[1].attachPrimitive(primitive('blue'));
    t.runFrames();
    order.length = 0;
    t.onRed();
    expect(order.slice(-2)).toEqual(['blue', 'red']);
  });

  it('raises only the line of an area series, leaving its fill below the others', () => {
    const t = chart(AreaSeries);
    const before = frameLog(t, NAMES).filter((entry) => ['red', 'blue', '#00ff00'].includes(entry));
    expect(before).toEqual(['#00ff00', 'red', 'blue']);
    t.onRed();
    const after = frameLog(t, NAMES).filter((entry) => ['red', 'blue', '#00ff00'].includes(entry));
    expect(after.slice(0, 3)).toEqual(before);
    expect(after.at(-1)).toBe('red');
  });
});
