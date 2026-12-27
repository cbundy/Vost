/**
 * Binance public market data - free, no API key, no account.
 * Klines: 1000 per request, paginated backwards. Falls back to the
 * data-api.binance.vision mirror when api.binance.com fails (it is blocked in
 * some regions). The USDT-margined perpetuals (fapi.binance.com, no mirror) use
 * the same kline rows and symbol listing with their own market config.
 */
import { MAX_BARS, type Candle, type PerpStats, type SymbolSuggestion } from '../../shared/market.ts';
import { catalogEntry } from '../../shared/providerCatalog.ts';
import { InputError, NotFoundError, UpstreamError } from './errors.ts';
import { sortCandles, toPerpStats } from './exchange.ts';
import { cropToSpan, noDataInSpan } from './range.ts';
import { matchSymbols } from './symbolMatch.ts';
import type { AdapterContext, HistoryRequest, ProviderAdapter } from './types.ts';
import { upstreamJson } from './upstream.ts';

const MAX_PER_REQUEST = 1000;

type ExchangeSymbol = { symbol: string; baseAsset: string; quoteAsset: string; status: string; contractType?: string };
type ExchangeInfo = { symbols: ExchangeSymbol[] };

/** What differs between the spot and the perpetual futures API. */
interface Market {
  /** The provider id, also the symbol cache key. */
  id: string;
  /** The provider name errors are worded with. */
  provider: string;
  hosts: string[];
  klinesPath: string;
  exchangeInfoPath: string;
  /** Mark price and funding, on the futures API only. */
  premiumIndexPath?: string;
  lists(s: ExchangeSymbol): boolean;
  describe(s: ExchangeSymbol): Pick<SymbolSuggestion, 'label' | 'type'>;
}

const SPOT: Market = {
  id: 'binance',
  provider: 'Binance',
  hosts: ['https://api.binance.com', 'https://data-api.binance.vision'],
  klinesPath: '/api/v3/klines',
  exchangeInfoPath: '/api/v3/exchangeInfo',
  lists: (s) => s.status === 'TRADING',
  describe: (s) => ({ label: `${s.baseAsset} / ${s.quoteAsset}`, type: 'crypto' }),
};

const PERPS: Market = {
  id: 'binance-perps',
  provider: 'Binance Perps',
  hosts: ['https://fapi.binance.com'],
  klinesPath: '/fapi/v1/klines',
  exchangeInfoPath: '/fapi/v1/exchangeInfo',
  premiumIndexPath: '/fapi/v1/premiumIndex',
  // TRADIFI_PERPETUAL (gold, stocks) is a USDT-margined perpetual too; quarterlies are not.
  lists: (s) => s.status === 'TRADING' && s.quoteAsset === 'USDT' && (s.contractType === 'PERPETUAL' || s.contractType === 'TRADIFI_PERPETUAL'),
  describe: (s) => ({ label: `${s.baseAsset} / ${s.quoteAsset} perp`, type: 'perp' }),
};

export const BINANCE_INTERVALS: Record<string, string> = {
  '1m': '1m',
  '5m': '5m',
  '15m': '15m',
  '30m': '30m',
  '1h': '1h',
  '4h': '4h',
  '1d': '1d',
  '1w': '1w',
  '1M': '1M',
};

async function jsonWithFallback<T>(market: Market, ctx: AdapterContext, path: string): Promise<T> {
  const { provider, hosts } = market;
  let lastErr: unknown;
  for (const host of hosts) {
    try {
      return await upstreamJson<T>(provider, `${host}${path}`, ctx);
    } catch (err) {
      if (ctx.signal?.aborted) throw err;
      lastErr = err;
      console.warn(`[upstream] ${provider} ${new URL(host).hostname} failed (${err instanceof Error ? err.message : String(err)})${host === hosts[hosts.length - 1] ? '' : ', trying the fallback host'}`);
    }
  }
  throw lastErr instanceof Error ? lastErr : new UpstreamError(provider, hosts[0], null, `${provider} is unreachable`);
}

/**
 * Fetch klines ending at `to` (default "now"), paginating backwards: `limit`
 * of them, or in range mode (`from` set) every one in `from`..`to`.
 */
