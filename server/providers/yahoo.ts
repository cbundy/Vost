/**
 * Yahoo Finance public chart API — free, no key. Covers stocks, ETFs, indices,
 * forex and crypto.
 */
import type { Candle, MarketInfo, SymbolSuggestion, Timeframe } from '../../shared/market.ts';
import { catalogEntry } from '../../shared/providerCatalog.ts';
import { marketFor, regularSession, yahooCurrency } from '../../shared/markets.ts';
import { InputError, NotFoundError, UpstreamError } from './errors.ts';
import { cropToSpan, isoTime, noDataInSpan } from './range.ts';
import type { AdapterContext, ProviderAdapter } from './types.ts';
import type { Calendar } from '../../shared/timeframes.ts';
import { upstreamJson } from './upstream.ts';

const PROVIDER = 'Yahoo Finance';
const POPULAR = catalogEntry('yahoo')!.popularSymbols;

/** The fields of a chart answer's `meta` that Vost reads. */
export interface YahooMeta {
  dataGranularity?: string;
  currency?: string;
  exchangeName?: string;
  fullExchangeName?: string;
  instrumentType?: string;
  exchangeTimezoneName?: string;
  currentTradingPeriod?: { regular?: { start?: number; end?: number } };
}

interface YahooChartResponse {
  chart?: {
    result?: Array<{
      meta?: YahooMeta;
      timestamp?: number[];
      indicators?: {
        quote?: Array<{
          open?: Array<number | null>;
          high?: Array<number | null>;
          low?: Array<number | null>;
          close?: Array<number | null>;
          volume?: Array<number | null>;
        }>;
      };
    }>;
    error?: { code?: string; description?: string } | null;
  };
}

interface YahooSearchResponse {
  quotes?: Array<{
    symbol?: string;
    shortname?: string;
    longname?: string;
    exchDisp?: string;
    quoteType?: string;
  }>;
}

/** Yahoo interval codes. Yahoo has no 4h interval. */
const YAHOO_INTERVALS: Partial<Record<Timeframe, string>> = {
  '1m': '1m',
  '5m': '5m',
  '15m': '15m',
  '30m': '30m',
  '1h': '60m',
  '1d': '1d',
  '1w': '1wk',
  '1M': '1mo',
};

/** The granularity code Yahoo reports in `meta.dataGranularity` for each interval it was asked. */
const EXPECTED_GRANULARITY: Record<string, string> = {
  '1m': '1m',
  '5m': '5m',
  '15m': '15m',
  '30m': '30m',
  '60m': '1h',
  '1d': '1d',
  '1wk': '1wk',
  '1mo': '1mo',
};

/**
 * The exchange's calendar from the chart `meta`: its time zone and the local
 * time of day the regular session opens (the start of the current trading
 * period). Null when Yahoo did not say, or named a zone `Intl` does not know.
 */
export function sessionCalendar(meta: { exchangeTimezoneName?: string; currentTradingPeriod?: { regular?: { start?: number } } } | undefined): Calendar | null {
  const timeZone = meta?.exchangeTimezoneName;
  const start = meta?.currentTradingPeriod?.regular?.start;
  if (!timeZone || typeof start !== 'number') return null;
  try {
    const wall = new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(new Date(start * 1000));
    const part = (type: string) => Number(wall.find((p) => p.type === type)?.value ?? 0);
    return { kind: 'session', timeZone, openSeconds: part('hour') * 3600 + part('minute') * 60 + part('second') };
  } catch {
    return null;
  }
}

function knownZone(timeZone: string | undefined): string | null {
  if (!timeZone) return null;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone });
    return timeZone;
  } catch {
    return null;
  }
}

/**
 * The market of `symbol` from the chart `meta`, each field Yahoo left out taken
 * from the `MARKETS` table. The delay always comes from the table: Yahoo does
 * not report it, so a market outside the table has an unknown delay.
 */
export function marketMeta(symbol: string, meta: YahooMeta, now: number): MarketInfo {
  const crypto = meta.instrumentType === 'CRYPTOCURRENCY';
  const market = marketFor('yahoo', symbol, crypto ? 'CCC' : meta.exchangeName);
  const { start, end } = meta.currentTradingPeriod?.regular ?? {};
  const reported = typeof start === 'number' && typeof end === 'number' && end > start ? { start, end } : null;
  // Crypto never closes, whatever day-long period Yahoo names.
  const session = market?.id === 'CRYPTO' ? null : (reported ?? (market ? regularSession(market, now) : null));
  return {
    exchange: meta.fullExchangeName || market?.name || meta.exchangeName || 'Unknown exchange',
    marketId: market?.id ?? null,
    currency: meta.currency || yahooCurrency(market, symbol),
    timeZone: knownZone(meta.exchangeTimezoneName) ?? market?.timeZone ?? 'UTC',
    sessionStart: session?.start ?? null,
    sessionEnd: session?.end ?? null,
    live: false,
    delayMinutes: market?.delayMinutes ?? null,
    source: market?.source ?? "this market is not in Vost's table",
  };
}

