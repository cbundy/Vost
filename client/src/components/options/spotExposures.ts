/**
 * The Spot Exposures study as pure geometry: a board of net gamma exposure by bar and price, behind the candles. Every
 * column replays today's open positions at its bar's time, so its figures are those of the GEX Curve (`netGex`) at that
 * moment, worked out by a kernel fast enough for thousands of cells.
 */
import type { OptionInstrument, OptionsSnapshot } from '../../../../shared/options.ts';
import { YEAR_MS } from '../../../../shared/optionsMath.ts';
import { counted } from './gexCurve';

/** About how many price rows the pane holds. */
const TARGET_ROWS = 60;
/** With more bars than this in view, one column stands for several. */
const MAX_COLUMNS = 150;
/** Cells held per snapshot; past this the cache is emptied. */
export const CACHE_LIMIT = 500_000;

/** The options the board adds up: those the GEX Curve counts that are held by anyone. */
export function exposureOptions(snapshot: OptionsSnapshot, expiry: number): OptionInstrument[] {
  return counted(snapshot, expiry).filter((o) => o.openInterest > 0);
}

/** Options that differ in nothing but size and side, as one: `held` is their open interest x contract size, puts negative. */
export interface ExposureTerm {
  strike: number;
  forward: number;
  markIv: number;
  expiry: number;
  held: number;
}

/**
 * The options merged by what their gamma depends on. A strike's call and put share their forward and mark IV, so this
 * halves the work of a real chain without changing a figure.
 */
export function exposureTerms(options: readonly OptionInstrument[]): ExposureTerm[] {
  const terms = new Map<string, ExposureTerm>();
  for (const { type, strike, forward, markIv, expiry, openInterest, contractSize } of options) {
    const key = `${strike} ${forward} ${markIv} ${expiry}`;
    let term = terms.get(key);
    if (!term) terms.set(key, (term = { strike, forward, markIv: markIv ?? 0, expiry, held: 0 }));
    term.held += (type === 'call' ? 1 : -1) * openInterest * contractSize;
  }
  return [...terms.values()];
}

/**
 * `netGex(options, spot, price, moment)` of the terms' options at one moment, as a function of the price. With the
 * forward moved in proportion, d1 = (ln(F/K) + sigma^2 T / 2 + ln(P/S)) / (sigma sqrt(T)), so all but ln(P/S) is worked
 * out once per term here, and each price costs one logarithm and, per term, one exponential.
 */
export function exposureKernel(terms: readonly ExposureTerm[], spot: number, moment: number): (price: number) => number {
  const at = new Float64Array(terms.length);
  const inverse = new Float64Array(terms.length);
  const weight = new Float64Array(terms.length);
  let n = 0;
  for (const { strike, forward, markIv, expiry, held } of terms) {
    const years = (expiry - moment) / YEAR_MS;
    if (!(held !== 0 && markIv > 0 && years > 0 && forward > 0 && strike > 0 && spot > 0)) continue;
    const spread = markIv * Math.sqrt(years);
    at[n] = Math.log(forward / strike) + (markIv * markIv * years) / 2;
    inverse[n] = 1 / spread;
    weight[n] = held / (forward * spread);
    n++;
  }
  const scale = (spot * 0.01) / Math.sqrt(2 * Math.PI);
  return (price) => {
    if (!(price > 0)) return 0;
    const moved = Math.log(price / spot);
    let total = 0;
    for (let i = 0; i < n; i++) {
      const d1 = (at[i] + moved) * inverse[i];
      total += weight[i] * Math.exp(-0.5 * d1 * d1);
    }
    return total * price * scale;
  };
}