async function fetchKlines(
  market: Market,
  ctx: AdapterContext,
  symbol: string,
  interval: string,
  span: { limit: number; from?: number; to?: number },
): Promise<Candle[]> {
  const { limit, from, to } = span;
  const range = from !== undefined;
  const out: Candle[] = [];
  // Binance's endTime is inclusive and a kline is keyed by its open time, so +999 ms keeps the candle opening at `to`.
  let endTime: number | undefined = to === undefined ? undefined : to * 1000 + 999;
  while (range ? out.length <= MAX_BARS : out.length < limit) {
    const batch = range ? MAX_PER_REQUEST : Math.min(MAX_PER_REQUEST, limit - out.length);
    const qs = `symbol=${encodeURIComponent(symbol)}&interval=${interval}&limit=${batch}` + (endTime !== undefined ? `&endTime=${endTime}` : '');
    const raw = await jsonWithFallback<unknown[]>(market, ctx, `${market.klinesPath}?${qs}`);
    if (!Array.isArray(raw) || raw.length === 0) break;
    for (const row of raw) {
      const r = row as unknown[];
      const candle: Candle = {
        time: Math.floor(Number(r[0]) / 1000),
        open: Number(r[1]),
        high: Number(r[2]),
        low: Number(r[3]),
        close: Number(r[4]),
        volume: Number(r[5]),
      };
      if (Number.isFinite(candle.time) && Number.isFinite(candle.close)) out.push(candle);
    }
    if (raw.length < batch) break; // reached the beginning of history
    const oldestMs = Number((raw[0] as unknown[])[0]);
    if (range && oldestMs <= from * 1000) break;
    endTime = oldestMs - 1;
    ctx.signal?.throwIfAborted();
  }
  const sorted = sortCandles(out);
  return range ? cropToSpan(sorted, from, to) : sorted.slice(-limit);
}

const PRIORITY = ['USDT', 'USDC', 'FDUSD', 'BTC', 'ETH', 'BUSD', 'EUR', 'TRY'];

function parseSymbols(market: Market, info: ExchangeInfo): SymbolSuggestion[] {
  const quote = (s: SymbolSuggestion): number => {
    const i = PRIORITY.indexOf(s.label!.split(' / ')[1].split(' ')[0]);
    return i === -1 ? 99 : i;
  };
  return info.symbols
    .filter(market.lists)
    .map((s) => ({ symbol: s.symbol, exchange: 'Binance', ...market.describe(s) }))
    .sort((a, b) => quote(a) - quote(b) || a.symbol.localeCompare(b.symbol));
}

/** The interval is null: premiumIndex does not carry it. */
export function parsePremiumIndex(res: { markPrice?: unknown; lastFundingRate?: unknown; nextFundingTime?: unknown } | null, symbol: string): PerpStats {
  return toPerpStats(PERPS.provider, symbol, { markPrice: res?.markPrice, fundingRate: res?.lastFundingRate, nextFundingTime: res?.nextFundingTime });
}

async function fetchPremiumIndex(market: Market, path: string, ctx: AdapterContext, symbol: string): Promise<PerpStats> {
  try {
    return parsePremiumIndex(await jsonWithFallback(market, ctx, `${path}?symbol=${encodeURIComponent(symbol)}`), symbol);
  } catch (err) {
    // -1121 "Invalid symbol." comes as a 400.
    if (err instanceof UpstreamError && err.status === 400 && err.body.includes('-1121')) {
      throw new NotFoundError(`${market.provider} has no funding data for ${symbol}`);
    }
    throw err;
  }
}

function makeAdapter(market: Market): ProviderAdapter {
  const { id, provider } = market;
  const popular = catalogEntry(id)!.popularSymbols;
  const listSymbols = (ctx: AdapterContext): Promise<SymbolSuggestion[]> =>
    ctx.symbols.get(id, async () => parseSymbols(market, await jsonWithFallback<ExchangeInfo>(market, { ...ctx, signal: undefined }, market.exchangeInfoPath)));

  const { premiumIndexPath } = market;
  return {
    id,
    listSymbols,
    ...(premiumIndexPath ? { perpStats: (ctx: AdapterContext, symbol: string) => fetchPremiumIndex(market, premiumIndexPath, ctx, symbol.trim().toUpperCase()) } : {}),

    async search(ctx, query) {
      if (!query.trim()) return popular;
      return matchSymbols(await listSymbols(ctx), query);
    },

    async history(ctx, req: HistoryRequest) {
      const interval = BINANCE_INTERVALS[req.timeframe];
      if (!interval) throw new InputError(`${provider} does not support timeframe ${req.timeframe}`);
      const symbol = req.symbol.trim().toUpperCase();
      const candles = await fetchKlines(market, ctx, symbol, interval, { limit: Math.max(1, req.bars), from: req.from, to: req.to });
      if (candles.length === 0 && req.from !== undefined) throw noDataInSpan(provider, symbol, req.timeframe, req.from, req.to!);
      if (candles.length === 0) throw new NotFoundError(`No data returned for ${symbol}. Check the symbol (e.g. BTCUSDT).`);
      return candles;
    },
  };
}

export const binanceAdapter = makeAdapter(SPOT);
export const binancePerpsAdapter = makeAdapter(PERPS);
