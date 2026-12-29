import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OrderFlowTrade } from '../../../shared/orderFlow';
import { encodeTradeHistory, type TradeHistoryPage } from '../../../shared/tradeHistory';
import { ApiHttpError, fetchTradeHistoryApi, type TradeHistoryStart } from './providers/api';
import { createTradeHistoryPager, describeHistory, MAX_BACKFILL_PAGES, MAX_BACKFILL_TRADES } from './tradeHistory';

const NOW = 1_700_000_000_000;
const DEPTH = 86_400_000;
const trade = (time: number): OrderFlowTrade => ({ time, price: 100, size: 1, side: 'sell' });
const page = (times: number[], next: string | null): TradeHistoryPage => ({ ...encodeTradeHistory(times.map(trade)), next, depthMs: DEPTH });

/** A pager whose page `n` (from 0) is what `answer` gives for it. */
function setup(answer: (n: number) => TradeHistoryPage | Error, dropped = 0) {
  const starts: TradeHistoryStart[] = [];
  const got: number[][] = [];
  const signals: AbortSignal[] = [];
  const pager = createTradeHistoryPager({
    fetchPage: async (start, signal) => {
      signals.push(signal);
      const out = answer(starts.push(start) - 1);
      if (out instanceof Error) throw out;
      return out;
    },
    onPage: (trades) => (got.push(trades.map((t) => t.time)), dropped),
    onState: () => undefined,
  });
  return { pager, starts, got, signals };
}
const settle = () => vi.advanceTimersByTimeAsync(0);
/** Page `n` holds the trades of the second `n + 1` before NOW. */
const endless = (n: number) => page([NOW - (n + 1) * 1000], `c${n + 1}`);

describe('the trade history pager', () => {
  beforeEach(() => void vi.useFakeTimers({ now: NOW }));
  afterEach(() => void vi.useRealTimers());

  it('pages newest first until a trade older than the range start arrives', async () => {
    const p = setup(endless);
    p.pager.start(NOW);
    expect(p.pager.state()).toBeNull();
    p.pager.setRangeStart(NOW - 2000);
    expect(p.pager.state()).toEqual({ status: 'loading', backTo: null });
    await settle();
    // The page that only reaches the start is not enough: its millisecond may go on in the next.
    expect(p.starts).toEqual([{ before: NOW }, { cursor: 'c1' }, { cursor: 'c2' }]);
    expect(p.got).toEqual([[NOW - 1000], [NOW - 2000], [NOW - 3000]]);
    expect(p.pager.state()).toEqual({ status: 'done', coveredFrom: NOW - 2000, depthMs: DEPTH });
  });

  it('goes on from where it was when the range start grows older, one chain at a time', async () => {
    const p = setup(endless);
    p.pager.start(NOW);
    p.pager.setRangeStart(NOW - 500);
    p.pager.setRangeStart(NOW - 1500);
    await settle();
    expect(p.starts).toHaveLength(2);
    p.pager.setRangeStart(NOW - 100);
    await settle();
    expect(p.starts).toHaveLength(2);
    p.pager.setRangeStart(NOW - 3500);
    await settle();
    expect(p.starts.slice(2)).toEqual([{ cursor: 'c2' }, { cursor: 'c3' }]);
    expect(p.pager.state()).toMatchObject({ status: 'done', coveredFrom: NOW - 3500 });
  });

  it('covers from the exchange’s depth when there is nothing older, and stays there', async () => {
    const p = setup(() => page([NOW - 1000], null));
    p.pager.setRangeStart(NOW - 2 * DEPTH);
    p.pager.start(NOW);
    await settle();
    expect(p.pager.state()).toEqual({ status: 'done', coveredFrom: NOW - DEPTH, depthMs: DEPTH });
    p.pager.setRangeStart(NOW - 3 * DEPTH);
    await settle();
    expect(p.starts).toHaveLength(1);
  });

  it('stops at the trade budget, and Retry goes on with a fresh one', async () => {
    const size = MAX_BACKFILL_TRADES / 4;
    const p = setup((n) => page(Array.from({ length: size }, () => NOW - (n + 1) * 1000), `c${n + 1}`));
    p.pager.setRangeStart(0);
    p.pager.start(NOW);
    await settle();
    expect(p.starts).toHaveLength(4);
    expect(p.pager.state()).toMatchObject({ status: 'partial', coveredFrom: NOW - 4000 });
    p.pager.retry();
    await settle();
    expect(p.starts).toHaveLength(8);
    expect(p.starts[4]).toEqual({ cursor: 'c4' });
  });

  it('stops at the page budget', async () => {
    const p = setup(endless);
    p.pager.setRangeStart(0);
    p.pager.start(NOW);
    await settle();
    expect(p.starts).toHaveLength(MAX_BACKFILL_PAGES);
    expect(p.pager.state()).toMatchObject({ status: 'partial', coveredFrom: NOW - MAX_BACKFILL_PAGES * 1000 });
  });

  it('stops for good when a page no longer fits, covering from the oldest trade held', async () => {
    const p = setup(() => page([NOW - 3000, NOW - 2000], 'c1'), 1);
    p.pager.setRangeStart(NOW - 5000);
    p.pager.start(NOW);
    await settle();
    const state = p.pager.state()!;
    expect(state).toMatchObject({ status: 'partial', coveredFrom: NOW - 2000, full: true });
    expect(describeHistory(state, 'Binance', 'UTC', () => undefined)).not.toHaveProperty('retry');
    p.pager.setRangeStart(0);
    p.pager.retry();
    await settle();
    expect(p.starts).toHaveLength(1);
    expect(p.pager.state()).toEqual(state);
  });

  it('says the server’s reason when a page fails, and Retry asks for that page again', async () => {
    let fail = true;
    const p = setup((n) => (n === 1 && fail ? new ApiHttpError('Binance is rate limiting trade history; retry in 30 s', 502) : endless(Math.min(n, 1))));
    p.pager.setRangeStart(NOW - 1500);
    p.pager.start(NOW);
    await settle();
    expect(p.pager.state()).toEqual({ status: 'partial', coveredFrom: NOW - 1000, reason: 'Binance is rate limiting trade history; retry in 30 s', depthMs: DEPTH });
    fail = false;
    p.pager.retry();
    await settle();
    expect(p.starts.slice(1)).toEqual([{ cursor: 'c1' }, { cursor: 'c1' }]);
    expect(p.pager.state()).toMatchObject({ status: 'done', coveredFrom: NOW - 1500 });
  });

  it('is unavailable after a 404, and asks no more', async () => {
    const p = setup(() => new ApiHttpError('Trade history for Bybit is not available yet', 404));
    p.pager.setRangeStart(NOW - 1000);
    p.pager.start(NOW);
    await settle();
    expect(p.pager.state()).toEqual({ status: 'unavailable' });
    p.pager.setRangeStart(0);
    p.pager.retry();
    await settle();
    expect(p.starts).toHaveLength(1);
  });

  it('aborts on stop and hands nothing on afterwards', async () => {
    const p = setup(endless);
    p.pager.setRangeStart(0);
    p.pager.start(NOW);
    p.pager.stop();
    await settle();
    expect(p.signals[0].aborted).toBe(true);
    expect(p.got).toEqual([]);
    expect(p.starts).toHaveLength(1);
  });
});

