/**
 * The series looks FerroChart has no equivalent for, as drawing commands for the adapter's layer on a pane: curved and
 * per point coloured lines, the fills under a curve, point markers, candles and bars with colours of their own, the
 * last value line and the crosshair's dots. Paths, widths and colours are the WebGL engine's, which are
 * lightweight-charts'. A polygon here must be convex: FerroChart fills one as a fan from its first point.
 */
import type { PluginCommand } from '@ferrochart/core';
import { LineStyle, LineType, type PriceLineSource } from 'lightweight-charts';
import type { Area } from '../adapter/paneViews';
import { barRects } from '../webgl/geometry/bars';
import { candleRects, type RectSink } from '../webgl/geometry/candles';
import { parseColor } from '../webgl/geometry/color';
import { dashPattern } from '../webgl/geometry/dash';
import { clip, colorAt, splitAtBase, type Gradient } from '../webgl/geometry/fill';
import { seriesLineWidth } from '../webgl/geometry/line';
import { buildRuns, type Run } from '../webgl/geometry/path';
import { deviceLineWidth, snapCenter } from '../webgl/geometry/pixel';
import { dashRun } from '../webgl/geometry/stroke';
import type { Row } from '../webgl/model/dataStore';
import { lowerBound, type DataItem, type Time } from '../webgl/model/types';
import { barColor } from '../webgl/seriesViews';
import { cssColor, lineStyle, type DrawnKind } from './look';

/** A pane as the frame being built draws it. Coordinates are the canvas', in CSS pixels. */
export interface PaneView {
  rect: Area;
  x(time: Time): number | null;
  /** Where the series at hand has a price; null where it has no place. */
  y(price: number): number | null;
  barSpacing: number;
  dpr: number;
}

type Options = Record<string, any>;

/** The tallest a band of a gradient is, and the most bands a fill is cut into, which wins on a tall fill. */
const BAND_HEIGHT = 4;
const MAX_BANDS = 64;

/** `PriceLineSource.LastVisible`, which is not among the constants the engines take from the library at run time. */
const LAST_VISIBLE: PriceLineSource = 1;

const hasLine = (kind: DrawnKind) => kind === 'Line' || kind === 'Area' || kind === 'Baseline';

const paint = (color: unknown) => cssColor(color) ?? 'transparent';

/** The colours an item can have of its own which FerroChart does not draw. */
const OWN_COLORS: Partial<Record<DrawnKind, readonly string[]>> = {
  Candlestick: ['color', 'borderColor', 'wickColor'],
  Bar: ['color'],
  Line: ['color'],
  Area: ['lineColor'],
};

export const hasOwnColors = (kind: DrawnKind, item: DataItem): boolean =>
  !!OWN_COLORS[kind]?.some((key) => typeof item[key] === 'string' && item[key]);

/**
 * Whether FerroChart cannot draw the series as it is to look, and the adapter draws its line, or all of its candles or
 * bars. `ownColors` is whether an item has colours of its own.
 */
export function drawnByAdapter(kind: DrawnKind, options: Options, ownColors: boolean): boolean {
  if (hasLine(kind)) return options.lineType === LineType.Curved || ownColors;
  if (kind === 'Bar') return ownColors;
  if (kind !== 'Candlestick') return false;
  const { upColor, downColor, wickVisible, wickUpColor, wickDownColor, borderVisible, borderUpColor, borderDownColor } = options;
  const differ = (up: unknown, down: unknown) => up !== upColor || down !== downColor;
  return ownColors || !wickVisible || differ(wickUpColor, wickDownColor) || (borderVisible && differ(borderUpColor, borderDownColor));
}

/**
 * The rows with something in the plot, and two more to either side: a line runs off the plot's edges, and the curve to
 * a point depends on the two around it.
 */
function inPlot(rows: readonly Row[], { rect, x }: PaneView): readonly Row[] {
  const before = (edge: number) => lowerBound(rows.length, (i) => x(rows[i].time)! < edge);
  return rows.slice(Math.max(0, before(rect.x) - 2), before(rect.x + rect.width) + 2);
}

/** A row that has a place, and where that is. */
interface Placed {
  row: Row;
  x: number;
  y: number;
}

function placed(rows: readonly Row[], view: PaneView): Placed[] {
  return rows.flatMap((row) => {
    const [x, y] = [view.x(row.time), view.y(row.close)];
    return x === null || y === null ? [] : [{ row, x, y }];
  });
}

