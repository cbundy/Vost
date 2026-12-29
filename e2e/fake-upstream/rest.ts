/**
 * REST payloads in each provider's real format. A handler gets the request
 * URL (the original path and query, host already stripped) and returns the body.
 */
import { eastmoneyHistory, eastmoneySearch, tencentHistory, tencentSearch } from './cnhk.ts';
import { bars, TIMEFRAME_SECONDS, type Bar } from './data.ts';
import { deribit } from './deribit.ts';
import { binanceDepth } from './orderFlow.ts';
import { gateDepth, krakenDecimals, mexcDepth, OKX_CONTRACT } from './orderFlowExchanges.ts';
import { indicatorFacade, indicatorSearch, scriptPage } from './pine-indicators.ts';
import { tradingViewFacade, tradingViewSearch } from './pine-libraries.ts';
import { binanceAggTrades, bybitRecentTrades, coinbaseTrades, gateTrades, krakenTrades, mexcAggTrades, okxHistoryTrades } from './tradeHistory.ts';

export interface RestReply {
  status?: number;
  type?: string;
  body: unknown;
}

type Handler = (url: URL, nowSec: number, headers?: Record<string, string | string[] | undefined>) => RestReply;

const COINS = ['BTC', 'ETH', 'SOL', 'BNB', 'XRP', 'DOGE'];
const json = (body: unknown): RestReply => ({ body });
const notFound = (url: URL): RestReply => ({ status: 404, body: { error: `the fake upstream has nothing at ${url.pathname}` } });
const num = (v: string | null): number | undefined => (v === null || v === '' || !Number.isFinite(Number(v)) ? undefined : Number(v));

/* ------------------------------ Perpetual funding ------------------------- */

const EIGHT_HOURS = 8 * 3600;

/** The mark is the current bar's close; funding settles every 8 hours from midnight UTC. */
const markPrice = (symbol: string, nowSec: number): string => String(bars(symbol, { step: 60, limit: 1, nowSec })[0].close);
const nextFundingMs = (nowSec: number): number => (Math.floor(nowSec / EIGHT_HOURS) + 1) * EIGHT_HOURS * 1000;

/* --------------------------------- Binance -------------------------------- */

const BINANCE_STEPS: Record<string, number> = TIMEFRAME_SECONDS;

const binance: Handler = (url, nowSec) => {
  if (url.pathname === '/api/v3/exchangeInfo') {
    const symbols = [...COINS.map((c) => [c, 'USDT']), ['ETH', 'BTC']].map(([base, quote]) => ({ symbol: `${base}${quote}`, baseAsset: base, quoteAsset: quote, status: 'TRADING' }));
    return json({ symbols });
  }
  // The futures API: the same kline rows, perpetual contracts in the listing.
  if (url.pathname === '/fapi/v1/exchangeInfo') {
    return json({ symbols: COINS.map((c) => ({ symbol: `${c}USDT`, baseAsset: c, quoteAsset: 'USDT', status: 'TRADING', contractType: 'PERPETUAL' })) });
  }
  if (url.pathname === '/fapi/v1/premiumIndex') {
    const symbol = url.searchParams.get('symbol') ?? '';
    return json({ symbol, markPrice: markPrice(symbol, nowSec), lastFundingRate: '0.00004700', nextFundingTime: nextFundingMs(nowSec) });
  }
  if (url.pathname === '/api/v3/depth' || url.pathname === '/fapi/v1/depth') {
    return json(binanceDepth(url.searchParams.get('symbol') ?? ''));
  }
  if (url.pathname === '/api/v3/aggTrades' || url.pathname === '/fapi/v1/aggTrades') {
    return binanceAggTrades(url, nowSec, COINS.some((c) => url.searchParams.get('symbol') === `${c}USDT`));
  }
  if (url.pathname === '/api/v3/klines' || url.pathname === '/fapi/v1/klines') {
    const step = BINANCE_STEPS[url.searchParams.get('interval') ?? ''];
    if (!step) return { status: 400, body: { code: -1120, msg: 'Invalid interval.' } };
    const endMs = num(url.searchParams.get('endTime'));
    const rows = bars(url.searchParams.get('symbol') ?? '', {
      step,
      to: endMs === undefined ? undefined : Math.floor(endMs / 1000),
      limit: num(url.searchParams.get('limit')) ?? 500,
      nowSec,
    });
    return json(rows.map((b) => [b.time * 1000, String(b.open), String(b.high), String(b.low), String(b.close), String(b.volume), b.time * 1000 + step * 1000 - 1, '0', 0, '0', '0', '0']));
  }
  return notFound(url);
};

