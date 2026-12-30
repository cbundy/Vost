/**
 * Trading from the DOM ladder: which order a click on a row sends, whether it asks first, where the account's orders
 * and position sit on the ladder, and what a press, a move and a release on the canvas mean. Pure.
 */
import type { OrderSide, PaperOrder, TradeSettings, TradingSnapshot } from '../../../../shared/trading.ts';
import { rowOf, stepDecimals } from '../../lib/domLadder';
import { rgba } from '../../lib/theme';
import { fmtSize, openOrders, openPositions, TYPE_LABEL } from '../../lib/trading';
import { DRAG_START_PX, workingPrices, type ChartMarket, type LineField } from '../chart/tradingLines';
import { ROW_HEIGHT, rowAt, rowTop } from './ladderRows';

/** The price of a row, without the noise of float multiplication. */
export const rowPrice = (row: number, step: number): number => Number((row * step).toFixed(stepDecimals(step)));

export interface LadderOrder {
  side: OrderSide;
  type: 'limit' | 'stop';
  price: number;
}

/**
 * The order of a click: the left half of the ladder buys, the right half sells. A buy at or below the last price is a
 * limit and above it a stop, a sell the other way round, so no click makes a limit through the market. Without a last
 * price there is nothing to tell by: a limit, which the confirm step then always asks about.
 */
export function ladderOrder(x: number, width: number, row: number, step: number, lastPrice: number | null): LadderOrder {
  const side: OrderSide = x < width / 2 ? 'buy' : 'sell';
  const price = rowPrice(row, step);
  const limit = lastPrice === null || (side === 'buy' ? price <= lastPrice : price >= lastPrice);
  return { side, type: limit ? 'limit' : 'stop', price };
}

/** "Buy limit 49,700": what a click on that half sends. */
export const orderLabel = (o: LadderOrder): string => `${o.side === 'buy' ? 'Buy' : 'Sell'} ${o.type} ${fmtSize(o.price)}`;

/** One click sends at once only with One-click ladder orders on and Ask before New orders off; otherwise it asks. */
export const ladderConfirmSettings = (settings: TradeSettings): TradeSettings => (settings.oneClickLadder ? settings : { ...settings, askNewOrders: true });

/* ------------------------------ markers ------------------------------ */

export interface LadderMarker {
  /** Unique among the markers: `<orderId>:<field>` or `position`. */
  key: string;
  /** Set on order markers, which can be cancelled and moved; the position's cannot be pressed. */
  order?: { id: string; field: LineField };
  row: number;
  tone: 'up' | 'down';
  label: string;
}

/** The market's open orders and position, on the rows of a ladder of this price step. */
export function ladderMarkers(snapshot: TradingSnapshot | null, market: ChartMarket, step: number): LadderMarker[] {
  if (!snapshot) return [];
  const here = (row: { provider: string; symbol: string }): boolean => row.provider === market.provider && row.symbol.toUpperCase() === market.symbol.toUpperCase();
  const markers: LadderMarker[] = [];
  const position = openPositions(snapshot.positions).find(here);
  if (position) {
    const long = position.quantity > 0;
    markers.push({
      key: 'position',
      row: rowOf(position.averageEntry, step, long ? 'bid' : 'ask'),
      tone: long ? 'up' : 'down',
      label: `${long ? 'Long' : 'Short'} ${fmtSize(Math.abs(position.quantity))}`,
    });
  }
  // Oldest first, so a new order does not move the markers already there.
  for (const o of openOrders(snapshot.orders).reverse().filter(here)) markers.push(...orderMarkers(o, step));
  return markers;
}

const orderMarkers = (o: PaperOrder, step: number): LadderMarker[] =>
  workingPrices(o).map(({ field, price }) => ({
    key: `${o.id}:${field}`,
    order: { id: o.id, field },
    row: rowOf(price, step, o.side === 'buy' ? 'bid' : 'ask'),
    tone: o.side === 'buy' ? 'up' : 'down',
    label: `${TYPE_LABEL[o.type]} ${fmtSize(o.quantity)}`,
  }));

