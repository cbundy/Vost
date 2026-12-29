/**
 * OKX v5 public market data - free, no API key. Spot and the USDT linear
 * perpetual swaps are the same endpoints; swaps are told apart by their
 * `-SWAP` instrument ids.
 * Uses `history-candles` (100 per request, `after` cursor) for deep history.
 */
import type { Candle, PerpStats, SymbolSuggestion } from '../../shared/market.ts';
import { catalogEntry } from '../../shared/providerCatalog.ts';
import { InputError, NotFoundError, UpstreamError } from './errors.ts';
import { filterSymbols, paginateBackwards, sortSuggestions, toNumber, toPerpStats } from './exchange.ts';
import { noDataInSpan } from './range.ts';
import type { AdapterContext, ProviderAdapter } from './types.ts';
import { upstreamJson } from './upstream.ts';

const HOST = 'https://www.okx.com';
const MAX_PER_REQUEST = 100;

export type OkxMarket = 'SPOT' | 'SWAP';

const MARKETS: Record<OkxMarket, { id: string; provider: string }> = {
  SPOT: { id: 'okx', provider: 'OKX' },
  SWAP: { id: 'okx-perps', provider: 'OKX Perps' },
};

/** The candle row field holding the volume in coins: a swap's `vol` (5) counts contracts, its `volCcy` (6) coins. */
export const OKX_VOLUME_FIELD: Record<OkxMarket, number> = { SPOT: 5, SWAP: 6 };

/** Timeframe -> OKX bar. */
export const OKX_BARS: Record<string, string> = {
  '1m': '1m',
  '5m': '5m',
  '15m': '15m',
  '30m': '30m',
  '1h': '1H',
  '4h': '4H',
  '1d': '1D',
  '1w': '1W',
  '1M': '1M',
};

type OkxResponse<T> = { code: string; msg?: string; data?: T };

function failOnError(res: OkxResponse<unknown>, provider: string): void {
  if (res.code !== '0') throw new UpstreamError(provider, new URL(HOST).hostname, 200, '', `${provider}: ${res.msg || `error ${res.code}`}`);
}

/** Rows are [tsMs, open, high, low, close, vol, volCcy, volCcyQuote, confirm], newest first. */
export function parseOkxCandles(res: OkxResponse<string[][]>, market: OkxMarket = 'SPOT'): Candle[] {
  failOnError(res, MARKETS[market].provider);
  return (res.data ?? []).map((r) => ({
    time: Math.floor(Number(r[0]) / 1000),
    open: Number(r[1]),
    high: Number(r[2]),
    low: Number(r[3]),
    close: Number(r[4]),
    volume: Number(r[OKX_VOLUME_FIELD[market]]),
  }));
}

/** Swaps leave `baseCcy` and `quoteCcy` empty: the base is in `ctValCcy`. */
type Instrument = { instId: string; baseCcy: string; quoteCcy: string; state: string; ctValCcy?: string; settleCcy?: string; ctType?: string };

export function parseOkxInstruments(res: OkxResponse<Instrument[]>, market: OkxMarket = 'SPOT'): SymbolSuggestion[] {
  failOnError(res, MARKETS[market].provider);
  const swap = market === 'SWAP';
  return sortSuggestions(
    (res.data ?? [])
      .filter((i) => i.state === 'live' && (!swap || (i.ctType === 'linear' && i.settleCcy === 'USDT')))
      .map((i) => ({ symbol: i.instId, label: swap ? `${i.ctValCcy} / USDT perp` : `${i.baseCcy} / ${i.quoteCcy}`, exchange: 'OKX', type: swap ? 'perp' : 'crypto' })),
  );
}

type FundingRate = { fundingRate?: string; fundingTime?: string; nextFundingTime?: string };
type MarkPrice = { markPx?: string };

