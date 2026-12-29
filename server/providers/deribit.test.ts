import { describe, expect, it, vi } from 'vitest';
import { deribitBook, deribitDvol, deribitDvolRange, DVOL_MAX_PAGES, deribitIndexPrice, deribitInstruments, deribitTradesSince, DVOL_DAYS } from './deribit.ts';
import { UpstreamError } from './errors.ts';
import { fakeFetch } from './testing.ts';

/* Slices of answers recorded from www.deribit.com on 2026-12-28, unused fields trimmed. */
const rpc = (result: unknown) => ({ jsonrpc: '2.0', result, usIn: 1798493122372591, testnet: false });
const INSTRUMENTS = rpc([
  { instrument_name: 'BTC-29DEC26-44000-C', expiration_timestamp: 1798531200000, contract_size: 1.0, strike: 4.4e4, option_type: 'call', quote_currency: 'BTC', state: 'open' },
  { instrument_name: 'BTC-29DEC26-44000-P', expiration_timestamp: 1798531200000, contract_size: 1.0, strike: 4.4e4, option_type: 'put', quote_currency: 'BTC', state: 'open' },
]);
const BOOK = rpc([
  { instrument_name: 'BTC-29JAN27-90000-C', bid_price: 0.0004, ask_price: 0.0007, open_interest: 579.9, mark_price: 4.9745e-4, interest_rate: 0.0, underlying_price: 48916.9, mark_iv: 80.52, volume: 2.0, quote_currency: 'BTC' },
  { instrument_name: 'BTC-25JUN27-65000-P', bid_price: null, ask_price: 0.3745, open_interest: 1090.7, mark_price: 0.36898871, interest_rate: 0.0, underlying_price: 49663.26, mark_iv: 54.16, volume: 0.0, quote_currency: 'BTC' },
]);
const TRADES = rpc({
  trades: [{ trade_id: '500328545', timestamp: 1798493029240, iv: 57.05, price: 0.104, direction: 'sell', index_price: 48788.62, instrument_name: 'BTC-26MAR27-50000-C', amount: 0.1, contracts: 0.1 }],
  has_more: true,
});
const INDEX = rpc({ estimated_delivery_price: 48766.09, index_price: 48766.09 });
const DVOL = rpc({
  data: [
    [1798480800000, 62.15, 62.22, 61.93, 62.07],
    [1798484400000, 62.07, 62.08, 61.87, 61.87],
  ],
  continuation: null,
});

const serve = (body: unknown) => fakeFetch(() => body);

