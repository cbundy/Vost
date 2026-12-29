/**
 * Gate v4 public spot market data - free, no API key.
 * Candlesticks: a `from`/`to` window of at most 1000 points (`limit` cannot be
 * combined with it), paged backwards. Only the latest 10000 points of an
 * interval are served; a request reaching further back is an error, so that
 * depth is treated as the start of history.
 */
import { TIMEFRAME_SECONDS, type Candle, type SymbolSuggestion } from '../../shared/market.ts';
import { catalogEntry } from '../../shared/providerCatalog.ts';
import { InputError, NotFoundError, UpstreamError } from './errors.ts';
import { filterSymbols, paginateBackwards, sortSuggestions } from './exchange.ts';
import { noDataInSpan } from './range.ts';
import type { AdapterContext, ProviderAdapter } from './types.ts';
import { upstreamJson, type UpstreamContext } from './upstream.ts';

const PROVIDER = 'Gate';
const HOST = 'https://api.gateio.ws';
const MAX_PER_REQUEST = 1000;
/** Gate refuses a `from` 9999 or more intervals back; this stays clear of it. */
export const GATE_MAX_POINTS_AGO = 9990;
/** No window starts before this (2001): older than Gate, and it rejects a `from` of 0. */
const EARLIEST_FROM = 1_000_000_000;
const POPULAR = catalogEntry('gate')!.popularSymbols;

/**
 * Timeframe -> Gate interval. `7d` bars open on Monday 00:00 UTC like Vost's
 * weeks. `30d` is a fixed 30-day bar, not a month, so 1M is built from 1d.
 */
export const GATE_INTERVALS: Record<string, string> = {
  '1m': '1m',
  '5m': '5m',
  '15m': '15m',
  '30m': '30m',
  '1h': '1h',
  '4h': '4h',
  '1d': '1d',
  '1w': '7d',
};

type GateError = { label?: string; message?: string };

const exchangeError = (res: unknown): UpstreamError => {
  const e = res as GateError;
  return new UpstreamError(PROVIDER, new URL(HOST).hostname, 200, '', `${PROVIDER}: ${e?.message || e?.label || 'unexpected answer'}`);
};

/** Rows are [timeSec, quoteVolume, close, high, low, open, baseVolume, closed], strings, ascending. */
export function parseGateCandles(res: unknown): Candle[] {
  if (!Array.isArray(res)) throw exchangeError(res);
  return (res as string[][]).map((r) => ({
    time: Number(r[0]),
    open: Number(r[5]),
    high: Number(r[3]),
    low: Number(r[4]),
    close: Number(r[2]),
    volume: Number(r[6]),
  }));
}

type Pair = { id: string; base: string; quote: string; trade_status: string };

export function parseGatePairs(res: unknown): SymbolSuggestion[] {
  if (!Array.isArray(res)) throw exchangeError(res);
  return sortSuggestions(
    (res as Pair[])
      .filter((p) => p.trade_status === 'tradable')
      .map((p) => ({ symbol: p.id, label: `${p.base} / ${p.quote}`, exchange: PROVIDER, type: 'crypto' })),
  );
}

const unknownSymbol = (symbol: string): NotFoundError => new NotFoundError(`No data returned for ${symbol}. Check the symbol (e.g. BTC_USDT).`);

async function candlesticks(url: string, symbol: string, ctx: UpstreamContext): Promise<Candle[]> {
  try {
    return parseGateCandles(await upstreamJson(PROVIDER, url, ctx));
  } catch (err) {
    // An unknown pair is an HTTP 400 {"label":"INVALID_CURRENCY_PAIR",...} (or INVALID_CURRENCY); a symbol
    // that is not even `BASE_QUOTE` is an INVALID_PARAM_VALUE naming the `currency_pair` parameter.
    if (err instanceof UpstreamError && err.status === 400 && /"INVALID_CURRENCY|parameter `currency_pair`/.test(err.body)) throw unknownSymbol(symbol);
    throw err;
  }
}

const listSymbols = (ctx: AdapterContext): Promise<SymbolSuggestion[]> =>
  ctx.symbols.get('gate', async () => parseGatePairs(await upstreamJson(PROVIDER, `${HOST}/api/v4/spot/currency_pairs`, { fetch: ctx.fetch })));

export const gateAdapter: ProviderAdapter = {
  id: 'gate',
  listSymbols,

  async search(ctx, query) {
    if (!query.trim()) return POPULAR;
    return filterSymbols(await listSymbols(ctx), query);
  },

  async history(ctx, req) {
    const interval = GATE_INTERVALS[req.timeframe];
    if (!interval) throw new InputError(`Gate does not support timeframe ${req.timeframe}`);
    const step = TIMEFRAME_SECONDS[req.timeframe];
    const symbol = req.symbol.trim().toUpperCase();
    const bars = Math.max(1, req.bars);
    const range = req.from !== undefined;
    const now = Math.floor(Date.now() / 1000);
    const earliest = Math.max(EARLIEST_FROM, now - GATE_MAX_POINTS_AGO * step);
    const candles = await paginateBackwards(
      { bars, from: req.from, to: req.to },
      async (before) => {
        // Both ends are inclusive, so a span of n intervals holds up to n + 1 points.
        const end = before !== undefined ? before - 1 : (req.to ?? now);
        const intervals = range ? MAX_PER_REQUEST - 1 : Math.min(MAX_PER_REQUEST - 1, bars);
        const start = Math.max(earliest, end - intervals * step);
        if (start > end) return [];
        return candlesticks(`${HOST}/api/v4/spot/candlesticks?currency_pair=${encodeURIComponent(symbol)}&interval=${interval}&from=${start}&to=${end}`, symbol, ctx);
      },
      ctx.signal,
    );
    if (candles.length === 0 && range) throw noDataInSpan(PROVIDER, symbol, req.timeframe, req.from!, req.to!);
    if (candles.length === 0) throw unknownSymbol(symbol);
    return candles;
  },
};