/** `fundingTime` is the next settlement and `nextFundingTime` the one after, so their difference is the interval. */
export function parseOkxPerpStats(funding: OkxResponse<FundingRate[]>, mark: OkxResponse<MarkPrice[]>, symbol: string): PerpStats {
  const { provider } = MARKETS.SWAP;
  for (const res of [funding, mark]) {
    // 51001: the instrument does not exist.
    if (res.code === '51001') throw new NotFoundError(`${provider} has no funding data for ${symbol}`);
    failOnError(res, provider);
  }
  const f = funding.data?.[0];
  return toPerpStats(provider, symbol, {
    markPrice: mark.data?.[0]?.markPx,
    fundingRate: f?.fundingRate,
    nextFundingTime: f?.fundingTime,
    intervalHours: (toNumber(f?.nextFundingTime) - toNumber(f?.fundingTime)) / 3_600_000,
  });
}

async function fetchOkxStats(ctx: AdapterContext, raw: string): Promise<PerpStats> {
  const { provider } = MARKETS.SWAP;
  const symbol = raw.trim().toUpperCase();
  if (!symbol.endsWith('-SWAP')) throw new NotFoundError(`${symbol} is not an ${provider} symbol`);
  const get = <T>(path: string) => upstreamJson<OkxResponse<T>>(provider, `${HOST}/api/v5/public/${path}`, ctx);
  const id = encodeURIComponent(symbol);
  const [funding, mark] = await Promise.all([get<FundingRate[]>(`funding-rate?instId=${id}`), get<MarkPrice[]>(`mark-price?instType=SWAP&instId=${id}`)]);
  return parseOkxPerpStats(funding, mark, symbol);
}

function makeAdapter(market: OkxMarket): ProviderAdapter {
  const { id, provider } = MARKETS[market];
  const { popularSymbols: popular, defaultSymbol } = catalogEntry(id)!;
  const listSymbols = (ctx: AdapterContext): Promise<SymbolSuggestion[]> =>
    ctx.symbols.get(id, async () =>
      parseOkxInstruments(await upstreamJson(provider, `${HOST}/api/v5/public/instruments?instType=${market}`, { fetch: ctx.fetch }), market),
    );
  return {
    id,
    listSymbols,
    ...(market === 'SWAP' ? { perpStats: fetchOkxStats } : {}),

    async search(ctx, query) {
      if (!query.trim()) return popular;
      return filterSymbols(await listSymbols(ctx), query);
    },

    async history(ctx, req) {
      const bar = OKX_BARS[req.timeframe];
      if (!bar) throw new InputError(`${provider} does not support timeframe ${req.timeframe}`);
      const symbol = req.symbol.trim().toUpperCase();
      // The candle endpoint serves every instrument type, so a spot id would otherwise chart spot data as a perpetual.
      if (market === 'SWAP' && !symbol.endsWith('-SWAP')) throw new NotFoundError(`${symbol} is not an ${provider} symbol. Check the symbol (e.g. ${defaultSymbol}).`);
      const range = req.from !== undefined;
      const candles = await paginateBackwards(
        { bars: Math.max(1, req.bars), from: req.from, to: req.to },
        async (before) => {
          // `after` is exclusive: (to + 1) s keeps the candle opening at `to`.
          const first = req.to === undefined ? '' : `&after=${(req.to + 1) * 1000}`;
          const after = before === undefined ? first : `&after=${before * 1000}`;
          return parseOkxCandles(
            await upstreamJson(provider, `${HOST}/api/v5/market/history-candles?instId=${encodeURIComponent(symbol)}&bar=${bar}&limit=${MAX_PER_REQUEST}${after}`, ctx),
            market,
          );
        },
        ctx.signal,
      );
      if (candles.length === 0 && range) throw noDataInSpan(provider, symbol, req.timeframe, req.from!, req.to!);
      if (candles.length === 0) throw new NotFoundError(`No data returned for ${symbol}. Check the symbol (e.g. ${defaultSymbol}).`);
      return candles;
    },
  };
}

export const okxAdapter = makeAdapter('SPOT');
export const okxPerpsAdapter = makeAdapter('SWAP');
