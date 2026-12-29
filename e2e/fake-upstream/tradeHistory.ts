/**
 * Past trades in the exchanges' own formats, worked out from the trade id alone,
 * so every run and every page sees the same history: four trades a second, ids
 * in order, three of them in one millisecond and the fourth half a second later,
 * buys and sells both.
 */
import type { RestReply } from './rest.ts';

const HOUR_MS = 3_600_000;
const PER_SECOND = 4;

export const tradeTime = (id: number): number => Math.floor(id / PER_SECOND) * 1000 + (id % PER_SECOND === PER_SECOND - 1 ? 500 : 0);
/** Whether the trade's buyer was the maker, so it was a sell. */
export const tradeIsSell = (id: number): boolean => id % 3 === 0;
const price = (id: number): string => (100 + (id % 50) / 100).toFixed(2);
const size = (id: number): string => ((1 + (id % 7)) / 1000).toFixed(8);

/** The newest trade at or before `ms`. */
export function lastTradeId(ms: number): number {
  let id = Math.floor(ms / 1000) * PER_SECOND + PER_SECOND - 1;
  while (tradeTime(id) > ms) id--;
  return id;
}

const range = (from: number, to: number): number[] => Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i);
const param = (url: URL, name: string): number | undefined => (url.searchParams.has(name) ? Number(url.searchParams.get(name)) : undefined);

/** `/api/v3/aggTrades` and `/fapi/v1/aggTrades`: ascending, at most 1000. */
export function binanceAggTrades(url: URL, nowSec: number, known: boolean): RestReply {
  if (!known) return { status: 400, body: { code: -1121, msg: 'Invalid symbol.' } };
  const limit = Math.min(param(url, 'limit') ?? 500, 1000);
  const fromId = param(url, 'fromId');
  const start = param(url, 'startTime');
  const end = param(url, 'endTime');
  if (start !== undefined && end !== undefined && end - start >= HOUR_MS) return { status: 400, body: { code: -1127, msg: 'More than 1 hours between startTime and endTime.' } };
  const latest = lastTradeId(nowSec * 1000);
  const first = fromId ?? (start === undefined ? latest - limit + 1 : lastTradeId(start - 1) + 1);
  const last = Math.min(first + limit - 1, latest, end === undefined ? latest : lastTradeId(end));
  return { body: range(first, last).map((id) => ({ a: id, p: price(id), q: size(id), f: id, l: id, T: tradeTime(id), m: tradeIsSell(id), M: true })) };
}

/** `/products/<id>/trades`: newest first, `after=<trade_id>` for older ones. `side` is the maker's. */
export function coinbaseTrades(url: URL, nowSec: number, known: boolean): RestReply {
  if (!known) return { status: 404, body: { message: 'NotFound' } };
  const limit = Math.min(param(url, 'limit') ?? 1000, 1000);
  const last = Math.min(lastTradeId(nowSec * 1000), (param(url, 'after') ?? Infinity) - 1);
  return {
    body: range(Math.max(1, last - limit + 1), last)
      .reverse()
      .map((id) => ({ trade_id: id, side: tradeIsSell(id) ? 'buy' : 'sell', size: size(id), price: price(id), time: new Date(tradeTime(id)).toISOString() })),
  };
}

/** `/v5/market/recent-trade`: the latest trades only, newest first, at most 60 for spot and 1000 for linear. */
export function bybitRecentTrades(url: URL, nowSec: number, known: boolean): RestReply {
  if (!known) return { body: { retCode: 10001, retMsg: 'params error: symbol invalid', result: { category: '', list: [] } } };
  const category = url.searchParams.get('category');
  const limit = Math.min(param(url, 'limit') ?? 500, category === 'spot' ? 60 : 1000);
  const last = lastTradeId(nowSec * 1000);
  const list = range(last - limit + 1, last)
    .reverse()
    .map((id) => ({ execId: String(id), symbol: url.searchParams.get('symbol'), price: price(id), size: size(id), side: tradeIsSell(id) ? 'Sell' : 'Buy', time: String(tradeTime(id)) }));
  return { body: { retCode: 0, retMsg: 'OK', result: { category, list } } };
}

