/** The order book figures the Tape chart draws: best prices, depth curves, the pace of the tape and per-row slivers. */
import type { BookLevel, OrderFlowBook, OrderFlowTrade } from '../../../shared/orderFlow.ts';
import { cleanNumber, type LadderView } from './domLadder';
import type { TapeSettings } from './tapeSettings';

/** The window of the live edge strip, on the exchange's clock. */
export const PACE_MS = 5000;

/** A price's y on the chart's price axis. */
export type PriceToY = (price: number) => number | null;

export function bestPrices(book: OrderFlowBook | null): { bid: number | null; ask: number | null } {
  return { bid: book?.bids[0]?.[0] ?? null, ask: book?.asks[0]?.[0] ?? null };
}

export interface DepthPoint {
  y: number;
  /** Resting size from the best price out to this one. */
  total: number;
}

export interface DepthCurves {
  bid: DepthPoint[];
  ask: DepthPoint[];
  /** The larger total either side reaches on screen: both curves are scaled to it, like the DOM's COB column. */
  deepest: number;
}

function depthSide(levels: readonly BookLevel[], y: PriceToY, height: number): DepthPoint[] {
  const points: DepthPoint[] = [];
  let total = 0;
  for (const [price, size] of levels) {
    total += size;
    const at = y(price);
    if (at !== null && at >= 0 && at <= height) points.push({ y: at, total });
  }
  return points;
}

/** Each side's cumulative size at the prices on screen; a level off screen counts but is not a point. */
export function depthCurves(book: OrderFlowBook | null, y: PriceToY, height: number): DepthCurves {
  const bid = depthSide(book?.bids ?? [], y, height);
  const ask = depthSide(book?.asks ?? [], y, height);
  return { bid, ask, deepest: Math.max(bid.at(-1)?.total ?? 0, ask.at(-1)?.total ?? 0) };
}

export interface PaceTotals {
  buy: number;
  sell: number;
}

/** The volume of the trades (ascending by time) of the `PACE_MS` before `now`, the exchange's time in ms. */
export function paceTotals(trades: readonly OrderFlowTrade[], now: number): PaceTotals {
  const out = { buy: 0, sell: 0 };
  for (let i = trades.length - 1; i >= 0 && trades[i].time > now - PACE_MS; i--) out[trades[i].side] += trades[i].size;
  return out;
}

export interface Pace extends PaceTotals {
  /** The largest total seen. */
  peak: number;
}

export function nextPace(previous: Pace, now: PaceTotals): Pace {
  return { ...now, peak: Math.max(previous.peak, now.buy + now.sell) };
}

export interface SliverRow {
  y: number;
  /** Buy minus sell volume. */
  delta: number;
  /** Stacked minus pulled resting size. */
  ps: number;
}

export interface Slivers {
  rows: SliverRow[];
  /** The largest absolute values among `rows`. */
  maxDelta: number;
  maxPs: number;
  /** The height of one price row in pixels. */
  rowHeight: number;
}

/** Drops what float subtraction leaves of two equal figures. */
const net = (n: number): number => (Math.abs(n) < 1e-9 ? 0 : cleanNumber(n));

/** The delta and pull/stack of every row of `view` (grouped by `step`) that is on screen and has either. */
export function sliverRows(view: LadderView, step: number, y: PriceToY, height: number): Slivers {
  const out: Slivers = { rows: [], maxDelta: 0, maxPs: 0, rowHeight: 0 };
  for (const [row, figures] of view.rows) {
    const delta = net(figures.buy - figures.sell);
    const ps = net(figures.ps);
    if (delta === 0 && ps === 0) continue;
    const at = y(cleanNumber(row * step));
    if (at === null || at < 0 || at > height) continue;
    if (out.rows.length === 0) {
      const next = y(cleanNumber((row + 1) * step));
      if (next !== null) out.rowHeight = Math.abs(next - at);
    }
    out.rows.push({ y: at, delta, ps });
    out.maxDelta = Math.max(out.maxDelta, Math.abs(delta));
    out.maxPs = Math.max(out.maxPs, Math.abs(ps));
  }
  return out;
}

/** Whether turning Tape on opens the Orderbook panel: only on a wide screen whose side panel is closed. */
export function shouldOpenDom(settings: Pick<TapeSettings, 'autoOpenDom'>, collapsed: boolean, narrow: boolean): boolean {
  return settings.autoOpenDom && collapsed && !narrow;
}