/** Evenly spaced prices, each a whole multiple of a 1, 2, 2.5 or 5 step, such that `low` to `high` holds about 60. */
export function exposureRows(low: number, high: number): { step: number; prices: number[] } {
  const raw = (high - low) / TARGET_ROWS;
  if (!(raw > 0 && Number.isFinite(raw))) return { step: 0, prices: [] };
  const decade = 10 ** Math.floor(Math.log10(raw));
  const off = (step: number) => Math.abs(Math.log(step / raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * decade).reduce((best, next) => (off(next) < off(best) ? next : best));
  const prices: number[] = [];
  // Rounded to 12 digits, so a price is the same number whichever range it was reached from.
  for (let i = Math.max(1, Math.round(low / step)); i <= Math.round(high / step); i++) prices.push(Number((i * step).toPrecision(12)));
  return { step, prices };
}

export interface ExposureColumn {
  /** Whole pixels: neighbours share an edge. */
  x: number;
  width: number;
  /** The index of the column's last bar. */
  bar: number;
}

/**
 * One column per bar in view, its edges halfway between bar centres. With more than 150 in view, one per block of bars,
 * aligned to multiples of the block's size so the blocks hold still while the chart is panned.
 */
export function exposureColumns(times: readonly number[], width: number, timeToX: (time: number) => number | null): ExposureColumn[] {
  const count = times.length;
  if (count < 2) return [];
  const first = timeToX(times[0]);
  const second = timeToX(times[1]);
  if (first === null || second === null || !(second > first)) return [];
  const spacing = second - first;
  /** The left edge of bar `i`, which is the right edge of the bar before. */
  const edge = (i: number) => {
    if (i <= 0) return first - spacing / 2;
    if (i >= count) return timeToX(times[count - 1])! + spacing / 2;
    return (timeToX(times[i - 1])! + timeToX(times[i])!) / 2;
  };
  /** The first bar for which `reached` holds, or `count`. */
  const search = (reached: (i: number) => boolean) => {
    let from = 0;
    let to = count;
    while (from < to) {
      const middle = (from + to) >> 1;
      if (reached(middle)) to = middle;
      else from = middle + 1;
    }
    return from;
  };
  const start = search((i) => edge(i + 1) > 0);
  const end = search((i) => edge(i) >= width) - 1;
  if (start > end) return [];
  // The bars the pane has room for, not those now in it: a pan at one zoom never changes the blocks.
  const size = Math.max(1, Math.ceil(Math.min(count, Math.round(width / spacing)) / MAX_COLUMNS));
  const columns: ExposureColumn[] = [];
  for (let from = start - (start % size); from <= end; from += size) {
    const to = Math.min(count, from + size);
    const x = Math.round(edge(from));
    const wide = Math.round(edge(to)) - x;
    if (wide > 0) columns.push({ x, width: wide, bar: to - 1 });
  }
  return columns;
}

interface Board {
  terms: Map<number, ExposureTerm[]>;
  /** Cell values by expiry, then column moment, then row price. */
  cells: Map<number, Map<number, Map<number, number>>>;
  size: number;
}

const boards = new WeakMap<OptionsSnapshot, Board>();

function boardOf(snapshot: OptionsSnapshot): Board {
  let board = boards.get(snapshot);
  if (!board) boards.set(snapshot, (board = { terms: new Map(), cells: new Map(), size: 0 }));
  return board;
}

/** The terms of `exposureOptions`, worked out once per snapshot and expiry: every repaint reads them. */
export function heldTerms(snapshot: OptionsSnapshot, expiry: number): ExposureTerm[] {
  const board = boardOf(snapshot);
  let terms = board.terms.get(expiry);
  if (!terms) board.terms.set(expiry, (terms = exposureTerms(exposureOptions(snapshot, expiry))));
  return terms;
}

export interface ExposureView {
  snapshot: OptionsSnapshot;
  expiry: number;
  /** The bar times in seconds, ascending, and each bar's close. */
  times: readonly number[];
  closes: readonly number[];
  width: number;
  height: number;
  timeToX: (time: number) => number | null;
  priceToY: (price: number) => number | null;
  yToPrice: (y: number) => number | null;
  cacheLimit?: number;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ExposureCell extends Rect {
  price: number;
  /** The column's moment, in milliseconds. */
  moment: number;
  value: number;
  sign: 'positive' | 'negative';
  /** |value| against the largest |value| on screen of either sign, above 0 and at most 1. */
  strength: number;
}

export interface ExposureBoard {
  cells: ExposureCell[];
  /** In each column, the cell's place of the row that holds the column's close. */
  spots: Rect[];
  /** How many values the cache did not hold. */
  computed: number;
}

/** The cells and the spot row of the board in view. */
export function exposureCells(view: ExposureView): ExposureBoard {
  const { snapshot, expiry, times, closes, width, height, priceToY, yToPrice } = view;
  const none: ExposureBoard = { cells: [], spots: [], computed: 0 };
  const terms = heldTerms(snapshot, expiry);
  const top = yToPrice(0);
  const bottom = yToPrice(height);
  if (terms.length === 0 || top === null || bottom === null) return none;
  const columns = exposureColumns(times, width, view.timeToX);
  const { step, prices } = exposureRows(Math.min(top, bottom), Math.max(top, bottom));
  const rows = prices.flatMap((price) => {
    // Two rows work out their shared edge from the same number, so they round to the same pixel.
    const i = Math.round(price / step);
    const a = priceToY((i + 0.5) * step);
    const b = priceToY((i - 0.5) * step);
    if (a === null || b === null) return [];
    const y = Math.round(Math.min(a, b));
    const tall = Math.round(Math.max(a, b)) - y;
    return tall > 0 && y < height && y + tall > 0 ? [{ i, price, y, height: tall }] : [];
  });

  const board = boardOf(snapshot);
  if (board.size > (view.cacheLimit ?? CACHE_LIMIT)) {
    board.cells.clear();
    board.size = 0;
  }
  let moments = board.cells.get(expiry);
  if (!moments) board.cells.set(expiry, (moments = new Map()));

  const cells: ExposureCell[] = [];
  const spots: Rect[] = [];
  let computed = 0;
  let max = 0;
  for (const { x, width: wide, bar } of columns) {
    const moment = bar + 1 < times.length ? Math.min(times[bar + 1] * 1000, snapshot.asOf) : snapshot.asOf;
    let values = moments.get(moment);
    if (!values) moments.set(moment, (values = new Map()));
    let kernel: ((price: number) => number) | null = null;
    const close = Math.round(closes[bar] / step);
    for (const row of rows) {
      let value = values.get(row.price);
      if (value === undefined) {
        kernel ??= exposureKernel(terms, snapshot.spot, moment);
        values.set(row.price, (value = kernel(row.price)));
        computed++;
      }
      if (row.i === close) spots.push({ x, y: row.y, width: wide, height: row.height });
      if (value === 0) continue;
      max = Math.max(max, Math.abs(value));
      cells.push({ x, y: row.y, width: wide, height: row.height, price: row.price, moment, value, sign: value > 0 ? 'positive' : 'negative', strength: 0 });
    }
  }
  board.size += computed;
  for (const cell of cells) cell.strength = Math.abs(cell.value) / max;
  return { cells, spots, computed };
}