/* ------------------------ CoinGecko and CoinMarketCap ----------------------- */

/** Coins in cap order; the volume order is the reverse. USDT and NOPE show the exclusion and skip rules. */
const RANKED: Array<[string, string]> = [['BTC', 'Bitcoin'], ['ETH', 'Ethereum'], ['USDT', 'Tether'], ['XRP', 'XRP'], ['BNB', 'BNB'], ['SOL', 'Solana'], ['NOPE', 'No Binance Pair Coin'], ['DOGE', 'Dogecoin']];
const rankedFor = (volume: boolean) => {
  const rows = RANKED.map(([symbol, name], i) => ({ symbol, name, cap: 1_000_000_000_000 / (i + 1), vol: 50_000_000_000 / (i + 1) }));
  return volume ? [...rows].reverse() : rows;
};

const coingecko: Handler = (url) => {
  if (url.pathname !== '/api/v3/coins/markets') return notFound(url);
  const volume = url.searchParams.get('order') === 'volume_desc';
  return json(rankedFor(volume).map((c) => ({ id: c.name.toLowerCase(), symbol: c.symbol.toLowerCase(), name: c.name, market_cap: c.cap, total_volume: c.vol })));
};

/** Like the real site: 401 without the key header, the listing with any key. */
const coinmarketcap: Handler = (url, _nowSec, headers) => {
  if (!headers?.['x-cmc_pro_api_key']) return { status: 401, body: { status: { error_code: 1002, error_message: 'API key missing.' } } };
  if (url.pathname !== '/v1/cryptocurrency/listings/latest') return notFound(url);
  const volume = url.searchParams.get('sort') === 'volume_24h';
  return json({ data: rankedFor(volume).map((c) => ({ symbol: c.symbol, name: c.name, quote: { USD: { market_cap: c.cap, volume_24h: c.vol } } })) });
};

/* --------------------------------- Coinbase -------------------------------- */

const coinbase: Handler = (url, nowSec) => {
  if (url.pathname === '/products') {
    return json(COINS.map((c) => ({ id: `${c}-USD`, base_currency: c, quote_currency: 'USD', status: 'online', trading_disabled: false })));
  }
  const trades = /^\/products\/([^/]+)\/trades$/.exec(url.pathname);
  if (trades) return coinbaseTrades(url, nowSec, COINS.some((c) => trades[1] === `${c}-USD`));
  const m = /^\/products\/([^/]+)\/candles$/.exec(url.pathname);
  if (m) {
    const step = num(url.searchParams.get('granularity'));
    if (!step) return { status: 400, body: { message: 'Unsupported granularity' } };
    const start = Date.parse(url.searchParams.get('start') ?? '');
    const end = Date.parse(url.searchParams.get('end') ?? '');
    const rows = bars(decodeURIComponent(m[1]), {
      step,
      from: Number.isFinite(start) ? start / 1000 : undefined,
      to: Number.isFinite(end) ? end / 1000 : undefined,
      limit: 300,
      nowSec,
    });
    // [time, low, high, open, close, volume], newest first
    return json(rows.reverse().map((b) => [b.time, b.low, b.high, b.open, b.close, b.volume]));
  }
  return notFound(url);
};

/* --------------------------------- Kraken --------------------------------- */

