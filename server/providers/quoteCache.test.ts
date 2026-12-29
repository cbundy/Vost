import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Candle, QuoteKey } from '../../shared/market.ts';
import { UpstreamError } from './errors.ts';
import { createQuoteCache, loadQuotes, parseQuoteItems, QUOTE_CACHE_MS, toQuote } from './quoteCache.ts';

afterEach(() => vi.restoreAllMocks());

const candle = (open: number, close: number, time = 0): Candle => ({ time, open, high: Math.max(open, close), low: Math.min(open, close), close, volume: 1 });
const DAY = [candle(100, 110), candle(110, 90, 3600), candle(90, 103.456, 7200)];
const item = (symbol: string): QuoteKey => ({ provider: 'binance', symbol });

/** A loader that records what it was asked for and answers `DAY`. */
function loader() {
  const asked: string[] = [];
  return { asked, history: async (i: QuoteKey) => (asked.push(i.symbol), DAY) };
}

describe('toQuote', () => {
  it("changes from the first bar's open to the last close, with the closes as points", () => {
    expect(toQuote('A', DAY)).toEqual({ last: 103.456, changePct: 3.46, points: [110, 90, 103.456] });
  });
  it('keeps the last 24 bars only', () => {
    const many = Array.from({ length: 30 }, (_, i) => candle(i + 1, i + 2, i * 3600));
    const q = toQuote('A', many);
    expect(q.points).toHaveLength(24);
    expect(q.changePct).toBe(Math.round(((31 - 7) / 7) * 10_000) / 100);
  });
  it('has no change from an open of 0', () => {
    expect(toQuote('A', [candle(0, 5)])).toEqual({ last: 5, changePct: null, points: [5] });
  });
});

describe('parseQuoteItems', () => {
  it('splits at the first colon and keeps duplicates in order', () => {
    expect(parseQuoteItems('cn-hk:SSE:600519,binance:BTCUSDT,binance:BTCUSDT')).toEqual([{ provider: 'cn-hk', symbol: 'SSE:600519' }, item('BTCUSDT'), item('BTCUSDT')]);
  });
  it.each(['binance:', ':BTC', 'BTC', 'binance:A,'])('refuses %s', (raw) => {
    expect(() => parseQuoteItems(raw)).toThrow(/must be <provider>:<symbol>/);
  });
  it('takes 40 items and no more', () => {
    expect(parseQuoteItems(Array(40).fill('binance:A').join(','))).toHaveLength(40);
    expect(() => parseQuoteItems(Array(41).fill('binance:A').join(','))).toThrow('items takes at most 40 entries');
  });
});

describe('loadQuotes', () => {
  it('asks once per symbol within the minute and again after it', async () => {
    let now = 1000;
    const cache = createQuoteCache(() => now);
    const l = loader();
    const first = await loadQuotes(cache, [item('btc')], l.history);
    now += QUOTE_CACHE_MS - 1;
    const second = await loadQuotes(cache, [item('BTC')], l.history);
    expect(l.asked).toEqual(['btc']);
    expect(second).toEqual([{ ...first[0], symbol: 'BTC' }]);
    now += 1;
    await loadQuotes(cache, [item('BTC')], l.history);
    expect(l.asked).toEqual(['btc', 'BTC']);
  });

  it('shares one load between concurrent asks and duplicate items', async () => {
    const cache = createQuoteCache();
    const l = loader();
    const [a, b] = await Promise.all([loadQuotes(cache, [item('A'), item('A')], l.history), loadQuotes(cache, [item('A')], l.history)]);
    expect(l.asked).toEqual(['A']);
    expect(a).toEqual([b[0], b[0]]);
  });

  it('reports a failed item without caching it, and answers the others', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const cache = createQuoteCache();
    let fail = true;
    let asked = 0;
    const history = async (i: QuoteKey): Promise<Candle[]> => {
      if (i.symbol !== 'BAD') return DAY;
      asked++;
      if (fail) throw new UpstreamError('Binance', 'api.binance.com', 500, '', 'Binance: down');
      return DAY;
    };
    const out = await loadQuotes(cache, [item('GOOD'), item('BAD')], history);
    expect(out[0]).toMatchObject({ symbol: 'GOOD', last: 103.456 });
    expect(out[1]).toEqual({ provider: 'binance', symbol: 'BAD', error: 'Binance: down' });
    fail = false;
    expect((await loadQuotes(cache, [item('BAD')], history))[0]).toMatchObject({ last: 103.456 });
    expect(asked).toBe(2);
  });

  it('reports no bars as an error and hides an internal one', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const out = await loadQuotes(createQuoteCache(), [item('NONE'), item('BUG')], async (i) => {
      if (i.symbol === 'BUG') throw new TypeError('secret detail');
      return [];
    });
    expect(out).toEqual([
      { ...item('NONE'), error: 'No data returned for NONE' },
      { ...item('BUG'), error: 'Internal server error' },
    ]);
    expect(log).toHaveBeenCalled();
  });

  it('runs at most 8 loads at once and keeps the request order', async () => {
    let running = 0;
    let most = 0;
    const items = Array.from({ length: 20 }, (_, i) => item(`S${i}`));
    const out = await loadQuotes(createQuoteCache(), items, async (i) => {
      most = Math.max(most, ++running);
      // Later items finish first.
      for (let n = 0; n < 40 - Number(i.symbol.slice(1)); n++) await Promise.resolve();
      running--;
      return DAY;
    });
    expect(most).toBe(8);
    expect(out.map((q) => q.symbol)).toEqual(items.map((i) => i.symbol));
  });
});