/** Kept free at the left of a row for the price tag. */
const TAG_RESERVE = 76;
const MARKER_PAD = 5;
const MARKER_GAP = 2;
const MARKER_RIGHT = 2;
const CANCEL_WIDTH = ROW_HEIGHT;

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface LaidMarker extends Box {
  marker: LadderMarker;
  /** The cancel "x" at its right end; null on the position and while nothing can be changed. */
  cancel: Box | null;
}

export type Measure = (text: string) => number;

/**
 * The markers of the rows on screen, side by side from the right edge of the ladder, clear of the price tag at its
 * left. A row with more than fit at full width shares the room evenly, so every marker and its "x" stay reachable.
 */
export function layoutMarkers(markers: readonly LadderMarker[], center: number, width: number, height: number, measure: Measure, canCancel: boolean): LaidMarker[] {
  const rows = new Map<number, LadderMarker[]>();
  for (const marker of markers) {
    const y = rowTop(marker.row, center, height);
    if (y + ROW_HEIGHT <= 0 || y >= height) continue;
    rows.set(marker.row, [...(rows.get(marker.row) ?? []), marker]);
  }
  const laid: LaidMarker[] = [];
  for (const [row, list] of rows) {
    const y = rowTop(row, center, height) + 1;
    const cancels = (m: LadderMarker): boolean => canCancel && m.order !== undefined;
    const wanted = list.map((m) => Math.ceil(measure(m.label)) + MARKER_PAD * 2 + (cancels(m) ? CANCEL_WIDTH : 0));
    const room = width - TAG_RESERVE - MARKER_RIGHT - MARKER_GAP * (list.length - 1);
    const even = wanted.reduce((a, b) => a + b, 0) > room ? Math.floor(room / list.length) : null;
    let right = width - MARKER_RIGHT;
    list.forEach((marker, i) => {
      const w = even === null ? wanted[i] : Math.min(wanted[i], even);
      const x = right - w;
      laid.push({
        marker,
        x,
        y,
        width: w,
        height: ROW_HEIGHT - 1,
        cancel: cancels(marker) ? { x: right - Math.min(CANCEL_WIDTH, w), y, width: Math.min(CANCEL_WIDTH, w), height: ROW_HEIGHT - 1 } : null,
      });
      right = x - MARKER_GAP;
    });
  }
  return laid;
}

export interface MarkerHit {
  marker: LadderMarker;
  part: 'body' | 'cancel';
}

const inside = (b: Box, x: number, y: number): boolean => x >= b.x && x < b.x + b.width && y >= b.y && y < b.y + b.height;

export function markerAt(laid: readonly LaidMarker[], x: number, y: number): MarkerHit | null {
  const found = laid.find((l) => inside(l, x, y));
  if (!found) return null;
  return { marker: found.marker, part: found.cancel && inside(found.cancel, x, y) ? 'cancel' : 'body' };
}

export function paintMarkers(ctx: CanvasRenderingContext2D, laid: readonly LaidMarker[], colors: { up: string; down: string; ground: string; ink: string; font: string }): void {
  ctx.save();
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  for (const { marker, x, y, width, height, cancel } of laid) {
    const color = marker.tone === 'up' ? colors.up : colors.down;
    ctx.fillStyle = colors.ground;
    ctx.fillRect(x, y, width, height);
    ctx.fillStyle = rgba(color, 0.22);
    ctx.fillRect(x, y, width, height);
    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    // The position's marker is dashed: it is not an order.
    ctx.setLineDash(marker.order ? [] : [3, 2]);
    ctx.strokeRect(x + 0.5, y + 0.5, width - 1, height - 1);
    ctx.setLineDash([]);
    ctx.fillStyle = colors.ink;
    ctx.font = `600 10px ${colors.font}`;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, width - (cancel?.width ?? 0), height);
    ctx.clip();
    ctx.fillText(marker.label, x + MARKER_PAD, y + height / 2 + 0.5);
    ctx.restore();
    if (cancel) {
      const cx = cancel.x + cancel.width / 2;
      const cy = cancel.y + cancel.height / 2;
      ctx.strokeStyle = colors.ink;
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(cx - 3, cy - 3);
      ctx.lineTo(cx + 3, cy + 3);
      ctx.moveTo(cx + 3, cy - 3);
      ctx.lineTo(cx - 3, cy + 3);
      ctx.stroke();
    }
  }
  ctx.restore();
}