const KRAKEN_PAIRS: Array<[string, string, string]> = [
  ['XXBTZUSD', 'XBTUSD', 'XBT/USD'],
  ['XETHZUSD', 'ETHUSD', 'ETH/USD'],
  ['SOLUSD', 'SOLUSD', 'SOL/USD'],
  ['XXRPZUSD', 'XRPUSD', 'XRP/USD'],
  ['XDGUSD', 'XDGUSD', 'XDG/USD'],
];

const kraken: Handler = (url, nowSec) => {
  // One pair asked for by name: its precision, which the order book checksum needs.
  const wanted = url.pathname === '/0/public/AssetPairs' ? url.searchParams.get('pair') : null;
  if (wanted) return json({ error: [], result: { [wanted]: { altname: wanted, ...krakenDecimals(wanted) } } });
  if (url.pathname === '/0/public/AssetPairs') {
    return json({ error: [], result: Object.fromEntries(KRAKEN_PAIRS.map(([key, altname, wsname]) => [key, { altname, wsname, status: 'online' }])) });
  }
  if (url.pathname === '/0/public/Trades') {
    const pair = url.searchParams.get('pair');
    return krakenTrades(url, nowSec, KRAKEN_PAIRS.some(([, altname]) => altname === pair));
  }
  if (url.pathname === '/0/public/OHLC') {
    const pair = url.searchParams.get('pair') ?? '';
    const step = (num(url.searchParams.get('interval')) ?? 1) * 60;
    const rows = bars(pair, { step, limit: 720, nowSec });
    // [time, open, high, low, close, vwap, volume, count]
    return json({ error: [], result: { [pair]: rows.map((b) => [b.time, String(b.open), String(b.high), String(b.low), String(b.close), String(b.close), String(b.volume), 10]), last: rows.at(-1)?.time ?? 0 } });
  }
  return notFound(url);
};

/* ---------------------------------- Bybit --------------------------------- */

const BYBIT_STEPS: Record<string, number> = { '1': 60, '5': 300, '15': 900, '30': 1800, '60': 3600, '240': 14400, D: 86400, W: 604800, M: 2592000 };
export const bybitStep = (interval: string): number | undefined => BYBIT_STEPS[interval];

const bybit: Handler = (url, nowSec) => {
  // Linear instruments come in two pages, so the adapter has to follow `nextPageCursor`.
  if (url.pathname === '/v5/market/instruments-info' && url.searchParams.get('category') === 'linear') {
    const second = url.searchParams.get('cursor') === 'page2';
    const coins = second ? COINS.slice(3) : COINS.slice(0, 3);
    const list = coins.map((c) => ({ symbol: `${c}USDT`, baseCoin: c, quoteCoin: 'USDT', status: 'Trading', contractType: 'LinearPerpetual' }));
    return json({ retCode: 0, retMsg: 'OK', result: { category: 'linear', list, nextPageCursor: second ? '' : 'page2' } });
  }
  if (url.pathname === '/v5/market/instruments-info') {
    return json({ retCode: 0, retMsg: 'OK', result: { category: 'spot', list: COINS.map((c) => ({ symbol: `${c}USDT`, baseCoin: c, quoteCoin: 'USDT', status: 'Trading' })) } });
  }
  if (url.pathname === '/v5/market/recent-trade') {
    return bybitRecentTrades(url, nowSec, COINS.some((c) => url.searchParams.get('symbol') === `${c}USDT`));
  }
  if (url.pathname === '/v5/market/tickers') {
    const symbol = url.searchParams.get('symbol') ?? '';
    const ticker = { symbol, markPrice: markPrice(symbol, nowSec), fundingRate: '0.0001', nextFundingTime: String(nextFundingMs(nowSec)), fundingIntervalHour: '8' };
    return json({ retCode: 0, retMsg: 'OK', result: { category: 'linear', list: [ticker] } });
  }
  if (url.pathname === '/v5/market/kline') {
    const step = BYBIT_STEPS[url.searchParams.get('interval') ?? ''];
    if (!step) return json({ retCode: 10001, retMsg: 'Invalid interval', result: {} });
    const endMs = num(url.searchParams.get('end'));
    const rows = bars(url.searchParams.get('symbol') ?? '', { step, to: endMs === undefined ? undefined : Math.floor(endMs / 1000), limit: num(url.searchParams.get('limit')) ?? 200, nowSec });
    // [startMs, open, high, low, close, volume, turnover], newest first
    return json({ retCode: 0, retMsg: 'OK', result: { category: url.searchParams.get('category'), symbol: url.searchParams.get('symbol'), list: rows.reverse().map((b) => [String(b.time * 1000), String(b.open), String(b.high), String(b.low), String(b.close), String(b.volume), String(b.volume * b.close)]) } });
  }
  return notFound(url);
};

