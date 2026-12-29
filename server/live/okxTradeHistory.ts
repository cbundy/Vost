/**
 * OKX spot and perpetual swaps: `/api/v5/market/history-trades`, 100 rows a
 * call, newest first. `type=2&after=<ms>` finds the trades before a moment,
 * `after=<tradeId>` the ones below an id. Failures come as HTTP 200 with a
 * `code`.
 */
import type { OkxMarket } from '../providers/okx.ts';
import { NotFoundError, UpstreamError } from '../providers/errors.ts';
import { okxContractCoins, okxInstrumentUrl, type OkxInstrumentReply, type ToCoins } from './okxOrderFlow.ts';
import { historyTrades, type PagedTradeSource, type TradeBatch, type TradeCalls } from './tradeSource.ts';

const URL_BASE = 'https://www.okx.com/api/v5/market/history-trades';
const LIMIT = 100;

interface Row {
  tradeId?: unknown;
  px?: unknown;
  sz?: unknown;
  side?: unknown;
  ts?: unknown;
}

/** A trades reply; `side` is the taker's, and `coins` turns a swap's contracts into coins. */
export function parseOkxTradeHistory(label: string, url: string, body: unknown, coins: ToCoins = (size) => size): ReturnType<typeof historyTrades> {
  return historyTrades<Row>(label, url, (body as { data?: unknown } | null)?.data, (row) => ({
    id: Number(row.tradeId ?? NaN),
    time: row.side === 'buy' || row.side === 'sell' ? Number(row.ts ?? NaN) : NaN,
    price: Number(row.px),
    size: coins(Number(row.sz), Number(row.px)),
    side: row.side === 'buy' ? 'buy' : 'sell',
  }));
}

/**
 * Depth found on 2026-12-29: the endpoint reaches about 3 months back, so the
 * 24 h the server serves (`depthMs`) are all there. A call gives only 100
 * trades, so a page of a busy market holds a few hundred.
 */
export function okxTradeSource(label: string, market: OkxMarket, depthMs: number): PagedTradeSource {
  /** By symbol, from the instrument's first lookup. */
  const contracts = new Map<string, ToCoins>();

  async function coinsOf(calls: TradeCalls, symbol: string): Promise<ToCoins | undefined> {
    // As the live feed: a swap is named `-SWAP`. Its sizes would pass for coins on the spot market.
    if (symbol.endsWith('-SWAP') !== (market === 'SWAP')) throw new NotFoundError(`${label} has no market "${symbol}"`);
    if (market === 'SPOT') return undefined;
    let coins = contracts.get(symbol);
    if (!coins) {
      const url = okxInstrumentUrl(symbol);
      coins = okxContractCoins((await calls.get(url)) as OkxInstrumentReply) ?? undefined;
      if (!coins) throw new UpstreamError(label, new URL(url).hostname, 200, `no contract size for ${symbol}`);
      contracts.set(symbol, coins);
    }
    return coins;
  }

  async function page(calls: TradeCalls, symbol: string, query: string): Promise<TradeBatch> {
    const coins = await coinsOf(calls, symbol);
    const url = `${URL_BASE}?instId=${encodeURIComponent(symbol)}&${query}&limit=${LIMIT}`;
    const { trades, oldest } = parseOkxTradeHistory(label, url, await calls.get(url), coins);
    return { trades, upper: oldest?.id ?? 0, at: oldest?.time, done: !oldest || oldest.id <= 1 };
  }

  return {
    label,
    depthMs,
    first: (calls, symbol, before) => page(calls, symbol, `type=2&after=${before}`),
    older: (calls, symbol, upper) => page(calls, symbol, `type=1&after=${upper}`),
    replyError(body, host) {
      const { code, msg } = (body ?? {}) as { code?: unknown; msg?: unknown };
      if (code === undefined || code === '0') return null;
      // 50011: requests too frequent.
      return new UpstreamError(label, host, code === '50011' ? 429 : 200, `code ${String(code)}: ${String(msg)}`);
    },
    unknownSymbol: (err) => err.body.startsWith('code 51001:'),
  };
}