/* ------------------------------ gestures ------------------------------ */

/** The ladder as it is at one moment of a gesture. */
export interface LadderGeometry {
  width: number;
  height: number;
  center: number;
  step: number;
  lastPrice: number | null;
  markers: readonly LaidMarker[];
}

export interface Point {
  x: number;
  y: number;
}

export interface GestureRules {
  /** One-click is armed: a click on a row sends an order. */
  armed: boolean;
  /** Orders can be changed. */
  canTrade: boolean;
  /** "Drag an order line to move it". */
  canDrag: boolean;
}

export type Gesture =
  /** A press on a row, on the way to being a click or a tap. */
  | { kind: 'order'; touch: boolean; from: Point; row: number; step: number }
  | { kind: 'marker'; touch: boolean; from: Point; hit: MarkerHit; step: number; moved: boolean; toRow: number | null };

export type LadderAction =
  | { type: 'place'; order: LadderOrder }
  | { type: 'cancel'; orderId: string }
  | { type: 'move'; orderId: string; field: LineField; price: number };

/** What a primary press takes hold of; null leaves it to the ladder's own gestures. Markers come before the halves. */
export function startGesture(g: LadderGeometry, at: Point, touch: boolean, rules: GestureRules): Gesture | null {
  const hit = markerAt(g.markers, at.x, at.y);
  if (hit) {
    // The position's marker cannot be pressed, and a press on it sends no order either.
    if (rules.canTrade) return { kind: 'marker', touch, from: at, hit, step: g.step, moved: false, toRow: null };
    return null;
  }
  return rules.armed ? { kind: 'order', touch, from: at, row: rowAt(at.y, g.center, g.height), step: g.step } : null;
}

/**
 * The gesture after the pointer moved; null when it can no longer become anything. A mouse click may move
 * DRAG_START_PX, a finger's tap anything short of a row, and a marker's drag starts past the same distance.
 */
export function moveGesture(gesture: Gesture, g: LadderGeometry, at: Point, rules: GestureRules): Gesture | null {
  const far = Math.hypot(at.x - gesture.from.x, at.y - gesture.from.y) > (gesture.touch ? ROW_HEIGHT - 1 : DRAG_START_PX);
  if (gesture.kind === 'order') return far ? null : gesture;
  const moved = gesture.moved || Math.hypot(at.x - gesture.from.x, at.y - gesture.from.y) > DRAG_START_PX;
  if (!moved) return gesture;
  const { marker, part } = gesture.hit;
  // A press on the "x" is a click or nothing, and so is one on a marker that cannot be dragged.
  const drags = part === 'body' && marker.order !== undefined && rules.canDrag;
  return { ...gesture, moved, toRow: drags ? rowAt(at.y, g.center, g.height) : null };
}

/** What the release does. */
export function endGesture(gesture: Gesture, g: LadderGeometry, at: Point, rules: GestureRules): LadderAction | null {
  // Another price step: the rows are other prices than the ones pressed.
  if (gesture.step !== g.step) return null;
  if (gesture.kind === 'order') {
    if (!rules.armed || rowAt(at.y, g.center, g.height) !== gesture.row) return null;
    return { type: 'place', order: ladderOrder(gesture.from.x, g.width, gesture.row, g.step, g.lastPrice) };
  }
  const { marker, part } = gesture.hit;
  if (!rules.canTrade || !marker.order) return null;
  if (gesture.moved) {
    if (part !== 'body' || gesture.toRow === null || gesture.toRow === marker.row) return null;
    return { type: 'move', orderId: marker.order.id, field: marker.order.field, price: rowPrice(gesture.toRow, g.step) };
  }
  const over = markerAt(g.markers, at.x, at.y);
  return over?.marker.key === marker.key && over.part === part ? { type: 'cancel', orderId: marker.order.id } : null;
}