/* ----------------------------------- OKX ---------------------------------- */

const OKX_STEPS: Record<string, number> = { '1m': 60, '5m': 300, '15m': 900, '30m': 1800, '1H': 3600, '4H': 14400, '1D': 86400, '1W': 604800, '1M': 2592000 };
export const okxStep = (bar: string): number | undefined => OKX_STEPS[bar];

/** A swap's `vol` counts contracts (0.01 coin each here); its `volCcy` counts coins, as spot's `vol` does. */
export const okxRow = (b: Bar, confirm: '0' | '1', swap = false): string[] => [String(b.time * 1000), String(b.open), String(b.high), String(b.low), String(b.close), String(swap ? b.volume * 100 : b.volume), String(b.volume), String(b.volume * b.close), confirm];

const okx: Handler = (url, nowSec) => {
  // Swaps have no baseCcy/quoteCcy, as on the real exchange.
  if (url.pathname === '/api/v5/public/instruments' && url.searchParams.get('instType') === 'SWAP') {
    const wanted = url.searchParams.get('instId');
    const data = COINS.map((c) => ({ instId: `${c}-USDT-SWAP`, baseCcy: '', quoteCcy: '', ctValCcy: c, settleCcy: 'USDT', ctType: 'linear', state: 'live', ...OKX_CONTRACT }));
    const found = data.filter((i) => !wanted || i.instId === wanted);
    if (wanted && found.length === 0) return json({ code: '51001', msg: "Instrument ID doesn't exist.", data: [] });
    return json({ code: '0', msg: '', data: found });
  }
  if (url.pathname === '/api/v5/public/instruments') {
    return json({ code: '0', msg: '', data: COINS.map((c) => ({ instId: `${c}-USDT`, baseCcy: c, quoteCcy: 'USDT', state: 'live' })) });
  }
  if (url.pathname === '/api/v5/public/funding-rate') {
    const next = nextFundingMs(nowSec);
    return json({ code: '0', msg: '', data: [{ instId: url.searchParams.get('instId'), instType: 'SWAP', fundingRate: '0.0000515', fundingTime: String(next), nextFundingTime: String(next + EIGHT_HOURS * 1000) }] });
  }
  if (url.pathname === '/api/v5/public/mark-price') {
    const instId = url.searchParams.get('instId') ?? '';
    return json({ code: '0', msg: '', data: [{ instId, instType: 'SWAP', markPx: markPrice(instId, nowSec), ts: String(nowSec * 1000) }] });
  }
  if (url.pathname === '/api/v5/market/history-trades') {
    const instId = url.searchParams.get('instId');
    return okxHistoryTrades(url, nowSec, COINS.some((c) => instId === `${c}-USDT` || instId === `${c}-USDT-SWAP`));
  }
  if (url.pathname === '/api/v5/market/history-candles') {
    const step = OKX_STEPS[url.searchParams.get('bar') ?? ''];
    if (!step) return json({ code: '51000', msg: 'Parameter bar error', data: [] });
    const afterMs = num(url.searchParams.get('after')); // exclusive
    const rows = bars(url.searchParams.get('instId') ?? '', {
      step,
      to: afterMs === undefined ? undefined : Math.ceil(afterMs / 1000) - 1,
      limit: num(url.searchParams.get('limit')) ?? 100,
      nowSec,
    });
    const swap = url.searchParams.get('instId')?.endsWith('-SWAP') ?? false;
    return json({ code: '0', msg: '', data: rows.reverse().map((b) => okxRow(b, '1', swap)) });
  }
  return notFound(url);
};

