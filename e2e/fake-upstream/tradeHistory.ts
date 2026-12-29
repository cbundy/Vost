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