describe('the history endpoint’s client', () => {
  afterEach(() => void vi.unstubAllGlobals());

  it('asks by moment and then by cursor, and a page decodes into trades', async () => {
    const fetch = vi.fn(async (_url: string) => new Response(JSON.stringify(page([NOW - 1], 'abc'))));
    vi.stubGlobal('fetch', fetch);
    await fetchTradeHistoryApi('binance', 'BTCUSDT', { before: NOW });
    await fetchTradeHistoryApi('binance', 'BTCUSDT', { cursor: 'abc' });
    expect(fetch.mock.calls.map((c) => c[0])).toEqual([`/api/trades?provider=binance&symbol=BTCUSDT&before=${NOW}`, '/api/trades?provider=binance&symbol=BTCUSDT&cursor=abc']);
  });
});

describe('what the legend says of the history', () => {
  const retry = () => undefined;
  const say = (state: Parameters<typeof describeHistory>[0]) => describeHistory(state, 'Binance', 'UTC', retry);

  it('names each state, with Retry only after a failure', () => {
    expect(say({ status: 'loading', backTo: null })).toEqual({ chip: 'Loading history', text: "Filling earlier bars from the exchange's recent trades." });
    expect(say({ status: 'loading', backTo: NOW }).text).toMatch(/back to 14 Nov 2023, 22:13 so far\.$/);
    expect(say({ status: 'done', coveredFrom: NOW, depthMs: DEPTH })).toEqual({
      chip: 'Since 14 Nov 2023, 22:13',
      text: 'Footprint goes back to 14 Nov 2023, 22:13. Binance serves its last 24 hours of trades; older bars are shaded.',
    });
    expect(say({ status: 'done', coveredFrom: NOW, depthMs: 3_600_000 }).text).toContain('serves its last hour of trades');
    expect(say({ status: 'partial', coveredFrom: null, reason: 'HTTP 500' })).toEqual({ chip: 'History incomplete', text: 'HTTP 500.', retry });
    expect(say({ status: 'unavailable' })).toMatchObject({ chip: 'Live only', text: expect.stringContaining('Binance has no trade history yet') });
  });
});