/** `/api/v5/market/history-trades`: newest first, at most 100; `type=2` takes a time in `after`, the default a trade id. A swap's `sz` counts contracts. */
export function okxHistoryTrades(url: URL, nowSec: number, known: boolean): RestReply {
  if (!known) return { body: { code: '51001', data: [], msg: "Instrument ID doesn't exist." } };
  const instId = url.searchParams.get('instId')!;
  const after = param(url, 'after');
  const below = after === undefined ? Infinity : url.searchParams.get('type') === '2' ? lastTradeId(after - 1) + 1 : after;
  const last = Math.min(lastTradeId(nowSec * 1000), below - 1);
  const limit = Math.min(param(url, 'limit') ?? 100, 100);
  return {
    body: {
      code: '0',
      msg: '',
      data: range(last - limit + 1, last)
        .reverse()
        .map((id) => ({ instId, tradeId: String(id), px: price(id), sz: instId.endsWith('-SWAP') ? String(1 + (id % 7)) : size(id), side: tradeIsSell(id) ? 'sell' : 'buy', ts: String(tradeTime(id)) })),
    },
  };
}

/** `/0/public/Trades`: ascending rows, at most 1000; the latest ones, or those after `since` (ns, exclusive). */
export function krakenTrades(url: URL, nowSec: number, known: boolean): RestReply {
  if (!known) return { body: { error: ['EQuery:Unknown asset pair'] } };
  const pair = url.searchParams.get('pair')!;
  const count = Math.min(param(url, 'count') ?? 1000, 1000);
  const since = param(url, 'since');
  const latest = lastTradeId(nowSec * 1000);
  const first = since === undefined ? latest - count + 1 : lastTradeId(since / 1e6) + 1;
  const ids = range(first, Math.min(first + count - 1, latest));
  const last = ids.length ? `${tradeTime(ids.at(-1)!)}000000` : String(since ?? 0);
  return { body: { error: [], result: { [pair]: ids.map((id) => [price(id), size(id), tradeTime(id) / 1000, tradeIsSell(id) ? 's' : 'b', 'm', '', id]), last } } };
}

/** `/api/v4/spot/trades`: newest first, at most 1000, within `from`..`to` (s) or below `last_id` with `reverse`. */
export function gateTrades(url: URL, nowSec: number, known: boolean): RestReply {
  if (!known) return { status: 400, body: { label: 'INVALID_CURRENCY_PAIR', message: 'Invalid currency pair' } };
  const pair = url.searchParams.get('currency_pair');
  const limit = Math.min(param(url, 'limit') ?? 100, 1000);
  const lastId = url.searchParams.get('reverse') === 'true' ? param(url, 'last_id') : undefined;
  const from = param(url, 'from');
  const to = param(url, 'to');
  const last = Math.min(lastTradeId(nowSec * 1000), lastId === undefined ? Infinity : lastId - 1, to === undefined ? Infinity : lastTradeId(to * 1000 + 999));
  const first = Math.max(last - limit + 1, from === undefined ? 0 : lastTradeId(from * 1000 - 1) + 1);
  return {
    body: range(first, last)
      .reverse()
      .map((id) => ({ id: String(id), create_time: String(Math.floor(tradeTime(id) / 1000)), create_time_ms: `${tradeTime(id)}.000000`, currency_pair: pair, side: tradeIsSell(id) ? 'sell' : 'buy', amount: size(id), price: price(id) })),
  };
}

/** `/api/v3/aggTrades` of MEXC: a window under an hour, by whole seconds, its newest 1000 trades first; no ids. */
export function mexcAggTrades(url: URL, nowSec: number, known: boolean): RestReply {
  if (!known) return { status: 400, body: { code: -1121, msg: 'Invalid symbol.' } };
  const start = param(url, 'startTime');
  const end = param(url, 'endTime');
  if (start === undefined || end === undefined) return { status: 400, body: { code: -1128, msg: 'startTime and endTime are both required.' } };
  if (end - start >= HOUR_MS) return { status: 400, body: { code: -1127, msg: 'More than 1 hours between startTime and endTime.' } };
  const limit = Math.min(param(url, 'limit') ?? 500, 1000);
  const last = lastTradeId(Math.min(nowSec * 1000, Math.floor(end / 1000) * 1000 + 999));
  const first = Math.max(last - limit + 1, lastTradeId(Math.floor(start / 1000) * 1000 - 1) + 1);
  return {
    body: range(first, last)
      .reverse()
      .map((id) => ({ a: null, f: null, l: null, p: price(id), q: size(id), T: Math.floor(tradeTime(id) / 1000) * 1000, m: tradeIsSell(id), M: true })),
  };
}

/** `POST /info` `recentTrades`: the latest 10. */
export function hyperliquidRecentTrades(coin: string, nowSec: number): unknown[] {
  const last = lastTradeId(nowSec * 1000);
  return range(last - 9, last)
    .reverse()
    .map((id) => ({ coin, side: tradeIsSell(id) ? 'A' : 'B', px: price(id), sz: size(id), time: tradeTime(id), tid: id }));
}
