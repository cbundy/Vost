/**
 * Bybit v5 public market data - free, no API key. Spot and the USDT linear
 * perpetuals are the same endpoints under another `category`.
 * Klines: 1000 per request, paginated backwards with `end`.
 */
import type { Candle, PerpStats, SymbolSuggestion } from '../../shared/market.ts';
import { catalogEntry } from '../../shared/providerCatalog.ts';
import { InputError, NotFoundError, UpstreamError } from './errors.ts';
import { filterSymbols, paginateBackwards, sortSuggestions, toPerpStats } from './exchange.ts';
import { noDataInSpan } from './range.ts';
import type { AdapterContext, ProviderAdapter } from './types.ts';
import { upstreamJson } from './upstream.ts';

const HOST = 'https://api.bybit.com';
const MAX_PER_REQUEST = 1000;
/** Most pages of the linear instrument list followed (each holds up to 1000). */
const MAX_LIST_PAGES = 10;

export type BybitMarket = 'spot' | 'linear';

const MARKETS: Record<BybitMarket, { id: string; provider: string }> = {
  spot: { id: 'bybit', provider: 'Bybit' },
  linear: { id: 'bybit-perps', provider: 'Bybit Perps' },
};

/** Timeframe -> Bybit interval (minutes, or D/W/M). */
export const BYBIT_INTERVALS: Record<string, string> = {
  '1m': '1',
  '5m': '5',
  '15m': '15',
  '30m': '30',
  '1h': '60',
  '4h': '240',
  '1d': 'D',
  '1w': 'W',
  '1M': 'M',
};

type BybitResponse<T> = { retCode: number; retMsg?: string; result?: T };

function failOnError(res: BybitResponse<unknown>, provider: string): void {
  if (res.retCode !== 0) throw new UpstreamError(provider, new URL(HOST).hostname, 200, '', `${provider}: ${res.retMsg || `error ${res.retCode}`}`);
}

/** Rows are [startMs, open, high, low, close, volume, turnover], newest first. */
export function parseBybitKlines(res: BybitResponse<{ list?: string[][] }>, market: BybitMarket = 'spot'): Candle[] {
  failOnError(res, MARKETS[market].provider);
  return (res.result?.list ?? []).map((r) => ({
    time: Math.floor(Number(r[0]) / 1000),
    open: Number(r[1]),
    high: Number(r[2]),
    low: Number(r[3]),
    close: Number(r[4]),
    volume: Number(r[5]),
  }));
}

type Instrument = { symbol: string; baseCoin: string; quoteCoin: string; status: string; contractType?: string };
type InstrumentPage = BybitResponse<{ list?: Instrument[]; nextPageCursor?: string }>;

export function parseBybitInstruments(res: InstrumentPage, market: BybitMarket = 'spot'): SymbolSuggestion[] {
  failOnError(res, MARKETS[market].provider);
  const linear = market === 'linear';
  return sortSuggestions(
    (res.result?.list ?? [])
      .filter((i) => i.status === 'Trading' && (!linear || (i.contractType === 'LinearPerpetual' && i.quoteCoin === 'USDT')))
      .map((i) => ({ symbol: i.symbol, label: `${i.baseCoin} / ${i.quoteCoin}${linear ? ' perp' : ''}`, exchange: 'Bybit', type: linear ? 'perp' : 'crypto' })),
  );
}

/** Spot answers the whole list at once; linear is paged by `nextPageCursor`. */
async function loadInstruments(market: BybitMarket, fetch: AdapterContext['fetch']): Promise<SymbolSuggestion[]> {
  const url = `${HOST}/v5/market/instruments-info?category=${market}${market === 'linear' ? '&limit=1000' : ''}`;
  const out: SymbolSuggestion[] = [];
  let cursor = '';
  for (let page = 0; page < MAX_LIST_PAGES; page++) {
    const res = await upstreamJson<InstrumentPage>(MARKETS[market].provider, cursor ? `${url}&cursor=${encodeURIComponent(cursor)}` : url, { fetch });
    out.push(...parseBybitInstruments(res, market));
    cursor = res.result?.nextPageCursor ?? '';
    if (!cursor) break;
  }
  return sortSuggestions(out);
}

type Ticker = { markPrice?: string; fundingRate?: string; nextFundingTime?: string; fundingIntervalHour?: string };

export function parseBybitTicker(res: BybitResponse<{ list?: Ticker[] }>, symbol: string): PerpStats {
  const { provider } = MARKETS.linear;
  // 10001 is a parameter error, and the symbol is the only parameter that varies.
  if (res.retCode === 10001 && /symbol/i.test(res.retMsg ?? '')) throw new NotFoundError(`${provider} has no funding data for ${symbol}`);
  failOnError(res, provider);
  const t = res.result?.list?.[0];
  return toPerpStats(provider, symbol, { markPrice: t?.markPrice, fundingRate: t?.fundingRate, nextFundingTime: t?.nextFundingTime, intervalHours: t?.fundingIntervalHour });
}

async function fetchBybitStats(ctx: AdapterContext, raw: string): Promise<PerpStats> {
  const symbol = raw.trim().toUpperCase();
  return parseBybitTicker(await upstreamJson(MARKETS.linear.provider, `${HOST}/v5/market/tickers?category=linear&symbol=${encodeURIComponent(symbol)}`, ctx), symbol);
}

function makeAdapter(market: BybitMarket): ProviderAdapter {
  const { id, provider } = MARKETS[market];
  const popular = catalogEntry(id)!.popularSymbols;
  const listSymbols = (ctx: AdapterContext): Promise<SymbolSuggestion[]> => ctx.symbols.get(id, () => loadInstruments(market, ctx.fetch));
  return {
    id,
    listSymbols,
    ...(market === 'linear' ? { perpStats: fetchBybitStats } : {}),

    async search(ctx, query) {
      if (!query.trim()) return popular;
      return filterSymbols(await listSymbols(ctx), query);
    },

    async history(ctx, req) {
      const interval = BYBIT_INTERVALS[req.timeframe];
      if (!interval) throw new InputError(`${provider} does not support timeframe ${req.timeframe}`);
      const symbol = req.symbol.trim().toUpperCase();
      const bars = Math.max(1, req.bars);
      const range = req.from !== undefined;
      const candles = await paginateBackwards(
        { bars, from: req.from, to: req.to },
        async (before) => {
          const limit = range ? MAX_PER_REQUEST : Math.min(MAX_PER_REQUEST, bars);
          // `end` is inclusive in ms: +999 keeps the candle opening at `to`.
          const first = req.to === undefined ? '' : `&end=${req.to * 1000 + 999}`;
          const end = before === undefined ? first : `&end=${before * 1000 - 1}`;
          return parseBybitKlines(
            await upstreamJson(provider, `${HOST}/v5/market/kline?category=${market}&symbol=${encodeURIComponent(symbol)}&interval=${interval}&limit=${limit}${end}`, ctx),
            market,
          );
        },
        ctx.signal,
      );
      if (candles.length === 0 && range) throw noDataInSpan(provider, symbol, req.timeframe, req.from!, req.to!);
      if (candles.length === 0) throw new NotFoundError(`No data returned for ${symbol}. Check the symbol (e.g. BTCUSDT).`);
      return candles;
    },
  };
}

export const bybitAdapter = makeAdapter('spot');
export const bybitPerpsAdapter = makeAdapter('linear');
