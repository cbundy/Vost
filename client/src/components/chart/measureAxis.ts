/** The measure's marks on the two axes: a band between its points and a chip at each. */
import type { IChartApiBase, IPrimitivePaneRenderer, IPrimitivePaneView, Time } from 'lightweight-charts';
import { timeToLogical } from '../../lib/drawingGeometry';
import type { Anchor } from '../../lib/drawings';
import { chartTheme, mix, rgba, theme, themeFont } from '../../lib/theme';
import { measure, measureColor, measureDirection } from './tools/measure';
import type { MainSeriesApi } from './mainSeries';

/** What the axis views need of a shown measure, read at paint time; null when none is marked. */
export type AxisMeasure = {
  chart: IChartApiBase<Time>;
  series: MainSeriesApi;
  times: readonly number[];
  anchors: readonly Anchor[];
  tickSize: number | undefined;
} | null;

type Ctx = CanvasRenderingContext2D;
type Size = { width: number; height: number };

const PRICE_CHIP_HEIGHT = 18;
const TIME_CHIP_HEIGHT = 22;
const CHIP_PAD = 9;

const view = (zOrder: 'bottom' | 'normal', get: () => AxisMeasure, paint: (ctx: Ctx, size: Size, m: NonNullable<AxisMeasure>, color: string) => void): IPrimitivePaneView => {
  const renderer: IPrimitivePaneRenderer = {
    draw: (target) =>
      target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
        const m = get();
        if (!m) return;
        ctx.save();
        paint(ctx, mediaSize, m, measureColor(measureDirection(m.anchors, m.tickSize)));
        ctx.restore();
      }),
  };
  return { zOrder: () => zOrder, renderer: () => renderer };
};

const chip = (ctx: Ctx, color: string, x: number, y: number, width: number, height: number) => {
  ctx.beginPath();
  ctx.roundRect(x + 0.5, y + 0.5, width - 1, height - 1, 4);
  // Opaque, so the scale's own labels do not show through.
  ctx.fillStyle = mix(color, chartTheme.background, 0.2);
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = rgba(color, 0.4);
  ctx.stroke();
};

/** The chip text's ink: a dark shade of the direction colour on a light ground, a light one on a dark ground. */
const ink = (color: string) => mix(color, theme.text, 0.6);

const chipText = (ctx: Ctx) => {
  ctx.font = `600 11px ${themeFont().ui}`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
};

const timeXs = (m: NonNullable<AxisMeasure>) =>
  (measure.axisLabels!(m.anchors, {}, false).time ?? []).map((t) => ({ t, x: m.chart.timeScale().logicalToCoordinate(timeToLogical(m.times, t) as never) as number | null }));

const priceYs = (m: NonNullable<AxisMeasure>) =>
  (measure.axisLabels!(m.anchors, {}, false).price ?? []).map((p) => ({ p, y: m.series.priceToCoordinate(p) as number | null }));

/** The price and time axis pane views: the bands under the scales' labels, the chips over them (the crosshair's stay on top). */
export function measureAxisViews(get: () => AxisMeasure): { price: readonly IPrimitivePaneView[]; time: readonly IPrimitivePaneView[] } {
  const priceBand = view('bottom', get, (ctx, size, m, color) => {
    const [a, b] = priceYs(m);
    if (a.y === null || b.y === null) return;
    ctx.fillStyle = rgba(color, 0.08);
    ctx.fillRect(0, Math.min(a.y, b.y), size.width, Math.abs(b.y - a.y));
  });
  const priceChips = view('normal', get, (ctx, size, m, color) => {
    chipText(ctx);
    for (const { p, y } of priceYs(m)) {
      if (y === null) continue;
      chip(ctx, color, 0, y - PRICE_CHIP_HEIGHT / 2, size.width, PRICE_CHIP_HEIGHT);
      ctx.fillStyle = ink(color);
      ctx.fillText(m.series.priceFormatter().format(p), CHIP_PAD, y);
    }
  });
  const timeBand = view('bottom', get, (ctx, size, m, color) => {
    const [a, b] = timeXs(m);
    if (a.x === null || b.x === null) return;
    ctx.fillStyle = rgba(color, 0.08);
    ctx.fillRect(Math.min(a.x, b.x), 0, Math.abs(b.x - a.x), size.height);
  });
  const timeChips = view('normal', get, (ctx, size, m, color) => {
    chipText(ctx);
    const format = m.chart.options().localization.timeFormatter;
    const height = Math.min(TIME_CHIP_HEIGHT, size.height);
    for (const { t, x } of timeXs(m)) {
      if (x === null) continue;
      const text = format ? format(t as Time) : String(t);
      const width = Math.ceil(ctx.measureText(text).width) + CHIP_PAD * 2;
      // A point by the edge of the scale keeps its whole chip on it; one scrolled off takes its chip along.
      const left = x >= 0 && x <= size.width ? Math.max(0, Math.min(x - width / 2, size.width - width)) : x - width / 2;
      chip(ctx, color, left, (size.height - height) / 2, width, height);
      ctx.fillStyle = ink(color);
      ctx.fillText(text, left + CHIP_PAD, size.height / 2);
    }
  });
  return { price: [priceBand, priceChips], time: [timeBand, timeChips] };
}
