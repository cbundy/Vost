/**
 * Bybit v5 spot and linear: `/v5/market/recent-trade`, which answers the latest
 * trades and has no way to page further back. Failures come as HTTP 200 with a
 * `retCode`.
 */
import type { BybitMarket } from '../providers/bybit.ts';
import { UpstreamError } from '../providers/errors.ts';
import { historyTrades, type HistoryTrade, type WindowTradeSource } from './tradeSource.ts';

const LIMIT = 1000;

interface Row {
  price?: unknown;
  size?: unknown;
  side?: unknown;
  time?: unknown;
}

/**
 * A recent trades reply, newest first; `side` is the taker's. A linear `execId`
 * is a UUID, so a trade's id is its place in the reply, oldest first.
 */
export function parseBybitTradeHistory(label: string, url: string, body: unknown): HistoryTrade[] {
  const list = (body as { result?: { list?: unknown } } | null)?.result?.list;
  let id = Array.isArray(list) ? list.length : 0;
  return historyTrades<Row>(label, url, list, (row) => ({
    id: id--,
    time: row.side === 'Buy' || row.side === 'Sell' ? Number(row.time ?? NaN) : NaN,
    price: Number(row.price),
    size: Number(row.size),
    side: row.side === 'Buy' ? 'buy' : 'sell',
  })).trades;
}

/**
 * Depth found on 2026-12-29: the latest trades only, at most 60 rows for spot
 * and 1000 for linear whatever `limit` asks, as the call has no cursor or time
 * parameter.
 */
export function bybitTradeSource(label: string, category: BybitMarket): WindowTradeSource {
  return {
    label,
    window: true,
    async recent(calls, symbol) {
      const url = `https://api.bybit.com/v5/market/recent-trade?category=${category}&symbol=${encodeURIComponent(symbol)}&limit=${LIMIT}`;
      return parseBybitTradeHistory(label, url, await calls.get(url));
    },
    replyError(body, host) {
      const { retCode, retMsg } = (body ?? {}) as { retCode?: unknown; retMsg?: unknown };
      if (retCode === undefined || retCode === 0) return null;
      // 10006: too many visits.
      return new UpstreamError(label, host, retCode === 10006 ? 429 : 200, `retCode ${String(retCode)}: ${String(retMsg)}`);
    },
    unknownSymbol: (err) => err.body.startsWith('retCode 10001:'),
  };
}