/* ---------------------------------- MEXC ---------------------------------- */

const MEXC_STEPS: Record<string, number> = { '1m': 60, '5m': 300, '15m': 900, '30m': 1800, '60m': 3600, '4h': 14400, '1d': 86400, '1W': 604800, '1M': 2592000 };

/** Like the real API: 500 rows at most; a window needs both bounds (`endTime` exclusive) and keeps its oldest rows. */
const mexc: Handler = (url, nowSec) => {
  if (url.pathname === '/api/v3/exchangeInfo') {
    return json({ symbols: COINS.map((c) => ({ symbol: `${c}USDT`, status: '1', baseAsset: c, quoteAsset: 'USDT', isSpotTradingAllowed: true })) });
  }
  if (url.pathname === '/api/v3/aggTrades') return mexcAggTrades(url, nowSec, COINS.some((c) => url.searchParams.get('symbol') === `${c}USDT`));
  if (url.pathname === '/api/v3/depth') return json(mexcDepth(url.searchParams.get('symbol') ?? ''));
  if (url.pathname === '/api/v3/klines') {
    const step = MEXC_STEPS[url.searchParams.get('interval') ?? ''];
    if (!step) return { status: 400, body: { msg: 'Invalid interval.', code: -1121 } };
    const startMs = num(url.searchParams.get('startTime'));
    const endMs = num(url.searchParams.get('endTime'));
    const limit = Math.min(500, num(url.searchParams.get('limit')) ?? 500);
    const windowed = startMs !== undefined && endMs !== undefined;
    const rows = windowed
      ? bars(url.searchParams.get('symbol') ?? '', { step, from: Math.ceil(startMs / 1000), to: Math.ceil(endMs / 1000) - 1, limit: 1_000_000, nowSec }).slice(0, limit)
      : bars(url.searchParams.get('symbol') ?? '', { step, limit, nowSec });
    return json(rows.map((b) => [b.time * 1000, String(b.open), String(b.high), String(b.low), String(b.close), String(b.volume), (b.time + step) * 1000, String(b.volume * b.close)]));
  }
  return notFound(url);
};

/* ---------------------------------- Gate ---------------------------------- */

const GATE_STEPS: Record<string, number> = { '1m': 60, '5m': 300, '15m': 900, '30m': 1800, '1h': 3600, '4h': 14400, '1d': 86400, '7d': 604800 };
export const gateStep = (interval: string): number | undefined => GATE_STEPS[interval];

