/**
 * Fills a market's footprint with its past trades: pages of the server's trade history, newest first, until the chart's
 * loaded range is covered, the exchange serves no more, the budget is spent or a page fails.
 */
import type { OrderFlowTrade } from '../../../shared/orderFlow.ts';
import { decodeTradeHistory, type TradeHistoryPage } from '../../../shared/tradeHistory.ts';
import { fmtTime } from './format';
import { ApiHttpError, type TradeHistoryStart } from './providers/api';

/** Most history trades one budget loads: well under the footprint's cap, so that live trades still have room. */
export const MAX_BACKFILL_TRADES = 100_000;
/** Most pages one budget asks for, which bounds the exchange calls one chart makes. */
export const MAX_BACKFILL_PAGES = 20;

const BUDGET_REASON = 'The limit of history loaded at once was reached.';
const FULL_REASON = 'The footprint holds as many trades as it can.';

/** Times are UNIX milliseconds. A `coveredFrom` is null when no history trade is held. */
export type TradeHistoryState =
  | { status: 'loading'; backTo: number | null; depthMs?: number }
  | { status: 'done'; coveredFrom: number; depthMs?: number }
  /** `full` when nothing more can be held, so there is nothing to retry. */
  | { status: 'partial'; coveredFrom: number | null; reason: string; depthMs?: number; full?: boolean }
  | { status: 'unavailable' };

export interface TradeHistoryPager {
  /** Fixes the moment the history ends before. Only the first call counts. */
  start(before: number): void;
  /** The open time of the chart's oldest bar: the history reaches back to it, and further when it grows older. */
  setRangeStart(time: number): void;
  /** Goes on from where it stopped, on a fresh budget. */
  retry(): void;
  /** Aborts; nothing is handed on afterwards. */
  stop(): void;
  /** Null until both the start and the range are known. */
  state(): TradeHistoryState | null;
}

export interface TradeHistoryPagerOptions {
  fetchPage(start: TradeHistoryStart, signal: AbortSignal): Promise<TradeHistoryPage>;
  /** Takes a page's trades, ascending, older than every page before; returns how many of its oldest did not fit. */
  onPage(trades: OrderFlowTrade[]): number;
  onState(): void;
}

export function createTradeHistoryPager({ fetchPage, onPage, onState }: TradeHistoryPagerOptions): TradeHistoryPager {
  const abort = new AbortController();
  let end: number | null = null;
  let rangeStart: number | null = null;
  /** Where the next page starts, or null when the exchange serves nothing older. */
  let next: TradeHistoryStart | null = null;
  let state: TradeHistoryState | null = null;
  /** Time of the oldest history trade held. */
  let oldest: number | null = null;
  /** Where the exchange's depth ended the history. */
  let floor = 0;
  let depthMs: number | undefined;
  let pages = 0;
  let trades = 0;
  let running = false;
  let full = false;

  const settle = (value: TradeHistoryState): void => {
    state = value;
    onState();
  };
  const partial = (reason: string): void => settle({ status: 'partial', coveredFrom: oldest, reason, depthMs });

  const run = async (): Promise<void> => {
    if (running || full || abort.signal.aborted || end === null || rangeStart === null || state?.status === 'unavailable') return;
    running = true;
    try {
      for (;;) {
        // Trades of one millisecond can be split between pages: the range is held once an older one has arrived.
        if (rangeStart >= end || (oldest !== null && oldest < rangeStart)) return settle({ status: 'done', coveredFrom: rangeStart, depthMs });
        if (!next) return settle({ status: 'done', coveredFrom: floor, depthMs });
        if (pages >= MAX_BACKFILL_PAGES || trades >= MAX_BACKFILL_TRADES) return partial(BUDGET_REASON);
        if (state?.status !== 'loading') settle({ status: 'loading', backTo: oldest, depthMs });
        pages++;
        const page = await fetchPage(next, abort.signal);
        if (abort.signal.aborted) return;
        const found = decodeTradeHistory(page);
        depthMs = page.depthMs;
        trades += found.length;
        const dropped = onPage(found);
        if (dropped < found.length) oldest = found[dropped].time;
        next = page.next === null ? null : { cursor: page.next };
        if (!next) floor = Date.now() - page.depthMs;
        // What did not fit is gone: there is nothing to resume from.
        if (dropped > 0) {
          full = true;
          return settle({ status: 'partial', coveredFrom: oldest, reason: FULL_REASON, depthMs, full });
        }
        settle({ status: 'loading', backTo: oldest, depthMs });
      }
    } catch (err) {
      if (abort.signal.aborted) return;
      if (err instanceof ApiHttpError && err.status === 404) return settle({ status: 'unavailable' });
      partial(err instanceof ApiHttpError ? err.message : 'The Vost server could not be reached.');
    } finally {
      running = false;
    }
  };

  return {
    start(before) {
      if (end !== null) return;
      end = before;
      next = { before };
      void run();
    },
    setRangeStart(time) {
      const older = rangeStart === null || time < rangeStart;
      rangeStart = time;
      if (older) void run();
    },
    retry() {
      if (running) return;
      pages = 0;
      trades = 0;
      void run();
    },
    stop: () => abort.abort(),
    state: () => state,
  };
}

/** What the legend says about the history: the chip's words, the popover's, and Retry after a failure. */
export interface FootprintHistoryNote {
  chip: string;
  text: string;
  retry?: () => void;
}

export function describeHistory(state: TradeHistoryState, exchange: string, timeZone: string | undefined, retry: () => void): FootprintHistoryNote {
  const at = (ms: number): string => fmtTime(Math.floor(ms / 1000), { timeZone });
  switch (state.status) {
    case 'loading':
      return { chip: 'Loading history', text: `Filling earlier bars from the exchange's recent trades${state.backTo === null ? '' : `, back to ${at(state.backTo)} so far`}.` };
    case 'done': {
      const hours = state.depthMs === undefined ? null : Math.round(state.depthMs / 3_600_000);
      const serves = hours === null ? '' : ` ${exchange} serves its last ${hours <= 1 ? 'hour' : `${hours} hours`} of trades; older bars are shaded.`;
      return { chip: `Since ${at(state.coveredFrom)}`, text: `Footprint goes back to ${at(state.coveredFrom)}.${serves}` };
    }
    case 'partial':
      return { chip: 'History incomplete', text: /[.!?]$/.test(state.reason) ? state.reason : `${state.reason}.`, ...(!state.full && { retry }) };
    case 'unavailable':
      return { chip: 'Live only', text: `${exchange} has no trade history yet, so the footprint fills from live trades only.` };
  }
}
