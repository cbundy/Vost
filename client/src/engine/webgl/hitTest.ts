/**
 * Which series of a pane is under a point, as lightweight-charts 5.2.1 decides it: a candle, bar or column by its
 * slot's range, a line, area or baseline by its path and point markers, a custom series by its renderer's own hit
 * test or else by its range, and any by its price lines. Primitives have their own hit tests, which `adapter/primitives/host.ts`
 * weighs against these.
 */
import { LineType } from 'lightweight-charts';
import type { CustomSeries } from './customSeries';
import type { ChartModel, Series } from './model/chartModel';
import type { Row } from './model/dataStore';
import type { Pane } from './model/panes';
import { priceLineShapes } from './priceLines';
import { betterHit, type Hovered } from '../adapter/primitives/host';
import type { Scene } from './render/primitiveViews';
import { lastValue, styled, visibleRows, type StyledOptions } from './seriesViews';

export type HitType = 'series-point' | 'series-line' | 'series-range' | 'custom' | 'price-line';

interface Candidate {
  distance: number;
  /** A point beats anything else; between the rest the nearer wins. */
  priority: 0 | 1 | 2;
  type: HitType;
  /** What a custom series' renderer answered beside them. */
  cursorStyle?: string;
  externalId?: string;
  hitTestData?: unknown;
}

interface Point {
  index: number;
  x: number;
  y: number;
}

const CURVE_TENSION = 6;
const CURVE_STEPS = 12;
/** How far beyond its width a price line is still grabbed. */
const PRICE_LINE_REACH = 7;

function segmentDistance(x: number, y: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  if (dx === 0 && dy === 0) return Math.hypot(x - x1, y - y1);
  const t = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(x - (x1 + dx * t), y - (y1 + dy * t));
}

function curveDistance(x: number, y: number, points: readonly Point[], to: number): number {
  const a = points[to - 1];
  const b = points[to];
  const before = points[Math.max(0, to - 2)];
  const after = points[Math.min(points.length - 1, to + 1)];
  const c1 = { x: a.x + (b.x - before.x) / CURVE_TENSION, y: a.y + (b.y - before.y) / CURVE_TENSION };
  const c2 = { x: b.x - (after.x - a.x) / CURVE_TENSION, y: b.y - (after.y - a.y) / CURVE_TENSION };
  let nearest = Infinity;
  let previous: { x: number; y: number } = a;
  for (let step = 1; step <= CURVE_STEPS; step++) {
    const t = step / CURVE_STEPS;
    const u = 1 - t;
    const at = (p0: number, p1: number, p2: number, p3: number) => u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3;
    const point = { x: at(a.x, c1.x, c2.x, b.x), y: at(a.y, c1.y, c2.y, b.y) };
    nearest = Math.min(nearest, segmentDistance(x, y, previous.x, previous.y, point.x, point.y));
    previous = point;
  }
  return nearest;
}

function hitLine(points: readonly Point[], o: StyledOptions & { hitTestTolerance: number }, barSpacing: number, x: number, y: number): Candidate | null {
  if (points.length === 0) return null;
  const tolerance = o.hitTestTolerance;
  const markers = o.pointMarkersVisible ? o.pointMarkersRadius || (o.lineWidth ?? 1) / 2 + 2 : undefined;
  const radius = Math.max((o.lineVisible === false ? 1 : (o.lineWidth ?? 1)) / 2, markers ?? 0) + tolerance;
  let point = Infinity;
  if (markers !== undefined) {
    for (const p of points) {
      const distance = Math.hypot(x - p.x, y - p.y);
      if (distance <= markers + tolerance) point = Math.min(point, distance);
    }
  }
  if (points.length === 1) {
    const half = Math.max(barSpacing / 2, radius);
    const distance = segmentDistance(x, y, points[0].x - half, points[0].y, points[0].x + half, points[0].y);
    if (distance <= radius) point = Math.min(point, distance);
  }
  if (Number.isFinite(point)) return { distance: point, priority: 2, type: 'series-point' };
  let line = Infinity;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    let distance: number;
    if (o.lineType === LineType.Curved) distance = curveDistance(x, y, points, i);
    else if (o.lineType === LineType.WithSteps) {
      distance = Math.min(segmentDistance(x, y, a.x, a.y, b.x, a.y), segmentDistance(x, y, b.x, a.y, b.x, b.y));
    } else distance = segmentDistance(x, y, a.x, a.y, b.x, b.y);
    if (distance <= radius) line = Math.min(line, distance);
  }
  return Number.isFinite(line) ? { distance: line, priority: 1, type: 'series-line' } : null;
}

interface Slot {
  index: number;
  x: number;
  from: number;
  to: number;
}

