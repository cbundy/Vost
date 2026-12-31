import { ColorType, CrosshairMode, LineSeries, LineStyle } from 'lightweight-charts';
import { describe, expect, it, vi } from 'vitest';
import { HOUR, T0 } from '../model/testData';
import { interactiveChart } from '../testing/interactiveChart';
import { at } from '../testing/testChart';
import { formatCrosshairTime } from './crosshairTime';

const drawn = (t: ReturnType<typeof interactiveChart>) => {
  t.runFrames();
  return t.parts().overlay.take().filter((d) => d.op !== 'clearRect');
};
const texts = (draws: ReturnType<typeof drawn>) => draws.filter((d) => d.op === 'fillText').map((d) => d.text);

describe('the crosshair overlay', () => {
  it('draws the lines in their style, the price and time labels and the markers', () => {
    const format = vi.fn((time: number) => `at ${time}`);
    const t = interactiveChart({
      crosshair: { vertLine: { color: '#ff0000' }, horzLine: { color: '#00ff00', width: 3, style: LineStyle.Dotted, labelBackgroundColor: '#eeeeee' } },
      localization: { timeFormatter: format as never },
    });
    const x = t.xOf(450);
    t.move(x, 100);
    const draws = drawn(t);
    const [vertical, horizontal, secondVertical] = draws.filter((d) => d.op === 'stroke');
    expect(vertical).toMatchObject({ fillStyle: '#ff0000', lineWidth: 1, dash: [6, 6], path: [[x + 0.5, 0], [x + 0.5, t.separator]] });
    expect(horizontal).toMatchObject({ fillStyle: '#00ff00', lineWidth: 3, dash: [3, 3] });
    expect(horizontal.path!.map(([px]) => px)).toEqual([0, t.width]);
    // The vertical line crosses every pane; the horizontal one only the pointer's.
    expect(secondVertical.path![0]).toEqual([x + 0.5, t.second]);
    expect(draws.filter((d) => d.op === 'stroke')).toHaveLength(3);

    // Magnet mode, the default, holds the line at the close, and the label says so.
    expect(Math.abs(horizontal.path![0][1] - t.line.priceToCoordinate(550)!)).toBeLessThanOrEqual(1);
    const price = t.line.priceFormatter().format(550);
    expect(texts(draws)).toEqual([price, `at ${T0 + 450 * HOUR}`]);
    // Black text on a light label.
    expect(draws.find((d) => d.text === price)).toMatchObject({ fillStyle: '#000000', textAlign: 'left' });
    const boxes = draws.filter((d) => d.op === 'fill' && d.radius === undefined);
    // The price's box as tall as the library's, and the time's under its axis' border.
    expect(boxes[0]).toMatchObject({ fillStyle: 'rgb(238, 238, 238)', x: t.width, height: 21 });
    expect(boxes).toHaveLength(2);

    // A marker on each series: a ring in the background colour, then the dot in the series' colour.
    const dots = draws.filter((d) => d.op === 'fill' && d.radius !== undefined);
    expect(dots.map((d) => [d.radius, d.fillStyle])).toEqual([[6, '#FFFFFF'], [4, '#2196f3'], [6, '#FFFFFF'], [4, '#2196f3']]);
    expect(dots[0].x).toBe(x);
    expect(dots[0].y).toBeCloseTo(t.line.priceToCoordinate(550)!);
  });

  it('puts no marker on a series that wants none, and no label that is turned off', () => {
    const t = interactiveChart({ crosshair: { vertLine: { labelVisible: false }, horzLine: { visible: false, labelVisible: false } } });
    t.line.applyOptions({ crosshairMarkerVisible: false });
    t.study.applyOptions({ crosshairMarkerVisible: false });
    t.move(200, 100);
    const draws = drawn(t);
    expect(draws.map((d) => d.op)).toEqual(['stroke', 'stroke']);
  });

  it('draws nothing when hidden, while the events go on', () => {
    const t = interactiveChart({ crosshair: { mode: CrosshairMode.Hidden } });
    t.move(200, 100);
    expect(drawn(t)).toEqual([]);
    expect(t.lastMove().point).toEqual({ x: 200, y: 100 });
  });

  it('labels each visible price axis in that scale’s format', () => {
    const t = interactiveChart({ leftPriceScale: { visible: true } });
    const other = t.chart.addSeries(LineSeries, { priceScaleId: 'left', priceFormat: { type: 'price', precision: 4, minMove: 0.0001 } });
    other.setData([{ time: at(T0), value: 1 }, { time: at(T0 + 499 * HOUR), value: 2 }]);
    t.settle();
    t.move(t.chart.priceScale('left').width() + 100, 60);
    const labels = texts(drawn(t)).slice(0, 2);
    expect(labels[0]).toMatch(/^\d+\.\d{4}$/);
    expect(labels[1]).toMatch(/^\d+\.\d{2}$/);
  });

  it('takes changed options at once, and is left out of a screenshot', () => {
    const t = interactiveChart({ layout: { background: { type: ColorType.Solid, color: '#000000' } } });
    t.move(200, 100);
    drawn(t);
    t.chart.applyOptions({ crosshair: { vertLine: { color: '#abcdef' } } });
    expect(drawn(t).filter((d) => d.op === 'stroke')[0].fillStyle).toBe('#abcdef');
    const shot = t.chart.takeScreenshot();
    expect(t.contextOf(shot).draws.map((d) => d.image)).not.toContain(t.parts().overlayCanvas);
    expect(t.chart.options().crosshair.vertLine).toMatchObject({ color: '#abcdef', width: 1, visible: true });
  });
});

describe('the crosshair’s time label', () => {
  const localization = { locale: 'en-US', dateFormat: "dd MMM 'yy" };
  const time = Date.UTC(2026, 0, 5, 14, 7, 9) / 1000;

  it('is the library’s date, with the time when the axis shows it', () => {
    expect(formatCrosshairTime(time, localization, { timeVisible: false, secondsVisible: true })).toBe("05 Jan '26");
    expect(formatCrosshairTime(time, localization, { timeVisible: true, secondsVisible: false })).toBe("05 Jan '26   14:07");
    expect(formatCrosshairTime(time, localization, { timeVisible: true, secondsVisible: true })).toBe("05 Jan '26   14:07:09");
    expect(formatCrosshairTime(time, { ...localization, dateFormat: 'yyyy-MM-dd' }, { timeVisible: false, secondsVisible: true })).toBe('2026-01-05');
  });
});
