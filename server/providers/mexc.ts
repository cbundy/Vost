/**
 * MEXC v3 public spot market data - free, no API key.
 * Klines: 500 per request (the docs say 1000; the API returns 500), paged
 * backwards. A time window needs both `startTime` and `endTime` (either alone is
 * ignored), and a window longer than the page keeps its oldest rows, so every
 * window spans at most one page.
 */
import { TIMEFRAME_SECONDS, type Candle, type SymbolSuggestion } from '../../shared/market.ts';
import { catalogEntry } from '../../shared/providerCatalog.ts';
import { InputError, NotFoundError, UpstreamError } from './errors.ts';
import { filterSymbols, paginateBackwards, sortSuggestions } from './exchange.ts';
import { noDataInSpan } from './range.ts';
import type { AdapterContext, ProviderAdapter } from './types.ts';
import { upstreamJson, type UpstreamContext } from './upstream.ts';

const PROVIDER = 'MEXC';
const HOST = 'https://api.mexc.com';
const MAX_PER_REQUEST = 500;
/** No window starts before this (2014): older than MEXC, and it answers nothing to a start near 0. */
const EARLIEST_START = 1_400_000_000;
const POPULAR = catalogEntry('mexc')!.popularSymbols;

/** Timeframe -> MEXC REST interval. */
export const MEXC_INTERVALS: Record<string, string> = {
  '1m': '1m',
  '5m': '5m',
  '15m': '15m',
  '30m': '30m',
  '1h': '60m',
  '4h': '4h',
  '1d': '1d',
  '1w': '1W',
  '1M': '1M',
};

type MexcError = { code?: number; msg?: string };

const exchangeError = (res: unknown): UpstreamError => {
  const e = res as MexcError;
  return new UpstreamError(PROVIDER, new URL(HOST).hostname, 200, '', `${PROVIDER}: ${e?.msg || `error ${e?.code ?? 'unknown'}`}`);
};

/** Rows are [openMs, open, high, low, close, volume, closeMs, quoteVolume], ascending. */
export function parseMexcKlines(res: unknown): Candle[] {
  if (!Array.isArray(res)) throw exchangeError(res);
  return (res as Array<Array<string | number>>).map((r) => ({
    time: Math.floor(Number(r[0]) / 1000),
    open: Number(r[1]),
    high: Number(r[2]),
    low: Number(r[3]),
    close: Number(r[4]),
    volume: Number(r[5]),
  }));
}

type Instrument = { symbol: string; baseAsset: string; quoteAsset: string; status: string; isSpotTradingAllowed?: boolean };

/** `status` "1" is online (2 paused, 3 offline). */
export function parseMexcSymbols(res: { symbols?: Instrument[] }): SymbolSuggestion[] {
  if (!Array.isArray(res?.symbols)) throw exchangeError(res);
  return sortSuggestions(
    res.symbols
      .filter((i) => i.status === '1' && i.isSpotTradingAllowed === true)
      .map((i) => ({ symbol: i.symbol, label: `${i.baseAsset} / ${i.quoteAsset}`, exchange: PROVIDER, type: 'crypto' })),
  );
}

const unknownSymbol = (symbol: string): NotFoundError => new NotFoundError(`No data returned for ${symbol}. Check the symbol (e.g. BTCUSDT).`);

async function klines(url: string, symbol: string, ctx: UpstreamContext): Promise<Candle[]> {
  try {
    return parseMexcKlines(await upstreamJson(PROVIDER, url, ctx));
  } catch (err) {
    // An unknown pair is an HTTP 400 {"code":-1121,"msg":"Invalid symbol."}.
    if (err instanceof UpstreamError && err.status === 400 && err.body.includes('Invalid symbol')) throw unknownSymbol(symbol);
    throw err;
  }
}

const listSymbols = (ctx: AdapterContext): Promise<SymbolSuggestion[]> =>
  ctx.symbols.get('mexc', async () => parseMexcSymbols(await upstreamJson(PROVIDER, `${HOST}/api/v3/exchangeInfo`, { fetch: ctx.fetch })));

export const mexcAdapter: ProviderAdapter = {
  id: 'mexc',
  listSymbols,

  async search(ctx, query) {
    if (!query.trim()) return POPULAR;
    return filterSymbols(await listSymbols(ctx), query);
  },

  async history(ctx, req) {
    const interval = MEXC_INTERVALS[req.timeframe];
    if (!interval) throw new InputError(`MEXC does not support timeframe ${req.timeframe}`);
    const step = TIMEFRAME_SECONDS[req.timeframe];
    const symbol = req.symbol.trim().toUpperCase();
    const bars = Math.max(1, req.bars);
    const range = req.from !== undefined;
    const base = `${HOST}/api/v3/klines?symbol=${encodeURIComponent(symbol)}&interval=${interval}`;
    const candles = await paginateBackwards(
      { bars, from: req.from, to: req.to },
      async (before) => {
        // `endTime` is exclusive on the open time: +999 ms keeps the candle opening at `to`.
        const end = before !== undefined ? before - 1 : req.to;
        if (end === undefined) return klines(`${base}&limit=${range ? MAX_PER_REQUEST : Math.min(MAX_PER_REQUEST, bars)}`, symbol, ctx);
        const start = Math.max(EARLIEST_START, end - (MAX_PER_REQUEST - 1) * step);
        if (start > end) return [];
        return klines(`${base}&limit=${MAX_PER_REQUEST}&startTime=${start * 1000}&endTime=${end * 1000 + 999}`, symbol, ctx);
      },
      ctx.signal,
    );
    if (candles.length === 0 && range) throw noDataInSpan(PROVIDER, symbol, req.timeframe, req.from!, req.to!);
    if (candles.length === 0) throw unknownSymbol(symbol);
    return candles;
  },
};