/** Like the real API: a `from`/`to` window of at most 1000 points, none further back than 10000 intervals, no `limit` with it. */
const gate: Handler = (url, nowSec) => {
  const invalid = (message: string): RestReply => ({ status: 400, body: { label: 'INVALID_PARAM_VALUE', message } });
  if (url.pathname === '/api/v4/spot/currency_pairs') {
    return json(COINS.map((c) => ({ id: `${c}_USDT`, base: c, quote: 'USDT', trade_status: 'tradable' })));
  }
  if (url.pathname === '/api/v4/spot/trades') return gateTrades(url, nowSec, COINS.some((c) => url.searchParams.get('currency_pair') === `${c}_USDT`));
  if (url.pathname === '/api/v4/spot/order_book') return json(gateDepth(url.searchParams.get('currency_pair') ?? ''));
  if (url.pathname === '/api/v4/spot/candlesticks') {
    const step = GATE_STEPS[url.searchParams.get('interval') ?? ''];
    if (!step) return invalid('Invalid request parameter `interval` value');
    const from = num(url.searchParams.get('from'));
    const to = num(url.searchParams.get('to'));
    const limit = num(url.searchParams.get('limit'));
    if ((from !== undefined || to !== undefined) && limit !== undefined) return invalid('limit cannot be combined with from and to');
    if (from !== undefined && from <= nowSec - 9999 * step) return invalid('Candlestick too long ago. Maximum 10000 points ago are allowed');
    const rows = bars(url.searchParams.get('currency_pair') ?? '', { step, from, to, limit: from === undefined ? (limit ?? 100) : 1_000_000, nowSec });
    if (rows.length > 1000) return invalid('Candlestick range too broad. Maximum 1000 data points are allowed per request');
    // [time, quoteVolume, close, high, low, open, baseVolume, closed]
    return json(rows.map((b) => [String(b.time), String(b.volume * b.close), String(b.close), String(b.high), String(b.low), String(b.open), String(b.volume), String(b.time + step <= nowSec)]));
  }
  return notFound(url);
};

/* ---------------------------------- Yahoo --------------------------------- */

const YAHOO_STEPS: Record<string, number> = { '1m': 60, '5m': 300, '15m': 900, '30m': 1800, '60m': 3600, '1d': 86400, '1wk': 604800, '1mo': 2592000 };
const YAHOO_QUOTES = [
  { symbol: 'AAPL', shortname: 'Apple Inc.', exchDisp: 'NASDAQ', quoteType: 'EQUITY' },
  { symbol: 'MSFT', shortname: 'Microsoft Corp.', exchDisp: 'NASDAQ', quoteType: 'EQUITY' },
  { symbol: 'NVDA', shortname: 'NVIDIA Corp.', exchDisp: 'NASDAQ', quoteType: 'EQUITY' },
  { symbol: 'TSLA', shortname: 'Tesla Inc.', exchDisp: 'NASDAQ', quoteType: 'EQUITY' },
  { symbol: 'SPY', shortname: 'SPDR S&P 500 ETF', exchDisp: 'NYSE', quoteType: 'ETF' },
  { symbol: 'SAP.DE', shortname: 'SAP SE', exchDisp: 'XETRA', quoteType: 'EQUITY' },
  { symbol: 'SAP', shortname: 'SAP SE ADR', exchDisp: 'NYSE', quoteType: 'EQUITY' },
];

/** The chart `meta` of each market the fake knows, by symbol ending; a plain symbol is a Nasdaq stock. */
const YAHOO_MARKETS: Array<[RegExp, { currency: string; fullExchangeName: string; exchangeName: string; exchangeTimezoneName: string; instrumentType: string }]> = [
  [/\.DE$/, { currency: 'EUR', fullExchangeName: 'XETRA', exchangeName: 'GER', exchangeTimezoneName: 'Europe/Berlin', instrumentType: 'EQUITY' }],
  [/=F$/, { currency: 'USD', fullExchangeName: 'CME', exchangeName: 'CME', exchangeTimezoneName: 'America/New_York', instrumentType: 'FUTURE' }],
  [/=X$/, { currency: 'USD', fullExchangeName: 'CCY', exchangeName: 'CCY', exchangeTimezoneName: 'Europe/London', instrumentType: 'CURRENCY' }],
  [/-USD$/, { currency: 'USD', fullExchangeName: 'CCC', exchangeName: 'CCC', exchangeTimezoneName: 'UTC', instrumentType: 'CRYPTOCURRENCY' }],
  [/^\^/, { currency: 'USD', fullExchangeName: 'SNP', exchangeName: 'SNP', exchangeTimezoneName: 'America/New_York', instrumentType: 'INDEX' }],
  [/./, { currency: 'USD', fullExchangeName: 'NasdaqGS', exchangeName: 'NMS', exchangeTimezoneName: 'America/New_York', instrumentType: 'EQUITY' }],
];