const BAR_SECONDS: Record<string, number> = {
  '1m': 60,
  '5m': 300,
  '15m': 900,
  '30m': 1800,
  '60m': 3600, // keyed by Yahoo's interval code, which is what pickRange receives
  '1d': 86400,
  '1w': 7 * 86400,
  '1M': 30 * 86400,
};

/** Allowed `range` values per interval, in increasing order, with their span in seconds. */
const RANGE_STEPS: Array<{ range: string; seconds: number }> = [
  { range: '1d', seconds: 86400 },
  { range: '5d', seconds: 5 * 86400 },
  { range: '1mo', seconds: 31 * 86400 },
  { range: '3mo', seconds: 93 * 86400 },
  { range: '6mo', seconds: 186 * 86400 },
  { range: '1y', seconds: 366 * 86400 },
  { range: '2y', seconds: 732 * 86400 },
  { range: '5y', seconds: 1830 * 86400 },
  { range: '10y', seconds: 3660 * 86400 },
  { range: 'max', seconds: Number.MAX_SAFE_INTEGER },
];

const INTRADAY_MAX_RANGE: Record<string, string> = {
  '1m': '7d', // ~8 days is Yahoo's 1m limit
  '5m': '1mo',
  '15m': '1mo',
  '30m': '1mo',
  '60m': '2y',
};

/** How far back Yahoo serves an intraday interval, in seconds, from the one INTRADAY_MAX_RANGE table. */
function intradayDepthSeconds(interval: string): number | undefined {
  const cap = INTRADAY_MAX_RANGE[interval];
  if (!cap) return undefined;
  const step = RANGE_STEPS.find((s) => s.range === cap);
  if (step) return step.seconds;
  const days = /^(\d+)d$/.exec(cap);
  return days ? Number(days[1]) * 86400 : undefined;
}

function pickRange(interval: string, bars: number): string {
  const needed = bars * (BAR_SECONDS[interval] ?? 86400);
  let range = 'max';
  for (const step of RANGE_STEPS) {
    if (needed <= step.seconds) {
      range = step.range;
      break;
    }
  }
  const cap = INTRADAY_MAX_RANGE[interval];
  if (cap) {
    const capIdx = RANGE_STEPS.findIndex((s) => s.range === cap);
    const idx = Math.min(RANGE_STEPS.findIndex((s) => s.range === range), capIdx);
    return RANGE_STEPS[Math.max(0, idx)].range;
  }
  return range;
}

const TYPE_LABELS: Record<string, string> = {
  EQUITY: 'stock',
  ETF: 'etf',
  INDEX: 'index',
  CURRENCY: 'forex',
  FUTURE: 'future',
  CRYPTOCURRENCY: 'crypto',
  MUTUALFUND: 'fund',
};

function typeLabel(quoteType: string | undefined): string | undefined {
  if (!quoteType) return undefined;
  return TYPE_LABELS[quoteType.toUpperCase()] ?? quoteType.toLowerCase();
}

export { pickRange };

/** A chart request, with the rate limit explained. */
function chartRequest(ctx: AdapterContext, url: string): Promise<YahooChartResponse> {
  return upstreamJson<YahooChartResponse>(PROVIDER, url, ctx).catch((err: unknown) => {
    if (err instanceof UpstreamError && err.status === 429) {
      throw new UpstreamError(
        PROVIDER,
        err.host,
        429,
        err.body,
        'Yahoo Finance is rate-limiting this server (HTTP 429). Wait a minute and retry, or use Binance / CSV import.',
      );
    }
    throw err;
  });
}

