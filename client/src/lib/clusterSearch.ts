/**
 * Cluster search: finds the footprint cells (a bar's price row) that satisfy rules on volume, delta, imbalance, stacked
 * imbalances and unfinished auctions, grouped with AND and OR; says the query in words; and scans many bars in short
 * slices that can be cancelled.
 */
import { uid } from '../types';
import { MAX_FOOTPRINT_BARS, type FootprintBar } from './footprint';
import { atLeast, imbalances, stackedImbalances, type ImbalanceRules } from './footprintImbalance';
import { unfinishedAuctions } from './footprintLevels';
import { isImbalanceRatio, MAX_STACKED_MIN } from './footprintSettings';
import type { TradeHistoryState } from './tradeHistory';

export const CLUSTER_TYPES = [
  { value: 'volume', label: 'Volume' },
  { value: 'delta', label: 'Delta' },
  { value: 'imbalance', label: 'Imbalance' },
  { value: 'stacked', label: 'Stacked imbalances' },
  { value: 'auction', label: 'Unfinished auction' },
] as const;
export type ClusterType = (typeof CLUSTER_TYPES)[number]['value'];

export const CLUSTER_SIDES = [
  { value: 'any', label: 'Any side' },
  { value: 'buy', label: 'Buy' },
  { value: 'sell', label: 'Sell' },
] as const;
export type ClusterSide = (typeof CLUSTER_SIDES)[number]['value'];

/** One condition. Each type reads its own fields; the others are kept, so that switching type loses nothing. */
export interface ClusterRule {
  id: string;
  type: ClusterType;
  side: ClusterSide;
  minVolume: number;
  minDelta: number;
  ratio: number;
  minStack: number;
}

export type ClusterMode = 'and' | 'or';

export interface ClusterGroup {
  id: string;
  mode: ClusterMode;
  rules: ClusterRule[];
}

export interface ClusterQuery {
  mode: ClusterMode;
  groups: ClusterGroup[];
}

export type ClusterRange = 'visible' | 'loaded';

/** A cell that satisfies the query: its bar, its row (by lowest price) at `rowSize`, and the rules that matched. */
export interface ClusterHit {
  time: number;
  price: number;
  rowSize: number;
  label: string;
}

/** How imbalances are judged, but for the ratio, which each rule names. */
export type ClusterImbalanceRules = Omit<ImbalanceRules, 'ratio'>;

export const MAX_HITS = 2000;
/** How long a scan works before it yields to the page. */
export const SCAN_SLICE_MS = 8;

export const newRule = (patch: Partial<ClusterRule> = {}): ClusterRule => ({
  id: uid('cr-'),
  type: 'stacked',
  side: 'any',
  minVolume: 1,
  minDelta: 1,
  ratio: 3,
  minStack: 3,
  ...patch,
});

export const newGroup = (rules: ClusterRule[] = [newRule()]): ClusterGroup => ({ id: uid('cg-'), mode: 'and', rules });

export const singleRuleQuery = (patch: Partial<ClusterRule> = {}): ClusterQuery => ({ mode: 'and', groups: [newGroup([newRule(patch)])] });

/** Whether a rule's fields are all in range: what a stored one must satisfy. */
export const isValidRule = (r: Omit<ClusterRule, 'id'>): boolean =>
  CLUSTER_TYPES.some((t) => t.value === r.type) &&
  CLUSTER_SIDES.some((s) => s.value === r.side) &&
  Number.isFinite(r.minVolume) &&
  r.minVolume >= 0 &&
  Number.isFinite(r.minDelta) &&
  r.minDelta > 0 &&
  isImbalanceRatio(r.ratio) &&
  Number.isInteger(r.minStack) &&
  r.minStack >= 1 &&
  r.minStack <= MAX_STACKED_MIN;

/** The groups that hold a rule: an empty one asks nothing. */
const askedGroups = ({ groups }: ClusterQuery): ClusterGroup[] => groups.filter((g) => g.rules.length > 0);

export const canScan = (query: ClusterQuery): boolean => askedGroups(query).length > 0;