/** The session is open around now, whenever a capture runs; NVDA's ended an hour ago, so one market shows closed. */
function yahooMeta(symbol: string, nowSec: number): Record<string, unknown> {
  const hour = Math.floor(nowSec / 3600) * 3600;
  const start = symbol === 'NVDA' ? hour - 8 * 3600 : hour - 3600;
  const end = symbol === 'NVDA' ? hour - 3600 : hour + 3 * 3600;
  return { ...YAHOO_MARKETS.find(([ending]) => ending.test(symbol))![1], currentTradingPeriod: { regular: { start, end } } };
}

/** Symbols Yahoo has no chart for (it answers 404 "No data found"), so a market search shows a skipped market. */
const NO_DATA_SYMBOLS = new Set(['^STOXX50E']);

const yahoo: Handler = (url, nowSec) => {
  if (url.pathname === '/v1/finance/search') {
    const q = (url.searchParams.get('q') ?? '').toLowerCase();
    return json({ quotes: YAHOO_QUOTES.filter((x) => x.symbol.toLowerCase().includes(q) || x.shortname.toLowerCase().includes(q)) });
  }
  const m = /^\/v8\/finance\/chart\/([^/]+)$/.exec(url.pathname);
  if (m && NO_DATA_SYMBOLS.has(decodeURIComponent(m[1]))) {
    return { status: 404, body: { chart: { result: null, error: { code: 'Not Found', description: 'No data found, symbol may be delisted' } } } };
  }
  if (m) {
    const step = YAHOO_STEPS[url.searchParams.get('interval') ?? ''];
    if (!step) return json({ chart: { result: null, error: { code: 'Bad Request', description: 'Invalid interval' } } });
    const p1 = num(url.searchParams.get('period1'));
    const p2 = num(url.searchParams.get('period2'));
    const rows = bars(decodeURIComponent(m[1]), { step, from: p1, to: p2 === undefined ? undefined : p2 - 1, nowSec });
    return json({
      chart: {
        result: [
          {
            meta: yahooMeta(decodeURIComponent(m[1]), nowSec),
            timestamp: rows.map((b) => b.time),
            indicators: { quote: [{ open: rows.map((b) => b.open), high: rows.map((b) => b.high), low: rows.map((b) => b.low), close: rows.map((b) => b.close), volume: rows.map((b) => b.volume) }] },
          },
        ],
        error: null,
      },
    });
  }
  return notFound(url);
};

/** Handlers by the original host name (no port). */
export const REST_HOSTS: Record<string, Handler> = {
  'api.binance.com': binance,
  'fapi.binance.com': binance,
  'data-api.binance.vision': binance,
  'api.exchange.coinbase.com': coinbase,
  'api.kraken.com': kraken,
  'api.bybit.com': bybit,
  'www.okx.com': okx,
  'api.mexc.com': mexc,
  'api.gateio.ws': gate,
  'query1.finance.yahoo.com': yahoo,
  'push2his.eastmoney.com': eastmoneyHistory,
  'searchapi.eastmoney.com': eastmoneySearch,
  'web.ifzq.gtimg.cn': tencentHistory,
  'ifzq.gtimg.cn': tencentHistory,
  'smartbox.gtimg.cn': tencentSearch,
  'api.coingecko.com': coingecko,
  'www.deribit.com': deribit,
  'pro-api.coinmarketcap.com': coinmarketcap,
  // Search answers libraries for type=3 and indicators otherwise; /script/<id>/ is the script page.
  'www.tradingview.com': (url) => (url.pathname.startsWith('/script/') ? scriptPage(url) : url.searchParams.get('type') === '3' || url.pathname !== '/pubscripts-suggest-json/' ? tradingViewSearch(url) : indicatorSearch(url)),
  // A library is fetched by version number, an indicator as `last`.
  'pine-facade.tradingview.com': (url) => (url.pathname.endsWith('/last') ? indicatorFacade(url) : tradingViewFacade(url)),
};