const circle = (x: number, y: number, radius: number, color: string) =>
  ({ type: 'icon', shape: 'circle', x, y, size: radius * 2, color }) as const;

/** The paths of a series' line, in CSS pixels, each segment with its colour. */
function runs(kind: DrawnKind, options: Options, points: readonly Placed[], view: PaneView): Run[] {
  const { dpr, barSpacing } = view;
  const colorKey = kind === 'Line' ? 'color' : kind === 'Area' ? 'lineColor' : null;
  const traced = buildRuns(
    points.map(({ row, x, y }) => ({ x, y, color: colorKey ? (row.item[colorKey] as string | undefined) || undefined : undefined })),
    {
      lineType: options.lineType ?? LineType.Simple,
      color: kind === 'Area' ? options.lineColor : options.color,
      width: seriesLineWidth(options.lineWidth, dpr),
      barSpacing,
      dpr,
    },
  );
  return traced.map((run) => ({ points: run.points.map((p) => ({ x: p.x / dpr, y: p.y / dpr })), colors: run.colors }));
}

/**
 * A run as one polyline for each stretch of a colour, or for each dash: FerroChart starts its own dashes again on every
 * segment, which draws a curve of short ones solid. It joins no segments either, so an opaque line gets lightweight-charts'
 * round joins as dots; a translucent one does not, as they would show darker than it.
 */
function strokes(run: Run, options: Options): PluginCommand[] {
  const pattern = dashPattern(options.lineStyle ?? LineStyle.Solid, options.lineWidth);
  return (pattern ? dashRun(run, pattern) : [run]).flatMap(({ points, colors }) => {
    const commands: PluginCommand[] = [];
    let from = 0;
    for (let i = 1; i <= colors.length; i++) {
      if (i < colors.length && colors[i] === colors[from]) continue;
      const color = paint(colors[from]);
      commands.push({ type: 'polyline', points: points.slice(from, i + 1), color, width: options.lineWidth });
      from = i;
    }
    let dotted = points[0];
    for (let i = 1; i < colors.length; i++) {
      const color = paint(colors[i]);
      // Pieces shorter than a pixel share a dot, as one covers the joints next to it.
      const near = Math.hypot(points[i].x - dotted.x, points[i].y - dotted.y) < 1 && colors[i] === colors[i - 1];
      if (near || parseColor(color)[3] !== 1) continue;
      commands.push(circle(points[i].x, points[i].y, options.lineWidth / 2, color));
      dotted = points[i];
    }
    return commands;
  });
}

/** A gradient's colour at a height, as CSS. */
function shade(gradient: Gradient, y: number): string {
  const [r, g, b, a] = colorAt(gradient, y);
  const channel = (value: number) => Math.round(a ? (value / a) * 255 : 0);
  return `rgba(${channel(r)}, ${channel(g)}, ${channel(b)}, ${Math.round(a * 1000) / 1000})`;
}

/**
 * The fill between the segments on one side of `base` and the base, as bands of one colour each. In a band, the
 * segments wholly past it share one rectangle; only those that cross it take a shape each.
 */
function bandFill(segments: readonly Run['points'][], base: number, gradient: Gradient, above: boolean, view: PaneView): PluginCommand[] {
  const { rect, dpr } = view;
  const ys = segments.flatMap(([a, b]) => [a.y, b.y]);
  const reach = ys.reduce((far, y) => (above ? Math.min(far, y) : Math.max(far, y)), base);
  const top = Math.max(rect.y, above ? reach : base);
  const bottom = Math.min(rect.y + rect.height, above ? base : reach);
  if (!(bottom > top)) return [];
  const count = Math.min(MAX_BANDS, Math.ceil((bottom - top) / BAND_HEIGHT));
  // On device pixels, so that neighbouring bands neither overlap nor leave a gap.
  const edge = (i: number) => Math.round((top + ((bottom - top) * i) / count) * dpr) / dpr;

  const commands: PluginCommand[] = [];
  for (let band = 0; band < count; band++) {
    const [t, u] = [edge(band), edge(band + 1)];
    if (u <= t) continue;
    const color = shade(gradient, (t + u) / 2);
    // The rectangle being gathered, from one x to another.
    let full = null as [number, number] | null;
    const close = () => {
      if (full) commands.push({ type: 'polygon', color, points: [[full[0], t], [full[1], t], [full[1], u], [full[0], u]] });
      full = null;
    };
    for (const [a, b] of segments) {
      const [high, low] = [Math.min(a.y, b.y), Math.max(a.y, b.y)];
      // Wholly on the base's side of the band.
      if (above ? low <= t && base >= u : high >= u && base <= t) {
        if (full && full[1] !== a.x) close();
        full = [full?.[0] ?? a.x, b.x];
        continue;
      }
      close();
      if (above ? high >= u : low <= t) continue;
      const shape = clip(clip([a, b, { x: b.x, y: base }, { x: a.x, y: base }], t, (y) => y >= t), u, (y) => y <= u);
      if (shape.length > 2) commands.push({ type: 'polygon', color, points: shape.map((p): [number, number] => [p.x, p.y]) });
    }
    close();
  }
  return commands;
}