/** Whether the query is still the one a new search starts with. */
export function isDefaultQuery({ groups }: ClusterQuery): boolean {
  if (groups.length !== 1 || groups[0].rules.length !== 1) return false;
  const rule = groups[0].rules[0];
  const plain = newRule({ id: rule.id });
  return (Object.keys(plain) as (keyof ClusterRule)[]).every((k) => rule[k] === plain[k]);
}

/** A rule as a result row names it: "Stacked imbalances ≥ 3 (Buy)". */
export function describeRule({ type, side, minVolume, minDelta, ratio, minStack }: ClusterRule): string {
  const on = side === 'buy' ? ' (Buy)' : side === 'sell' ? ' (Sell)' : '';
  switch (type) {
    case 'volume':
      return `Volume ≥ ${minVolume}${on}`;
    case 'delta':
      return side === 'sell' ? `Delta ≤ -${minDelta}${on}` : side === 'buy' ? `Delta ≥ ${minDelta}${on}` : `Delta ≥ ${minDelta} either way`;
    case 'imbalance':
      return `Imbalance ≥ ${ratio}x${on}`;
    case 'stacked':
      return `Stacked imbalances ≥ ${minStack}${on}`;
    case 'auction':
      return `Unfinished auction${on}`;
  }
}

/** A rule as part of the sentence that writes the query out. */
function phrase({ type, side, minVolume, minDelta, ratio, minStack }: ClusterRule): string {
  const word = side === 'any' ? '' : `${side} `;
  switch (type) {
    case 'volume':
      return `a price traded ${minVolume} or more ${word}volume`;
    case 'delta':
      return side === 'sell' ? `delta reached -${minDelta} or less` : side === 'buy' ? `delta reached +${minDelta} or more` : `delta reached ${minDelta} or more either way`;
    case 'imbalance':
      return `${side === 'any' ? 'an ' : `a ${side} `}imbalance of ${ratio}x or more formed`;
    case 'stacked':
      return `${minStack} or more consecutive ${word}imbalances formed${side === 'any' ? ' on one side' : ''}`;
    case 'auction':
      return side === 'buy' ? 'the top of the bar was left unfinished' : side === 'sell' ? 'the bottom of the bar was left unfinished' : 'an end of the bar was left unfinished';
  }
}

export function describeQuery(query: ClusterQuery, range: ClusterRange): string {
  const groups = askedGroups(query);
  if (groups.length === 0) return 'Add a rule to describe the cells to find.';
  const join = (mode: ClusterMode) => (mode === 'and' ? ' AND ' : ' OR ');
  const said = groups.map((g) => {
    const text = g.rules.map(phrase).join(join(g.mode));
    return groups.length > 1 && g.rules.length > 1 ? `(${text})` : text;
  });
  return `Find bars in the ${range} range where ${said.join(join(query.mode))}.`;
}

/** For each row of the bar, the side on which the rule matched it, or null. */
function judge(bar: FootprintBar, rowSize: number, rule: ClusterRule, detection: ClusterImbalanceRules): (ClusterSide | null)[] {
  const { rows } = bar;
  const sided = (buy: (i: number) => boolean, sell: (i: number) => boolean): (ClusterSide | null)[] =>
    rows.map((_, i) => {
      const b = rule.side !== 'sell' && buy(i);
      const s = rule.side !== 'buy' && sell(i);
      return b && s ? 'any' : b ? 'buy' : s ? 'sell' : null;
    });
  switch (rule.type) {
    case 'volume':
      return rows.map((r) => (atLeast(rule.side === 'any' ? r.buy + r.sell : r[rule.side], rule.minVolume) ? rule.side : null));
    case 'delta':
      return sided(
        (i) => atLeast(rows[i].delta, rule.minDelta),
        (i) => atLeast(-rows[i].delta, rule.minDelta),
      );
    case 'imbalance':
    case 'stacked': {
      const flags = imbalances(bar, rowSize, { ...detection, ratio: rule.ratio });
      if (rule.type === 'imbalance') {
        return sided(
          (i) => flags[i].buy,
          (i) => flags[i].sell,
        );
      }
      const stacked = { buy: new Set<number>(), sell: new Set<number>() };
      for (const { side, from, to } of stackedImbalances(flags, rule.minStack)) for (let i = from; i <= to; i++) stacked[side].add(i);
      return sided(
        (i) => stacked.buy.has(i),
        (i) => stacked.sell.has(i),
      );
    }
    case 'auction': {
      const open = unfinishedAuctions(bar);
      return sided(
        (i) => i === 0 && open.top,
        (i) => i === rows.length - 1 && open.bottom,
      );
    }
  }
}

