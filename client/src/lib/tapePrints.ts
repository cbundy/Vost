/** Where and how each trade of the Tape view is drawn: position, radius, colour, tail and label. */
import type { OrderFlowTrade } from '../../../shared/orderFlow.ts';
import type { TapeSettings, TapeStyle } from './tapeSettings';

/** Sizes the robust maximum is taken over: the newest ones. */
export const RECENT_SIZES = 1000;
/** Radius in pixels of the smallest print and of one at the robust maximum, at Size 1x. */
export const MIN_RADIUS = 2;
export const MAX_RADIUS = 11;
/** Longest comet tail in pixels. */
export const MAX_TAIL = 32;
/** Most size labels on screen. */
export const MAX_LABELS = 8;
const LABEL_WIDTH = 40;
const LABEL_HEIGHT = 12;

export interface Point {
  x: number;
  y: number;
}

export interface Print extends Point {
  style: TapeStyle;
  radius: number;
  color: string;
  alpha: number;
  /** Comet: where the tail fades out, toward the previous print. */
  tail?: Point;
  /** Sizes style: the text that is the print. */
  text?: string;
  /** Size labels: the text beside the print. */
  label?: string;
}

/** The chart's place for a trade. */
export interface PrintGeometry {
  /** The second of bar 0, the x of its centre and the width of a bar. */
  firstSecond: number;
  x0: number;
  spacing: number;
  y(price: number): number | null;
}

/** The 95th percentile of the newest sizes: one huge trade does not shrink every other print. */
export function robustMax(trades: readonly OrderFlowTrade[]): number {
  const sizes = trades.slice(-RECENT_SIZES).map((t) => t.size).sort((a, b) => a - b);
  return sizes.length ? sizes[Math.ceil(sizes.length * 0.95) - 1] : 0;
}

export function formatSize(size: number): string {
  if (size >= 1000) return `${(size / 1000).toFixed(1)}K`;
  if (size >= 1) return size.toFixed(2);
  return String(Number(size.toPrecision(2)));
}

/** A time's offset within its second places it across the bar's width. */
export function xAtTime(time: number, g: Pick<PrintGeometry, 'firstSecond' | 'x0' | 'spacing'>): number {
  return g.x0 + (time / 1000 - g.firstSecond - 0.5) * g.spacing;
}

function place(trade: OrderFlowTrade, g: PrintGeometry): Point | null {
  const y = g.y(trade.price);
  return y === null ? null : { x: xAtTime(trade.time, g), y };
}

/** The prints of `trades[start, end)`; `max` is the robust maximum they are sized against. */
export function layoutPrints(
  trades: readonly OrderFlowTrade[],
  start: number,
  end: number,
  geometry: PrintGeometry,
  settings: TapeSettings,
  max: number,
  colors: { buy: string; sell: string },
): Print[] {
  const { style, size, minSize, labels } = settings;
  const out: Print[] = [];
  const sized: { print: Print; size: number }[] = [];
  let previous: Point | null = null;
  if (style === 'comet') {
    let i = start - 1;
    while (i >= 0 && trades[i].size < minSize) i--;
    if (i >= 0) previous = place(trades[i], geometry);
  }
  for (let i = start; i < end; i++) {
    const trade = trades[i];
    if (trade.size < minSize) continue;
    const at = place(trade, geometry);
    if (!at) continue;
    const share = max > 0 ? Math.min(1, trade.size / max) : 1;
    const print: Print = {
      ...at,
      style,
      radius: (MIN_RADIUS + (MAX_RADIUS - MIN_RADIUS) * Math.sqrt(share)) * size,
      color: colors[trade.side],
      alpha: style === 'heat' ? 0.25 + 0.75 * share : style === 'flat' ? 0.75 : 1,
    };
    if (style === 'sizes') print.text = formatSize(trade.size);
    if (style === 'comet') {
      if (previous) {
        const length = Math.hypot(previous.x - at.x, previous.y - at.y);
        const t = length > MAX_TAIL ? MAX_TAIL / length : 1;
        print.tail = { x: at.x + (previous.x - at.x) * t, y: at.y + (previous.y - at.y) * t };
      }
      previous = at;
    }
    out.push(print);
    // The largest prints are those at or above the robust maximum.
    if (labels && style !== 'sizes' && trade.size >= max) sized.push({ print, size: trade.size });
  }
  const labelled: Print[] = [];
  for (const { print, size: n } of sized.sort((a, b) => b.size - a.size)) {
    if (labelled.length === MAX_LABELS) break;
    if (labelled.some((p) => Math.abs(p.x - print.x) < LABEL_WIDTH && Math.abs(p.y - print.y) < LABEL_HEIGHT)) continue;
    print.label = formatSize(n);
    labelled.push(print);
  }
  return out;
}