function hitRange(slots: readonly Slot[], tolerance: number, barSpacing: number, x: number, y: number): Candidate | null {
  let nearest = Infinity;
  slots.forEach((slot, i) => {
    const previous = slots[i - 1];
    const next = slots[i + 1];
    const left = previous?.index === slot.index - 1 ? (previous.x + slot.x) / 2 : slot.x - barSpacing / 2;
    const right = next?.index === slot.index + 1 ? (next.x + slot.x) / 2 : slot.x + barSpacing / 2;
    if (x < left - tolerance || x > right + tolerance) return;
    const top = Math.min(slot.from, slot.to);
    const bottom = Math.max(slot.from, slot.to);
    if (y >= top && y <= bottom) nearest = 0;
    else if (y >= top - tolerance && y <= bottom + tolerance) nearest = Math.min(nearest, Math.abs(y - top), Math.abs(bottom - y));
  });
  return Number.isFinite(nearest) ? { distance: nearest, priority: 0, type: 'series-range' } : null;
}

function hitShape(model: ChartModel, series: Series, custom: CustomSeries | undefined, x: number, y: number): Candidate | null {
  const time = model.timeScale();
  const visible = time.visibleStrictRange();
  if (!visible) return null;
  const own = custom?.hitTest(series, x, y);
  if (own) return own;
  const first = series.firstValue();
  if (!first) return null;
  const scale = series.priceScale();
  const o = styled(series) as StyledOptions & { hitTestTolerance: number };
  const priceY = (price: number) => scale.priceToCoordinate(price, first.value);
  const place = (row: Row) => {
    const index = time.timeToIndex(row.time)!;
    return { row, index, x: time.logicalToCoordinate(index)! };
  };
  const kind = series.seriesType();
  // A custom series' rows hold the highest and lowest of its item's price values.
  const bars = kind === 'Candlestick' || kind === 'Bar' || kind === 'Custom';
  let rows = visibleRows(model, series).map(place);
  if (bars) rows = rows.filter((p) => p.index >= visible.from && p.index <= visible.to);
  const barSpacing = time.barSpacing();
  if (bars || kind === 'Histogram') {
    const base = bars ? 0 : priceY(o.base);
    const slots = rows.map(({ row, index, x }) => ({ index, x, from: priceY(bars ? row.high : row.close), to: bars ? priceY(row.low) : base }));
    const hit = hitRange(slots, o.hitTestTolerance, barSpacing, x, y);
    return hit && custom ? { ...hit, type: 'custom' } : hit;
  }
  return hitLine(
    rows.map(({ row, index, x }) => ({ index, x, y: priceY(row.close) })),
    o,
    barSpacing,
    x,
    y,
  );
}

function hitHorizontal(lineY: number, width: number, y: number): Candidate | null {
  return Math.abs(y - lineY) <= width + PRICE_LINE_REACH ? { distance: Math.abs(y - lineY), priority: 2, type: 'price-line' } : null;
}

function hitSeries(model: ChartModel, scene: Scene, series: Series, x: number, y: number): Candidate | null {
  if (!series.visible()) return null;
  const o = styled(series) as StyledOptions & { baseLineVisible: boolean; baseLineWidth: number };
  const scale = series.priceScale();
  const first = series.firstValue();
  const onAxis = series.priceScaleId() === 'left' || series.priceScaleId() === 'right';
  const hits: (Candidate | null)[] = [];
  if (first && onAxis && scale.isPercent() && o.baseLineVisible) {
    hits.push(hitHorizontal(scale.priceToCoordinate(first.value, first.value), o.baseLineWidth, y));
  }
  hits.push(hitShape(model, series, scene.custom(series), x, y));
  const last = o.priceLineVisible ? lastValue(model, series, o.priceLineSource === 0) : null;
  if (last) hits.push(hitHorizontal(last.y, o.priceLineWidth, y));
  for (const line of priceLineShapes(model, series, scene.priceLines(series))) {
    const hit = hitHorizontal(line.y, line.lineWidth, y);
    if (hit) hits.push({ ...hit, externalId: line.externalId });
  }
  return hits.reduce<Candidate | null>((best, hit) => (hit && betterHit(hit, best) ? hit : best), null);
}

export function hitTestPane(model: ChartModel, scene: Scene, pane: Pane<Series>, x: number, y: number): Hovered | null {
  // Top of the z-order first, which keeps a tie; the pane's own primitives are under every series.
  const series = [...pane.series]
    .reverse()
    .map((s) => ({ owner: scene.seriesOwner(s), isSeries: true, builtin: () => hitSeries(model, scene, s, x, y) }));
  return scene.host.hitTest([...series, { owner: scene.paneOwner(pane), isSeries: false }], x, y);
}
