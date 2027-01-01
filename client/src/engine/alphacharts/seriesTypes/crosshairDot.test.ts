import { describe, expect, it } from 'vitest';
import type { Row } from '../../webgl/model/dataStore';
import type { Time } from '../../webgl/model/types';
import { SERIES_DEFAULTS } from '../../webgl/options';
import { recorder } from '../testing/seriesView';
import { drawCrosshairDots, type DotSeries } from './crosshairDot';

const row = (time: number, value: number, item: object = {}): Row => ({
  time: time as Time,
  open: value,
  high: value,
  low: value,
  close: value,
  item: { time: time as Time, value, ...item },
});

const view = {
  timeToX: (ms: number) => ms / 1000,
  priceToY: (price: number, scale?: string) => (scale === 'left' ? 300 - price : 200 - price),
} as never;

const series = (options: object = {}, kind: DotSeries['kind'] = 'Line'): DotSeries => ({
  kind,
  options: {
    ...SERIES_DEFAULTS,
    color: '#2962ff',
    priceScaleId: 'right',
    crosshairMarkerRadius: 4,
    crosshairMarkerBorderWidth: 2,
    crosshairMarkerBorderColor: '',
    crosshairMarkerBackgroundColor: '',
    ...options,
  },
  rows: [row(10, 50), row(20, 80)],
});

function draw(one: DotSeries, time: number | undefined = 20) {
  const canvas = recorder();
  drawCrosshairDots(canvas.ctx, view, [one], time as Time | undefined, '#101010');
  const colours = canvas.named('fill').map((c) => c.state.fillStyle);
  return canvas.named('arc').map((c, i) => [...c.args.slice(0, 3), colours[i]]);
}

describe('the crosshair’s dot', () => {
  it('is at the crosshair’s bar and value, ringed in the chart’s background', () => {
    expect(draw(series())).toEqual([
      [20, 120, 6, '#101010'],
      [20, 120, 4, '#2962ff'],
    ]);
  });

  it('takes the radius, border and background the series gives', () => {
    const look = { crosshairMarkerRadius: 7, crosshairMarkerBorderWidth: 1, crosshairMarkerBorderColor: '#111111', crosshairMarkerBackgroundColor: '#222222' };

    expect(draw(series(look))).toEqual([
      [20, 120, 8, '#111111'],
      [20, 120, 7, '#222222'],
    ]);
    expect(draw(series({ crosshairMarkerBorderWidth: 0 }))).toEqual([[20, 120, 4, '#2962ff']]);
  });

  it('is on the series’ own scale, on lines, areas and baselines only', () => {
    expect(draw(series({ priceScaleId: 'left', crosshairMarkerBorderWidth: 0 }))[0][1]).toBe(220);
    expect(draw(series({}, 'Area'))).toHaveLength(2);
    expect(draw(series({ baseValue: { type: 'price', price: 0 } }, 'Baseline'))).toHaveLength(2);
    expect(draw(series({}, 'Histogram'))).toEqual([]);
  });

  it('is absent when turned off, the series is hidden, the crosshair has left or the series has no bar there', () => {
    expect(draw(series({ crosshairMarkerVisible: false }))).toEqual([]);
    expect(draw(series({ visible: false }))).toEqual([]);
    const canvas = recorder();
    drawCrosshairDots(canvas.ctx, view, [series()], undefined, '#101010');
    expect(canvas.calls).toEqual([]);
    expect(draw(series(), 15)).toEqual([]);
  });
});