const segmentsOf = (run: Run) => run.colors.map((_, i) => [run.points[i], run.points[i + 1]]);

/** The fills of a curved area or baseline series, as `geometry/area.ts` and `geometry/baseline.ts` colour them. */
function curveFills(kind: DrawnKind, options: Options, lines: readonly Run[], baseY: number | null, view: PaneView): PluginCommand[] {
  const { y, height } = view.rect;
  const bottom = y + height;
  const gradient = (from: string, to: string, top: number, end: number): Gradient => ({
    top,
    bottom: end,
    from: parseColor(paint(from)),
    to: parseColor(paint(to)),
  });
  if (kind === 'Area') {
    const fill = gradient(options.topColor, options.bottomColor, y, bottom);
    return bandFill(lines.flatMap(segmentsOf), bottom, fill, true, view);
  }
  if (baseY === null) return [];
  const segments = lines.flatMap(segmentsOf);
  const stop = Math.min(bottom, Math.max(y, baseY));
  const isAbove = ([a, b]: Run['points']) => (a.y + b.y) / 2 <= baseY;
  return [
    ...bandFill(segments.filter(isAbove), baseY, gradient(options.topFillColor1, options.topFillColor2, y, stop), true, view),
    ...bandFill(
      segments.filter((s) => !isAbove(s)),
      baseY,
      gradient(options.bottomFillColor1, options.bottomFillColor2, stop, bottom),
      false,
      view,
    ),
  ];
}

/** A line, area or baseline series' curve fills, line and point markers, each only where FerroChart does not draw it. */
function lineCommands(kind: DrawnKind, options: Options, rows: readonly Row[], own: boolean, view: PaneView): PluginCommand[] {
  const curved = options.lineType === LineType.Curved;
  const filled = curved && kind !== 'Line';
  const stroked = own && options.lineVisible !== false;
  if (!filled && !stroked && !options.pointMarkersVisible) return [];
  const points = placed(inPlot(rows, view), view);
  const commands: PluginCommand[] = [];

  if (filled || stroked) {
    let lines = runs(kind, options, points, view);
    let baseY: number | null = null;
    if (kind === 'Baseline') {
      baseY = view.y(options.baseValue.price);
      if (baseY !== null) {
        const base = baseY;
        lines = lines.map((run) => {
          const split = splitAtBase(run, base);
          // A flat stretch on the base may be snapped to just under it.
          const onTop = Math.max(base, snapCenter(base, view.dpr, seriesLineWidth(options.lineWidth, view.dpr)) / view.dpr);
          split.colors = split.colors.map((_, i) =>
            (split.points[i].y + split.points[i + 1].y) / 2 <= onTop ? options.topLineColor : options.bottomLineColor,
          );
          return split;
        });
      }
    }
    if (filled) commands.push(...curveFills(kind, options, lines, baseY, view));
    if (stroked) commands.push(...lines.flatMap((run) => strokes(run, options)));
  }

  if (options.pointMarkersVisible) {
    const radius = options.pointMarkersRadius || options.lineWidth / 2 + 2;
    for (const { row, x, y } of points) commands.push(circle(x, y, radius, paint(barColor(kind, options as never, row))));
  }
  return commands;
}

