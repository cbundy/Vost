/**
 * What the chart draws of the Paper account and where: the order and position lines, their labels, the fill marks,
 * the hit test of the labels and lines, the price of a drag and the orders the right-click menu offers. Pure.
 */
import type { OrderSide, PaperOrder, TradeSettings, TradingSnapshot } from '../../../../shared/trading.ts';
import { lastAtOrBefore } from '../../lib/drawingGeometry';
import { fmtPnl, fmtSize, openOrders, openPositions, pnlClass, TYPE_LABEL } from '../../lib/trading';

/** How far from a line a press still takes it. */
export const LINE_HIT_PX = 4;
/** A press that moved further than this is a drag. */
export const DRAG_START_PX = 3;
export const LABEL_HEIGHT = 18;
const LABEL_LEFT = 8;
const LABEL_PAD = 6;
const SEGMENT_GAP = 6;
const LABEL_GAP = 4;

export type LineField = 'price' | 'stopPrice';

export interface ChartMarket {
  provider: string;
  symbol: string;
}

export interface Segment {
  text: string;
  tone: 'up' | 'down' | 'text' | 'muted';
}

export interface ChartLine {
  /** Unique among the lines: `<orderId>:<field>` or `position`. */
  key: string;
  /** Set on order lines, which can be cancelled and dragged. */
  order?: { id: string; field: LineField };
  price: number;
  tone: 'up' | 'down';
  segments: Segment[];
}

export interface FillMark {
  /** Unix ms. */
  time: number;
  price: number;
  side: OrderSide;
}

export interface ChartLines {
  lines: ChartLine[];
  fills: FillMark[];
}

const sameMarket = (row: { provider: string; symbol: string }, m: ChartMarket): boolean => row.provider === m.provider && row.symbol.toUpperCase() === m.symbol.toUpperCase();

/** The prices an open order is drawn at, each with the field a drag of that line changes. */
export function workingPrices(o: PaperOrder): Array<{ field: LineField; price: number; part?: string }> {
  if (o.type === 'stop') return o.stopPrice === undefined ? [] : [{ field: 'stopPrice', price: o.stopPrice }];
  if (o.type === 'stop-limit' && o.triggeredAt === undefined) {
    return [
      ...(o.stopPrice === undefined ? [] : [{ field: 'stopPrice' as const, price: o.stopPrice, part: 'stop' }]),
      ...(o.price === undefined ? [] : [{ field: 'price' as const, price: o.price, part: 'limit' }]),
    ];
  }
  return o.price === undefined ? [] : [{ field: 'price', price: o.price }];
}

function orderLines(o: PaperOrder): ChartLine[] {
  const tone = o.side === 'buy' ? 'up' : 'down';
  return workingPrices(o).map(({ field, price, part }) => ({
    key: `${o.id}:${field}`,
    order: { id: o.id, field },
    price,
    tone,
    segments: [
      { text: o.side === 'buy' ? 'Buy' : 'Sell', tone },
      { text: part ? `${TYPE_LABEL[o.type]} (${part})` : TYPE_LABEL[o.type], tone: 'text' },
      { text: fmtSize(o.quantity), tone: 'text' },
      ...(o.placedBy === 'agent' ? [{ text: 'Agent', tone: 'muted' as const }] : []),
    ],
  }));
}

/**
 * The lines and fill marks of the chart's market, as the Show on chart settings ask. The position's PnL follows the
 * chart's last close; on a chart of the past (`historic`) or without bars it is the server's.
 */
export function chartLines(snapshot: TradingSnapshot | null, market: ChartMarket | null, settings: TradeSettings, lastClose: number | null, historic: boolean): ChartLines {
  const out: ChartLines = { lines: [], fills: [] };
  if (!snapshot || !market) return out;
  if (settings.showPositions) {
    const p = openPositions(snapshot.positions).find((row) => sameMarket(row, market));
    if (p) {
      const long = p.quantity > 0;
      const tone = long ? 'up' : 'down';
      const segments: Segment[] = [
        { text: long ? 'Long' : 'Short', tone },
        { text: fmtSize(Math.abs(p.quantity)), tone: 'text' },
      ];
      if (settings.showPnl) {
        const exact = historic || lastClose === null ? p.unrealizedPnl : (lastClose - p.averageEntry) * p.quantity;
        const pnl = Number(exact.toFixed(2));
        segments.push({ text: fmtPnl(pnl), tone: pnlClass(pnl) || 'text' });
      }
      out.lines.push({ key: 'position', price: p.averageEntry, tone, segments });
    }
  }
  if (settings.showOrders) {
    // Oldest first, so a new order does not move the labels already there.
    for (const o of openOrders(snapshot.orders).reverse()) if (sameMarket(o, market)) out.lines.push(...orderLines(o));
  }
  if (settings.showFills) {
    for (const f of snapshot.fills) if (sameMarket(f, market)) out.fills.push({ time: f.time, price: f.price, side: f.side });
  }
  return out;
}

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface LaidLine {
  line: ChartLine;
  y: number;
  label: Box;
  /** Where each segment's text starts. */
  texts: Array<Segment & { x: number }>;
  /** The cancel "x", inside the label; null on the position and while nothing can be changed. */
  cancel: Box | null;
}

