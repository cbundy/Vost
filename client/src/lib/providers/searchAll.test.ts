import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { directRow, openPick, searchAll, type SearchResult } from './searchAll';

type Hit = { symbol: string; label?: string; exchange?: string };
let asked: string[];
let answers: Record<string, Hit[]>;
let fail: Set<string>;

beforeEach(() => {
  asked = [];
  fail = new Set();
  answers = {};
  vi.stubGlobal('fetch', async (url: string, init?: { signal?: AbortSignal }) => {
    const params = new URL(url, 'http://vost.test').searchParams;
    const provider = params.get('provider')!;
    asked.push(`${provider}?${params.get('q')}`);
    await Promise.resolve();
    init?.signal?.throwIfAborted();
    if (fail.has(provider)) return new Response('{}', { status: 502 });
    return new Response(JSON.stringify(answers[provider] ?? []));
  });
});
afterEach(() => vi.unstubAllGlobals());

const search = (query: string, providerId = 'binance', onRows?: (r: SearchResult) => void) => searchAll(query, providerId, new AbortController().signal, onRows);
const symbols = (r: SearchResult) => r.rows.map((x) => `${x.providerId} ${x.symbol}`);

describe('searchAll', () => {
  it('resolves a prefixed symbol without a request', async () => {
    expect((await search('xetr:sap')).rows).toEqual([{ providerId: 'yahoo', symbol: 'SAP.DE', prefixed: 'XETR:SAP', label: '', market: 'Deutsche Börse XETRA' }]);
    expect(directRow('NYSE:SAP')).toMatchObject({ prefixed: 'NYSE:SAP', market: 'NYSE' });
    expect(directRow('US:SAP')).toMatchObject({ prefixed: 'US:SAP', market: 'US stocks' });
    expect(directRow('sap')).toBeNull();
    expect(asked).toEqual([]);
  });

  it('asks the chart provider, Yahoo and Binance once each, the chart provider first', async () => {
    answers = { kraken: [{ symbol: 'SOLUSD' }], yahoo: [{ symbol: 'SOL-USD', exchange: 'CCC' }], binance: [{ symbol: 'SOLUSDT' }] };
    expect(symbols(await search('sol', 'kraken'))).toEqual(['kraken SOLUSD', 'yahoo SOL-USD', 'binance SOLUSDT']);
    expect(asked).toEqual(['kraken?sol', 'yahoo?sol', 'binance?sol']);
  });

  it('asks Binance once from a Binance chart', async () => {
    await search('eth');
    expect(asked).toEqual(['binance?eth', 'yahoo?eth']);
  });

  it('drops another provider’s default list and keeps the chart provider’s answer whole', async () => {
    answers = { yahoo: [{ symbol: 'AAPL', label: 'Apple Inc.' }, { symbol: 'MSFT' }], binance: [{ symbol: 'BTCUSDT' }] };
    expect(symbols(await search('apple', 'coinbase'))).toEqual(['yahoo AAPL']);
    expect(symbols(await search('apple', 'yahoo'))).toEqual(['yahoo AAPL', 'yahoo MSFT']);
  });

  it('rejects an aborted search and reports none of its rows', async () => {
    answers = { binance: [{ symbol: 'ETHUSDT' }] };
    const first = new AbortController();
    const seen: SearchResult[] = [];
    const old = searchAll('et', 'binance', first.signal, (r) => seen.push(r));
    first.abort();
    await expect(old).rejects.toThrow();
    expect(seen).toEqual([]);
  });

  it('reports rows only once the chart provider has answered', async () => {
    answers = { binance: [{ symbol: 'ETHUSDT' }], yahoo: [{ symbol: 'ETH-USD' }] };
    const seen: string[][] = [];
    await search('eth', 'binance', (r) => seen.push(symbols(r)));
    expect(seen.every((rows) => rows[0] === 'binance ETHUSDT')).toBe(true);
    expect(seen.at(-1)).toEqual(['binance ETHUSDT', 'yahoo ETH-USD']);
  });

  it('keeps the other rows when a provider fails', async () => {
    fail.add('yahoo');
    answers = { binance: [{ symbol: 'ETHUSDT' }] };
    expect(symbols(await search('eth'))).toEqual(['binance ETHUSDT']);
  });

  it('asks only the chart provider for an unknown prefix', async () => {
    answers = { binance: [{ symbol: 'ETHUSDT' }] };
    const out = await search('FOO:BAR');
    expect(out.unknownPrefix).toBe('FOO');
    expect(symbols(out)).toEqual(['binance ETHUSDT']);
    expect(asked).toEqual(['binance?FOO:BAR']);
  });

  it('finds a Euronext listing with one Yahoo search', async () => {
    answers = { yahoo: [{ symbol: 'ASML', exchange: 'NASDAQ' }, { symbol: 'ASML.AS', label: 'ASML Holding', exchange: 'Amsterdam' }] };
    expect((await search('EURONEXT:ASML')).rows).toEqual([{ providerId: 'yahoo', symbol: 'ASML.AS', prefixed: 'EURONEXT:ASML', label: 'ASML Holding', market: 'Euronext' }]);
    expect(asked).toEqual(['yahoo?ASML']);
  });
});

describe('openPick', () => {
  const chart = () => ({ providerId: 'binance', setSymbol: vi.fn(), openWatchItem: vi.fn() });

  it('switches provider and symbol in one call for another provider', () => {
    const c = chart();
    openPick(c, { providerId: 'yahoo', symbol: 'SAP.DE' });
    expect(c.openWatchItem.mock.calls).toEqual([['yahoo', 'SAP.DE']]);
    expect(c.setSymbol).not.toHaveBeenCalled();
  });

  it('only sets the symbol on the same provider', () => {
    const c = chart();
    openPick(c, { providerId: 'binance', symbol: 'ETHUSDT' });
    expect(c.setSymbol.mock.calls).toEqual([['ETHUSDT', { load: true }]]);
    expect(c.openWatchItem).not.toHaveBeenCalled();
  });
});