/** Candles or bars, as `geometry/candles.ts` and `geometry/bars.ts` size and colour them. */
function barCommands(kind: DrawnKind, options: Options, rows: readonly Row[], view: PaneView): PluginCommand[] {
  const { dpr, barSpacing } = view;
  const own = (value: unknown) => (typeof value === 'string' && value ? paint(value) : undefined);
  const bars = inPlot(rows, view).flatMap((row) => {
    const x = view.x(row.time);
    const [openY, highY, lowY, closeY] = [row.open, row.high, row.low, row.close].map((price) => view.y(price));
    if (x === null || openY === null || highY === null || lowY === null || closeY === null) return [];
    const { color, borderColor, wickColor } = row.item;
    const up = row.open <= row.close;
    return [{ x, openY, highY, lowY, closeY, up, color: own(color), borderColor: own(borderColor), wickColor: own(wickColor) }];
  });
  const commands: PluginCommand[] = [];
  const rect: RectSink = (x, y, width, height, color) => {
    if (width > 0 && height > 0) commands.push({ type: 'rect', x: x / dpr, y: y / dpr, width: width / dpr, height: height / dpr, color });
  };
  const colors = { upColor: paint(options.upColor), downColor: paint(options.downColor) };
  if (kind === 'Bar') {
    barRects({ bars, barSpacing, dpr, ...colors, openVisible: options.openVisible, thinBars: options.thinBars }, rect);
  } else {
    candleRects(
      {
        bars,
        barSpacing,
        dpr,
        ...colors,
        borderUpColor: paint(options.borderUpColor),
        borderDownColor: paint(options.borderDownColor),
        wickUpColor: paint(options.wickUpColor),
        wickDownColor: paint(options.wickDownColor),
        wickVisible: options.wickVisible,
        borderVisible: options.borderVisible,
      },
      rect,
    );
  }
  return commands;
}

/** What the adapter draws of a series itself; `own` is `drawnByAdapter`'s answer for it. */
export function seriesCommands(kind: DrawnKind, options: Options, rows: readonly Row[], own: boolean, view: PaneView): PluginCommand[] {
  if (hasLine(kind)) return lineCommands(kind, options, rows, own, view);
  return own ? barCommands(kind, options, rows, view) : [];
}

/** The last value line, across the plot at the height of the series' last bar, or of the last one in view. */
export function priceLine(kind: DrawnKind, options: Options, rows: readonly Row[], view: PaneView): PluginCommand[] {
  if (options.priceLineVisible === false) return [];
  const { rect, dpr } = view;
  const end = rect.x + rect.width;
  const row =
    options.priceLineSource === LAST_VISIBLE
      ? rows[lowerBound(rows.length, (i) => view.x(rows[i].time)! <= end) - 1]
      : rows[rows.length - 1];
  const at = row ? view.y(row.close) : null;
  if (at === null) return [];
  const y = snapCenter(at, dpr, deviceLineWidth(options.priceLineWidth, dpr)) / dpr;
  const color = paint(options.priceLineColor || barColor(kind, options as never, row));
  return [{ type: 'line', x1: rect.x, y1: y, x2: end, y2: y, color, width: options.priceLineWidth, dash: lineStyle(options.priceLineStyle) }];
}

/** Whether the crosshair puts a dot on the series. */
export const showsDot = (kind: DrawnKind, options: Options): boolean =>
  hasLine(kind) && options.visible !== false && options.crosshairMarkerVisible !== false;

/** The crosshair's dot on a series at the bar of `time`, ringed in its border colour or the chart's background. */
export function crosshairDot(
  kind: DrawnKind,
  options: Options,
  rows: readonly Row[],
  time: Time,
  background: string | undefined,
  view: PaneView,
): PluginCommand[] {
  if (!showsDot(kind, options)) return [];
  const row = rows[lowerBound(rows.length, (i) => rows[i].time < time)];
  if (row?.time !== time) return [];
  const [x, y] = [view.x(time), view.y(row.close)];
  if (x === null || y === null) return [];
  const { crosshairMarkerRadius: radius, crosshairMarkerBorderWidth: border } = options;
  const color = paint(options.crosshairMarkerBackgroundColor || barColor(kind, options as never, row));
  const dot = circle(x, y, radius + Math.max(0, border), color);
  // The ring is drawn inside the circle's edge, so the circle is that much wider.
  return [border > 0 ? { ...dot, border: paint(options.crosshairMarkerBorderColor || background), borderWidth: border } : dot];
}