export const yahooAdapter: ProviderAdapter = {
  id: 'yahoo',

  async search(ctx, query) {
    const q = query.trim();
    if (!q) return POPULAR;
    try {
      const data = await upstreamJson<YahooSearchResponse>(
        PROVIDER,
        `https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(q)}&quotesCount=50&newsCount=0&listsCount=0`,
        ctx,
      );
      const out: SymbolSuggestion[] = (data.quotes ?? [])
        .filter((x) => x.symbol)
        .map((x) => ({
          symbol: x.symbol as string,
          label: x.shortname ?? x.longname ?? undefined,
          exchange: x.exchDisp ?? undefined,
          type: typeLabel(x.quoteType),
        }));
      return out.length > 0 ? out : POPULAR;
    } catch (err) {
      if (ctx.signal?.aborted) throw err;
      return POPULAR;
    }
  },

  async marketInfo(ctx, symbol) {
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=1d`;
    const noData = () => new NotFoundError(`No data for "${symbol}". Try symbols like AAPL, ^GSPC, BTC-USD, EURUSD=X.`);
    const data = await chartRequest(ctx, url).catch((err: unknown) => {
      // Yahoo answers 404 for a symbol it has no chart for.
      if (err instanceof UpstreamError && err.status === 404) throw noData();
      throw err;
    });
    const err = data.chart?.error;
    if (err) {
      if (err.code === 'Not Found') throw noData();
      throw new UpstreamError(PROVIDER, 'query1.finance.yahoo.com', 200, '', err.description ?? err.code ?? 'Yahoo Finance error');
    }
    const meta = data.chart?.result?.[0]?.meta;
    if (!meta) throw noData();
    return marketMeta(symbol, meta, Math.floor(Date.now() / 1000));
  },

  async history(ctx, req) {
    const interval = YAHOO_INTERVALS[req.timeframe];
    if (!interval) throw new InputError(`Yahoo Finance does not support timeframe ${req.timeframe}`);
    const symbol = req.symbol.trim();
    const now = Math.floor(Date.now() / 1000);
    let window: string;
    if (req.from !== undefined) {
      const depth = intradayDepthSeconds(interval);
      if (depth !== undefined && req.from < now - depth) {
        throw new InputError(`${PROVIDER} serves ${req.timeframe} data only from ${isoTime(now - depth)}; pick a later start or a larger timeframe`);
      }
      window = `period1=${req.from}&period2=${(req.to ?? now) + 1}`;
    } else if (req.to !== undefined) {
      // Bars ending at `to`: ask for the usual range's worth of time before it, then keep the newest `bars`.
      const seconds = RANGE_STEPS.find((s) => s.range === pickRange(interval, req.bars))?.seconds ?? Number.MAX_SAFE_INTEGER;
      let period1 = Math.max(0, req.to + 1 - seconds);
      const depth = intradayDepthSeconds(interval);
      if (depth !== undefined) {
        // Yahoo refuses a window that starts beyond its intraday depth: start at the edge, and say "nothing" past it.
        const edge = now - depth + 3 * 86400;
        if (req.to < edge) throw new NotFoundError(`${PROVIDER} has no ${symbol} ${req.timeframe} data before ${isoTime(edge)}`);
        period1 = Math.max(period1, edge);
      }
      window = `period1=${period1}&period2=${req.to + 1}`;
    } else {
      // `range=max` makes Yahoo coarsen daily and up to 1mo/3mo bars, so full history is a dated window from 0.
      const picked = pickRange(interval, req.bars);
      window = picked === 'max' ? `period1=0&period2=${now + 1}` : `range=${picked}`;
    }
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=${interval}&${window}&includePrePost=false&events=div%2Csplit`;

    const data = await chartRequest(ctx, url);
    const err = data.chart?.error;
    if (err) throw new UpstreamError(PROVIDER, 'query1.finance.yahoo.com', 200, '', err.description ?? err.code ?? 'Yahoo Finance error');
    const result = data.chart?.result?.[0];
    if (!result?.timestamp || !result.indicators?.quote?.[0]) {
      throw new NotFoundError(`No data for "${symbol}". Try symbols like AAPL, ^GSPC, BTC-USD, EURUSD=X.`);
    }
    const got = result.meta?.dataGranularity;
    if (got && got !== EXPECTED_GRANULARITY[interval]) {
      throw new UpstreamError(PROVIDER, 'query1.finance.yahoo.com', 200, '', `${PROVIDER} sent ${got} bars for a ${req.timeframe} request`);
    }
    const calendar = sessionCalendar(result.meta);
    if (calendar) ctx.onCalendar?.(calendar);
    if (result.meta) ctx.onMarket?.(marketMeta(symbol, result.meta, now));
    const quote = result.indicators.quote[0];
    const candles: Candle[] = [];
    for (let i = 0; i < result.timestamp.length; i++) {
      const o = quote.open?.[i];
      const h = quote.high?.[i];
      const l = quote.low?.[i];
      const c = quote.close?.[i];
      if (o == null || h == null || l == null || c == null) continue;
      candles.push({
        time: Math.floor(result.timestamp[i]),
        open: o,
        high: h,
        low: l,
        close: c,
        volume: quote.volume?.[i] ?? 0,
      });
    }
    if (req.from !== undefined) {
      const inSpan = cropToSpan(candles, req.from, req.to);
      if (inSpan.length === 0) throw noDataInSpan(PROVIDER, symbol, req.timeframe, req.from, req.to ?? now);
      return inSpan;
    }
    if (candles.length === 0) throw new NotFoundError(`No usable bars for "${symbol}" at ${req.timeframe}.`);
    return cropToSpan(candles, undefined, req.to).slice(-req.bars);
  },
};