export type Measure = (text: string) => number;

const overlaps = (a: Box, b: Box): boolean => a.x < b.x + b.width + LABEL_GAP && b.x < a.x + a.width + LABEL_GAP && a.y < b.y + b.height && b.y < a.y + a.height;

/**
 * Each line's y and label box. Labels start at the left of the plot; one that would cover another moves to its right,
 * so that lines close in price all keep a readable label and a reachable "x".
 */
export function layoutLines(lines: readonly ChartLine[], priceToY: (price: number) => number | null, paneWidth: number, measure: Measure, canCancel = true): LaidLine[] {
  const laid: LaidLine[] = [];
  for (const line of lines) {
    const y = priceToY(line.price);
    if (y === null) continue;
    const hasCancel = canCancel && line.order !== undefined;
    let width = LABEL_PAD;
    const offsets = line.segments.map((s) => {
      const at = width;
      width += Math.ceil(measure(s.text)) + SEGMENT_GAP;
      return at;
    });
    width += hasCancel ? LABEL_HEIGHT : LABEL_PAD - SEGMENT_GAP;
    const label: Box = { x: LABEL_LEFT, y: y - LABEL_HEIGHT / 2, width, height: LABEL_HEIGHT };
    for (let hit = laid.find((l) => overlaps(label, l.label)); hit; hit = laid.find((l) => overlaps(label, l.label))) {
      label.x = hit.label.x + hit.label.width + LABEL_GAP;
    }
    // Out of room: back at the left, over the others.
    if (label.x + width > paneWidth) label.x = LABEL_LEFT;
    laid.push({
      line,
      y,
      label,
      texts: line.segments.map((s, i) => ({ ...s, x: label.x + offsets[i] })),
      cancel: hasCancel ? { x: label.x + width - LABEL_HEIGHT, y: label.y, width: LABEL_HEIGHT, height: LABEL_HEIGHT } : null,
    });
  }
  return laid;
}

export interface LineHit {
  orderId: string;
  field: LineField;
  part: 'line' | 'cancel';
}

const inside = (b: Box, x: number, y: number): boolean => x >= b.x && x <= b.x + b.width && y >= b.y && y <= b.y + b.height;

/** The order line, label or "x" at a pane point; the position line is never taken. */
export function hitLine(layout: readonly LaidLine[], x: number, y: number, paneWidth: number): LineHit | null {
  if (x < 0 || x >= paneWidth) return null;
  const hit = (l: LaidLine, part: LineHit['part']): LineHit => ({ orderId: l.line.order!.id, field: l.line.order!.field, part });
  const orders = layout.filter((l) => l.line.order);
  // Painted last is on top.
  const top = [...orders].reverse();
  const cancel = top.find((l) => l.cancel && inside(l.cancel, x, y));
  if (cancel) return hit(cancel, 'cancel');
  const label = top.find((l) => inside(l.label, x, y));
  if (label) return hit(label, 'line');
  let near: LaidLine | null = null;
  for (const l of top) if (Math.abs(y - l.y) <= LINE_HIT_PX && (!near || Math.abs(y - l.y) < Math.abs(y - near.y))) near = l;
  return near ? hit(near, 'line') : null;
}

/** The price a dragged line is at, at the chart's precision; null off the price pane or below zero. */
export function dragPrice(y: number, coordinateToPrice: (y: number) => number | null, precision: number, paneHeight: number): number | null {
  if (y < 0 || y > paneHeight) return null;
  const price = coordinateToPrice(y);
  if (price === null) return null;
  const rounded = Number(price.toFixed(precision));
  return rounded > 0 ? rounded : null;
}

/** The open time (unix seconds) of the bar that holds a fill; null before the first bar and after the end of the last. */
export function fillBar(fillMs: number, barTimes: readonly number[], lastBarEndMs: number): number | null {
  if (fillMs >= lastBarEndMs) return null;
  const i = lastAtOrBefore(barTimes, fillMs / 1000);
  return i < 0 ? null : barTimes[i];
}

export interface TradeMenuItem {
  side: OrderSide;
  type: 'limit' | 'stop';
}

/**
 * The orders that make sense at a price: below the market a buy limit and a sell stop, else a sell limit and a buy
 * stop. The other two would fill at once. All four without a last close to tell by.
 */
export function tradeMenuItems(price: number, lastClose: number | null): TradeMenuItem[] {
  const all: TradeMenuItem[] = [
    { side: 'buy', type: 'limit' },
    { side: 'sell', type: 'limit' },
    { side: 'buy', type: 'stop' },
    { side: 'sell', type: 'stop' },
  ];
  if (lastClose === null) return all;
  const below = price < lastClose;
  return all.filter((i) => (i.type === 'limit') === (i.side === (below ? 'buy' : 'sell')));
}