/** The cells of one bar that satisfy the query, lowest price first. `time` is the bar's. */
export function matchBar(time: number, bar: FootprintBar, rowSize: number, query: ClusterQuery, detection: ClusterImbalanceRules): ClusterHit[] {
  const groups = askedGroups(query).map((g) => ({ mode: g.mode, rules: g.rules.map((rule) => ({ rule, sides: judge(bar, rowSize, rule, detection) })) }));
  if (groups.length === 0) return [];
  const hits: ClusterHit[] = [];
  // Rows are highest first.
  for (let i = bar.rows.length - 1; i >= 0; i--) {
    const labels = new Set<string>();
    const met = groups.map((g) => {
      const matched = g.rules.filter((r) => r.sides[i] !== null);
      const ok = g.mode === 'and' ? matched.length === g.rules.length : matched.length > 0;
      // A rule for either side is named by the side it matched on.
      if (ok) for (const { rule, sides } of matched) labels.add(describeRule({ ...rule, side: sides[i]! }));
      return ok;
    });
    if (query.mode === 'and' ? met.every(Boolean) : met.some(Boolean)) hits.push({ time, price: bar.rows[i].price, rowSize, label: [...labels].join(', ') });
  }
  return hits;
}

/** A starting "large delta" for these cells: their 99th percentile of |delta| to two figures; null without any delta. */
export function largeDeltaDefault(bars: readonly FootprintBar[]): number | null {
  const sizes = bars.flatMap((b) => b.rows.map((r) => Math.abs(r.delta))).filter((d) => d > 0);
  if (sizes.length === 0) return null;
  sizes.sort((a, b) => a - b);
  return Number(sizes[Math.floor((sizes.length - 1) * 0.99)].toPrecision(2));
}

export interface ScanInput {
  /** The bars to scan, ascending. */
  times: readonly number[];
  /** The bar at a time, or null when it holds no trades. */
  barAt(time: number): FootprintBar | null;
  rowSize: number;
  query: ClusterQuery;
  detection: ClusterImbalanceRules;
}

export interface ScanOptions {
  signal: AbortSignal;
  sliceMs?: number;
  now?: () => number;
  yieldFn?: () => Promise<void>;
}

export interface ScanResult {
  /** In time order, then price. */
  hits: ClusterHit[];
  /** Bars that hold trades. */
  scanned: number;
  /** There were more than `MAX_HITS`: these are the first. */
  capped: boolean;
}

const nextTask = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/** Scans the bars, yielding to the page between slices of work. Null when cancelled: a cancelled scan has no result. */
export async function runScan(
  { times, barAt, rowSize, query, detection }: ScanInput,
  { signal, sliceMs = SCAN_SLICE_MS, now = () => performance.now(), yieldFn = nextTask }: ScanOptions,
): Promise<ScanResult | null> {
  const out: ScanResult = { hits: [], scanned: 0, capped: false };
  // The first slice starts a task later, so that the page shows the scan has begun.
  await yieldFn();
  if (signal.aborted) return null;
  let started = now();
  for (const time of times) {
    if (now() - started >= sliceMs) {
      await yieldFn();
      if (signal.aborted) return null;
      started = now();
    }
    const bar = barAt(time);
    if (!bar) continue;
    out.scanned++;
    if (out.capped) continue;
    for (const hit of matchBar(time, bar, rowSize, query, detection)) {
      if (out.hits.length === MAX_HITS) {
        out.capped = true;
        break;
      }
      out.hits.push(hit);
    }
  }
  return out;
}

