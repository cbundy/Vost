import { afterEach, describe, expect, it, vi } from 'vitest';
import { TIMEFRAMES } from '../../../../shared/market.ts';
import { PROVIDER_CATALOG } from '../../../../shared/providerCatalog.ts';
import { demoProvider, providers } from './index';
import { ApiHttpError, fetchQuotesApi, fetchVenuesApi } from './api';

afterEach(() => vi.unstubAllGlobals());

function stubFetch(respond: (url: string) => Response): string[] {
  const urls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string) => {
      urls.push(String(input));
      return respond(String(input));
    }),
  );
  return urls;
}

const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status });
const remote = providers.filter((p) => p.id !== demoProvider.id);

describe('provider registry', () => {
  it('builds one remote provider per catalog entry, in order, then the demo provider', () => {
    expect(providers.map((p) => p.id)).toEqual([...PROVIDER_CATALOG.map((p) => p.id), 'demo']);
  });
  it('mirrors the catalog capabilities', () => {
    for (const info of PROVIDER_CATALOG) {
      const p = providers.find((x) => x.id === info.id)!;
      expect(typeof p.listSymbols === 'function', info.id).toBe(info.hasSymbolList);
      expect(typeof p.searchSymbols === 'function', info.id).toBe(info.hasSearch);
      expect(p.timeframes).toEqual(TIMEFRAMES.filter((tf) => info.timeframes.includes(tf) || info.builtTimeframes.includes(tf)));
      expect(p.builtTimeframes).toEqual(info.builtTimeframes);
    }
  });
});

describe('REST client', () => {
  it('every remote provider requests a same-origin /api/ URL for history, search and the list', async () => {
    const urls = stubFetch(() => json([]));
    for (const p of remote) {
      await p.fetchHistory({ symbol: 'X Y', timeframe: p.defaultTimeframe, bars: 10 });
      await p.searchSymbols?.('a b');
      await p.listSymbols?.();
    }
    expect(urls.length).toBeGreaterThanOrEqual(remote.length * 2);
    for (const u of urls) expect(u.startsWith('/api/'), u).toBe(true);
    expect(urls[0]).toBe('/api/history?provider=binance&symbol=X+Y&timeframe=1h&bars=10');
    expect(urls).toContain('/api/search?provider=kraken&q=a+b');
    expect(urls).toContain('/api/symbols?provider=binance');
  });

  it('passes the abort signal on', async () => {
    stubFetch(() => json([]));
    const ac = new AbortController();
    await providers[0].fetchHistory({ symbol: 'X', timeframe: '1h', bars: 1 }, ac.signal);
    expect((fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0][1]).toMatchObject({ signal: ac.signal });
  });

  it("throws a non-2xx body's error message as the message", async () => {
    stubFetch(() => json({ error: 'Kraken: HTTP 503 - down' }, 502));
    await expect(providers[2].fetchHistory({ symbol: 'X', timeframe: '1h', bars: 1 })).rejects.toThrow('Kraken: HTTP 503 - down');
  });

  it('keeps the HTTP status on the error and the server text as the message', async () => {
    stubFetch(() => json({ error: 'No Binance data at or before that time' }, 404));
    const err = await providers[0].fetchHistory({ symbol: 'X', timeframe: '1h', bars: 1, to: 5 }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiHttpError);
    expect(err).toMatchObject({ status: 404, message: 'No Binance data at or before that time' });
    stubFetch(() => new Response('oops', { status: 500 }));
    await expect(providers[0].searchSymbols!('x')).rejects.toMatchObject({ status: 500, message: 'HTTP 500' });
  });

  it('falls back to HTTP <status> when the error body is not JSON', async () => {
    stubFetch(() => new Response('<html>bad gateway</html>', { status: 502 }));
    await expect(providers[0].searchSymbols!('x')).rejects.toThrow('HTTP 502');
  });
});

describe('history source', () => {
  it('puts source=built in the query only when set', async () => {
    const urls = stubFetch(() => json([]));
    const p = remote[0];
    await p.fetchHistory({ symbol: 'A', timeframe: '4h', bars: 10 });
    await p.fetchHistory({ symbol: 'A', timeframe: '4h', bars: 10, source: 'native' });
    await p.fetchHistory({ symbol: 'A', timeframe: '4h', bars: 10, source: 'built' });
    expect(urls[0]).toBe('/api/history?provider=binance&symbol=A&timeframe=4h&bars=10');
    expect(urls[1]).toBe(urls[0]);
    expect(urls[2]).toBe(`${urls[0]}&source=built`);
  });
});

describe('history from/to', () => {
  it('puts from and to in the query only when set', async () => {
    const urls = stubFetch(() => json([]));
    const p = remote[0];
    await p.fetchHistory({ symbol: 'A', timeframe: p.defaultTimeframe, bars: 10 });
    await p.fetchHistory({ symbol: 'A', timeframe: p.defaultTimeframe, bars: 10, from: 100, to: 200 });
    await p.fetchHistory({ symbol: 'A', timeframe: p.defaultTimeframe, bars: 10, to: 200 });
    expect(urls[0]).not.toMatch(/[?&](from|to)=/);
    expect(urls[1]).toMatch(/from=100/);
    expect(urls[1]).toMatch(/to=200/);
    expect(urls[2]).not.toMatch(/from=/);
    expect(urls[2]).toMatch(/to=200/);
  });
});

describe('quotes and venues', () => {
  it('asks for the items and the base in one request each, passing the signal on', async () => {
    const urls = stubFetch(() => json([]));
    const ac = new AbortController();
    await fetchQuotesApi([{ provider: 'binance', symbol: 'BTCUSDT' }, { provider: 'cn-hk', symbol: 'SSE:600519' }], ac.signal);
    await fetchVenuesApi('BTC', ac.signal);
    expect(urls).toEqual(['/api/quotes?items=binance%3ABTCUSDT%2Ccn-hk%3ASSE%3A600519', '/api/venues?base=BTC']);
    for (const call of (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls) expect(call[1]).toMatchObject({ signal: ac.signal });
  });
});