describe('Deribit parser', () => {
  it('reads the instruments', async () => {
    const f = serve(INSTRUMENTS);
    expect(await deribitInstruments('BTC', { fetch: f.fetch })).toEqual([
      { name: 'BTC-29DEC26-44000-C', strike: 44000, expiry: 1798531200000, type: 'call', contractSize: 1 },
      { name: 'BTC-29DEC26-44000-P', strike: 44000, expiry: 1798531200000, type: 'put', contractSize: 1 },
    ]);
    expect(f.urls).toEqual(['https://www.deribit.com/api/v2/public/get_instruments?currency=BTC&kind=option']);
  });

  it('turns the coin prices of the book into USD at the underlying price, and IV into a decimal', async () => {
    const [call, put] = await deribitBook('BTC', { fetch: serve(BOOK).fetch });
    expect(call).toMatchObject({ name: 'BTC-29JAN27-90000-C', markIv: expect.closeTo(0.8052, 10), openInterest: 579.9, volume: 2, forward: 48916.9 });
    expect(call.bid).toBeCloseTo(0.0004 * 48916.9, 8);
    expect(call.ask).toBeCloseTo(0.0007 * 48916.9, 8);
    expect(call.mark).toBeCloseTo(4.9745e-4 * 48916.9, 8);
    expect(put.bid).toBeNull();
    expect(put.ask).toBeCloseTo(0.3745 * 49663.26, 8);
  });

  it('reads the trades, with the premium in USD at the index price', async () => {
    const f = serve(TRADES);
    const pages = [];
    for await (const page of deribitTradesSince('BTC', 1798400000000, 1798500000000, { fetch: f.fetch }, 1)) pages.push(page);
    // One page was allowed, and Deribit has more.
    expect(pages).toEqual([{ trades: [expect.anything()], more: true }]);
    const [t] = pages[0].trades;
    expect(t).toMatchObject({ id: '500328545', combo: false, block: false, instrument: 'BTC-26MAR27-50000-C', side: 'sell', size: 0.1, iv: expect.closeTo(0.5705, 10), time: 1798493029240 });
    expect(t.premium).toBeCloseTo(0.104 * 0.1 * 48788.62, 8);
    expect(f.urls).toEqual(['https://www.deribit.com/api/v2/public/get_last_trades_by_currency_and_time?currency=BTC&kind=option&start_timestamp=1798400000000&end_timestamp=1798500000000&count=1000&sorting=asc']);
  });

  it('reads the index price and the hourly DVOL closes of the last 7 days', async () => {
    const index = serve(INDEX);
    expect(await deribitIndexPrice('BTC', { fetch: index.fetch })).toBe(48766.09);
    expect(index.urls[0]).toContain('get_index_price?index_name=btc_usd');

    const dvol = serve(DVOL);
    const now = 1798488000000;
    expect(await deribitDvol('ETH', { fetch: dvol.fetch }, now)).toEqual([
      [1798480800000, 62.07],
      [1798484400000, 61.87],
    ]);
    expect(dvol.urls[0]).toContain(`currency=ETH&start_timestamp=${now - DVOL_DAYS * 86_400_000}&end_timestamp=${now}&resolution=3600`);
  });

  it.each([
    ['a JSON-RPC error', () => ({ jsonrpc: '2.0', error: { code: 10028, message: 'too_many_requests' } }), /too_many_requests/],
    ['an answer without a result', () => ({ jsonrpc: '2.0' }), /without result/],
    ['a result of another shape', () => rpc({ nothing: true }), /unexpected answer/],
    ['HTTP 400', () => new Response('{"error":{"message":"Invalid params"}}', { status: 400 }), /HTTP 400/],
  ])('raises an UpstreamError for %s', async (_name, reply, message) => {
    const err = await deribitBook('BTC', { fetch: fakeFetch(reply).fetch }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(UpstreamError);
    expect(err).toMatchObject({ provider: 'deribit', host: 'www.deribit.com', message: expect.stringMatching(message) });
  });

  it('raises an UpstreamError for an HTTP 500 that stays', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const f = fakeFetch(() => new Response('down', { status: 500 }));
    await expect(deribitIndexPrice('BTC', { fetch: f.fetch })).rejects.toMatchObject({ name: 'UpstreamError', provider: 'deribit', status: 500 });
    expect(f.urls).toHaveLength(3);
  }, 10_000);
});

describe('deribitDvolRange', () => {
  const candle = (time: number, close: number) => [time, close, close, close, close];
  const range = { startMs: 120_000, endMs: 300_000, resolution: 60 as const };

  it('follows the continuation to the older page, joins both in order once, and drops rows outside the range', async () => {
    const f = fakeFetch((u) =>
      u.searchParams.get('end_timestamp') === '300000'
        ? rpc({ data: [candle(240_000, 4), candle(300_000, 5), candle(360_000, 6)], continuation: 240_000 })
        : rpc({ data: [candle(60_000, 1), candle(120_000, 2), candle(180_000, 3), candle(240_000, 4)], continuation: null }),
    );
    expect(await deribitDvolRange('BTC', { fetch: f.fetch }, range)).toEqual([
      [120_000, 2],
      [180_000, 3],
      [240_000, 4],
      [300_000, 5],
    ]);
    expect(f.urls.map((u) => new URL(u).search)).toEqual([
      '?currency=BTC&start_timestamp=120000&end_timestamp=300000&resolution=60',
      '?currency=BTC&start_timestamp=120000&end_timestamp=240000&resolution=60',
    ]);
  });

  it('stops once the continuation is older than the start, and asks daily candles as 1D', async () => {
    const f = fakeFetch(() => rpc({ data: [candle(120_000, 2)], continuation: 60_000 }));
    expect(await deribitDvolRange('ETH', { fetch: f.fetch }, { ...range, resolution: 86_400 })).toEqual([[120_000, 2]]);
    expect(f.urls).toHaveLength(1);
    expect(f.urls[0]).toContain('resolution=1D');
  });

  it('raises an UpstreamError when the continuation never ends', async () => {
    const f = fakeFetch(() => rpc({ data: [candle(240_000, 4)], continuation: 240_000 }));
    await expect(deribitDvolRange('BTC', { fetch: f.fetch }, range)).rejects.toBeInstanceOf(UpstreamError);
    expect(f.urls).toHaveLength(DVOL_MAX_PAGES);
  });

  it.each([
    ['a JSON-RPC error', { jsonrpc: '2.0', error: { code: 10028, message: 'too_many_requests' } }],
    ['no continuation field', rpc({ data: [] })],
  ])('raises an UpstreamError for %s', async (_name, body) => {
    await expect(deribitDvolRange('BTC', { fetch: serve(body).fetch }, range)).rejects.toBeInstanceOf(UpstreamError);
  });
});