/** The bars of `times` within the chart's visible time range. */
export const timesWithin = (times: readonly number[], range: { from: number; to: number } | null): number[] => (range ? times.filter((t) => t >= range.from && t <= range.to) : []);

/** How far back the footprint reached when a scan ran, which an extension goes on from. */
export interface ScanEdge {
  /** The oldest bar the footprint held, scanned or not; null when it held none. */
  oldest: number | null;
  /** That bar was only partly filled then. */
  partly: boolean;
  /** That bar was among those scanned. */
  counted: boolean;
}

/** The edge of a scan of `times`, chosen from the `held` bars (ascending). */
export function scanEdge(held: readonly number[], times: readonly number[], coveredFrom: number | null): ScanEdge {
  const oldest = held[0] ?? null;
  return { oldest, partly: oldest !== null && (coveredFrom === null || coveredFrom > oldest * 1000), counted: oldest !== null && times.includes(oldest) };
}

/**
 * The newly covered bars an extension adds to a scan whose edge was `oldest`: those older, and that bar too when it was
 * only partly filled then. Bars held but left off screen by a visible range scan are not new.
 */
export const extensionTimes = (times: readonly number[], oldest: number | null, partly: boolean): number[] =>
  oldest === null ? [...times] : times.filter((t) => t < oldest || (partly && t === oldest));

/** A scan with the older bars of an extension put before it; `rescanned` is the time it scanned again, if any. */
export function extendResult(before: ScanResult, older: ScanResult, rescanned: number | null): ScanResult {
  const hits = [...older.hits, ...before.hits.filter((h) => h.time !== rescanned)];
  return {
    hits: hits.slice(0, MAX_HITS),
    scanned: before.scanned + older.scanned - (rescanned !== null && older.scanned > 0 ? 1 : 0),
    capped: before.capped || older.capped || hits.length > MAX_HITS,
  };
}

const hitTimeFormats = new Map<string, Intl.DateTimeFormat>();

/** "Dec 6, 13:00" in the zone. */
export function fmtHitTime(sec: number, timeZone: string): string {
  let format = hitTimeFormats.get(timeZone);
  if (!format) hitTimeFormats.set(timeZone, (format = new Intl.DateTimeFormat('en-US', { timeZone, month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })));
  return format.format(sec * 1000);
}

/** The footprint settings an imbalance rule is judged by. */
export const detectionOf = (s: { imbalanceMethod: ImbalanceRules['method']; skipZero: boolean; imbalanceMinVolume: number; }): ClusterImbalanceRules => ({
  method: s.imbalanceMethod,
  skipZero: s.skipZero,
  minVolume: s.imbalanceMinVolume,
});

/** What decides whether a scan can reach further back. */
export interface ExtendState {
  /** The chart's bars are a dataset, a chart range or a replay, which are never paged. */
  fixed: boolean;
  /** The series has no older bars. */
  historyStart: boolean;
  /** The chart holds as many bars as it loads. */
  atCap: boolean;
  /** The open time (seconds) of the chart's oldest bar. */
  oldestCandle: number | null;
  /** Bars the footprint holds. */
  footprintBars: number;
  history: TradeHistoryState | null;
}

/** Why the scan cannot be extended to older bars, or null when it can. */
export function extendBlocked({ fixed, historyStart, atCap, oldestCandle, footprintBars, history }: ExtendState): string | null {
  if (footprintBars >= MAX_FOOTPRINT_BARS || (history?.status === 'partial' && history.full)) return 'The footprint holds as many trades as it can.';
  if (history?.status === 'unavailable') return 'The exchange has no trade history to reach older bars with.';
  // The history ended at the exchange's depth, and the chart already reaches past it.
  if (history?.status === 'done' && oldestCandle !== null && oldestCandle * 1000 < history.coveredFrom) return 'The exchange serves no older trades.';
  if (fixed) return 'A dataset, chart range or replay cannot load older bars.';
  if (historyStart) return 'There are no older bars to load.';
  if (atCap) return 'The chart holds as many bars as it can.';
  return null;
}
