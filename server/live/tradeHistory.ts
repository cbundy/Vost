/**
 * Past trades of a market, one bounded page at a time: the provider table, the
 * page's caps, the cursor to the next older page, a memory cache and the pause
 * after a rate limit. `GET /api/trades` is its only caller (`tradeHistoryRoute.ts`).
 */
import { NO_ORDER_FLOW } from '../../shared/orderFlow.ts';
import { catalogEntry } from '../../shared/providerCatalog.ts';
import { encodeTradeHistory, type TradeHistoryPage } from '../../shared/tradeHistory.ts';
import { InputError, NotFoundError, UpstreamError } from '../providers/errors.ts';
import { upstreamJson, type FetchFn, type RequestInitLite } from '../providers/upstream.ts';
import { binanceTradeSource } from './binanceTradeHistory.ts';
import { bybitTradeSource } from './bybitTradeHistory.ts';
import { coinbaseTradeSource } from './coinbaseTradeHistory.ts';
import { gateTradeSource } from './gateTradeHistory.ts';
import { hyperliquidTradeSource } from './hyperliquidTradeHistory.ts';
import { krakenTradeSource } from './krakenTradeHistory.ts';
import { mexcTradeSource } from './mexcTradeHistory.ts';
import { okxTradeSource } from './okxTradeHistory.ts';
import type { HistoryTrade, PagedTradeSource, TradeCalls, TradeSource, WindowTradeSource } from './tradeSource.ts';

/** Most trades one page holds. */
export const MAX_HISTORY_TRADES = 5000;
/** Most exchange calls one page makes. */
export const MAX_HISTORY_CALLS = 6;
/** Time one page may take, all its calls together. */
export const HISTORY_TIMEOUT_MS = 10_000;
/** A page whose window ends longer ago than this cannot change any more. */
export const HISTORY_FRESH_MS = 60_000;
/** How long a newer page is served from memory. */
export const HISTORY_NEWEST_TTL_MS = 3000;
/** Pages kept in memory: the oldest goes first. */
export const MAX_HISTORY_PAGES = 200;
/** After a rate limit, how long an exchange is left alone. */
export const HISTORY_COOLDOWN_MS = 30_000;

export const BINANCE_HISTORY_DEPTH_MS = 24 * 3_600_000;
export const BINANCE_PERPS_HISTORY_DEPTH_MS = 24 * 3_600_000;
export const COINBASE_HISTORY_DEPTH_MS = 24 * 3_600_000;
export const OKX_HISTORY_DEPTH_MS = 24 * 3_600_000;
export const OKX_PERPS_HISTORY_DEPTH_MS = 24 * 3_600_000;
export const KRAKEN_HISTORY_DEPTH_MS = 24 * 3_600_000;
export const GATE_HISTORY_DEPTH_MS = 24 * 3_600_000;
export const MEXC_HISTORY_DEPTH_MS = 24 * 3_600_000;

/** By catalogue id. */
const SOURCES = new Map<string, TradeSource>([
  ['binance', binanceTradeSource('Binance', BINANCE_HISTORY_DEPTH_MS, ['https://api.binance.com/api/v3/aggTrades', 'https://data-api.binance.vision/api/v3/aggTrades'])],
  ['binance-perps', binanceTradeSource('Binance Perps', BINANCE_PERPS_HISTORY_DEPTH_MS, ['https://fapi.binance.com/fapi/v1/aggTrades'])],
  ['coinbase', coinbaseTradeSource('Coinbase', COINBASE_HISTORY_DEPTH_MS)],
  ['bybit', bybitTradeSource('Bybit', 'spot')],
  ['bybit-perps', bybitTradeSource('Bybit Perps', 'linear')],
  ['okx', okxTradeSource('OKX', 'SPOT', OKX_HISTORY_DEPTH_MS)],
  ['okx-perps', okxTradeSource('OKX Perps', 'SWAP', OKX_PERPS_HISTORY_DEPTH_MS)],
  ['kraken', krakenTradeSource('Kraken', KRAKEN_HISTORY_DEPTH_MS)],
  ['gate', gateTradeSource('Gate', GATE_HISTORY_DEPTH_MS)],
  ['mexc', mexcTradeSource('MEXC', MEXC_HISTORY_DEPTH_MS)],
  ['hyperliquid-perps', hyperliquidTradeSource('Hyperliquid Perps', 'perps')],
  ['hyperliquid-spot', hyperliquidTradeSource('Hyperliquid Spot', 'spot')],
]);

/** Where a page starts: the trades before a moment, or those a previous page's `next` points to. */
export type TradeHistoryStart = { before: number } | { cursor: string };

interface Cursor {
  /** The page holds trades with an id below this one. */
  id: number;
  /** The first page's `before`: still applied, as paging may not have walked back to it yet. */
  before: number;
  /** Time of the trade at `id`, or `before`. */
  at: number;
}

function encodeCursor({ id, before, at }: Cursor): string {
  return Buffer.from(`${id}.${before}.${at}`).toString('base64url');
}

function decodeCursor(raw: string): Cursor {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(Buffer.from(raw, 'base64url').toString());
  const [id, before, at] = m ? m.slice(1).map(Number) : [];
  if (!m || ![id, before, at].every(Number.isSafeInteger)) throw new InputError('cursor is not one this server made');
  return { id, before, at };
}

export interface TradeHistoryOptions {
  fetch?: FetchFn;
  /** Clock in ms; defaults to `Date.now`. */
  now?: () => number;
  log?: (line: string) => void;
}

/** The server's one trade history: its cache and cool-downs. */
export interface TradeHistory {
  fetch?: FetchFn;
  now: () => number;
  log: (line: string) => void;
  pages: Map<string, { page: TradeHistoryPage; expires: number }>;
  pending: Map<string, Promise<TradeHistoryPage>>;
  /** By provider id: no calls until this time. */
  cooldowns: Map<string, number>;
}

export function createTradeHistory(options: TradeHistoryOptions = {}): TradeHistory {
  return {
    fetch: options.fetch,
    now: options.now ?? (() => Date.now()),
    log: options.log ?? ((line) => console.warn(line)),
    pages: new Map(),
    pending: new Map(),
    cooldowns: new Map(),
  };
}

function sourceOf(provider: string): TradeSource {
  const source = SOURCES.get(provider);
  if (source) return source;
  if (!catalogEntry(provider)) throw new InputError(`Unknown provider "${provider}". Use one of: ${[...SOURCES.keys()].join(', ')}.`);
  // Every provider with order flow has a source.
  throw new NotFoundError(NO_ORDER_FLOW);
}

function rateLimited(history: TradeHistory, label: string, host: string, until: number): UpstreamError {
  const seconds = Math.max(1, Math.ceil((until - history.now()) / 1000));
  const message = `${label} is rate limiting trade history; retry in ${seconds} s`;
  return new UpstreamError(label, host, 429, 'rate limited', message);
}

/** The calls of one page, sharing its deadline. */
function pageCalls(history: TradeHistory, provider: string, source: TradeSource, signal: AbortSignal): TradeCalls {
  const deadline = history.now() + HISTORY_TIMEOUT_MS;
  let made = 0;
  /** One piece of work at the exchange: refused while it cools down, bounded by the deadline, and pausing it when limited. */
  async function guarded<T>(url: string, work: (timeoutMs: number) => Promise<T>): Promise<T> {
    const host = new URL(url).hostname;
    const timedOut = () => new UpstreamError(source.label, host, null, 'trade history timed out');
    const until = history.cooldowns.get(provider) ?? 0;
    if (history.now() < until) throw rateLimited(history, source.label, host, until);
    const timeoutMs = deadline - history.now();
    if (timeoutMs <= 0 || signal.aborted) throw timedOut();
    try {
      return await work(timeoutMs);
    } catch (err) {
      if (signal.aborted || history.now() >= deadline) throw timedOut();
      if (!(err instanceof UpstreamError) || (err.status !== 429 && err.status !== 418)) throw err;
      // Calls already on their way when the first one was limited neither log nor lengthen the pause.
      let pause = history.cooldowns.get(provider) ?? 0;
      if (history.now() >= pause) {
        pause = history.now() + HISTORY_COOLDOWN_MS;
        history.cooldowns.set(provider, pause);
        history.log(`[trades] ${source.label} is rate limiting (HTTP ${err.status}); no trade history calls for ${HISTORY_COOLDOWN_MS / 1000} s`);
      }
      throw rateLimited(history, source.label, host, pause);
    }
  }

  const call = (url: string, init: RequestInitLite): Promise<unknown> =>
    guarded(url, async (timeoutMs) => {
      made++;
      const body = await upstreamJson(source.label, url, { fetch: history.fetch, signal }, { ...init, timeoutMs });
      const failed = source.replyError?.(body, new URL(url).hostname);
      if (failed) throw failed;
      return body;
    });

  return {
    now: history.now,
    left: () => MAX_HISTORY_CALLS - made,
    timeLeft: () => deadline - history.now(),
    get: (url) => call(url, {}),
    post: (url, body) => call(url, { method: 'POST', body }),
    bounded: (url, work) =>
      guarded(url, () => {
        // The work may join a load someone else started, which this page's signal does not end.
        const aborted = new Promise<never>((_resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }));
        return Promise.race([work({ fetch: history.fetch, signal }), aborted]);
      }),
  };
}

/** Oldest first, as a page lists its trades. */
const byTime = (a: HistoryTrade, b: HistoryTrade): number => a.time - b.time || a.id - b.id;

/** The part of the latest trades before `before`. */
async function windowPage(history: TradeHistory, source: WindowTradeSource, calls: TradeCalls, symbol: string, before: number): Promise<TradeHistoryPage> {
  const recent = await source.recent(calls, symbol);
  const depthMs = recent.length ? Math.max(0, history.now() - Math.min(...recent.map((trade) => trade.time))) : 0;
  const kept = recent.filter((trade) => trade.time < before).sort(byTime);
  return { ...encodeTradeHistory(kept), next: null, depthMs };
}

async function pagedPage(history: TradeHistory, source: PagedTradeSource, calls: TradeCalls, symbol: string, from: Cursor | { before: number }): Promise<TradeHistoryPage> {
  const { before } = from;
  const horizon = history.now() - source.depthMs;
  let at = 'id' in from ? from.at : before;
  let batch = 'id' in from ? await source.older(calls, symbol, from.id, at) : await source.first(calls, symbol, before);
  const found: HistoryTrade[] = [];
  let reached = false;
  for (;;) {
    for (const trade of batch.trades) {
      if (trade.time < horizon) reached = true;
      else if (trade.time < before) found.push(trade);
    }
    at = batch.at ?? at;
    if (reached || batch.done || batch.endPage || found.length >= MAX_HISTORY_TRADES || calls.left() === 0) break;
    batch = await source.older(calls, symbol, batch.upper, at);
  }

  found.sort((a, b) => b.id - a.id);
  const trimmed = found.length > MAX_HISTORY_TRADES;
  const kept = found.slice(0, MAX_HISTORY_TRADES);
  const oldest = kept.at(-1);
  const next = trimmed
    ? encodeCursor({ id: oldest!.id, before, at: oldest!.time })
    : reached || batch.done
      ? null
      : encodeCursor({ id: batch.upper, before, at });
  kept.sort(byTime);
  return { ...encodeTradeHistory(kept), next, depthMs: source.depthMs };
}

async function loadPage(history: TradeHistory, provider: string, source: TradeSource, symbol: string, from: Cursor | { before: number }): Promise<TradeHistoryPage> {
  const deadline = new AbortController();
  const timer = setTimeout(() => deadline.abort(), HISTORY_TIMEOUT_MS);
  const calls = pageCalls(history, provider, source, deadline.signal);
  try {
    return source.window ? await windowPage(history, source, calls, symbol, from.before) : await pagedPage(history, source, calls, symbol, from);
  } catch (err) {
    if (err instanceof UpstreamError && source.unknownSymbol(err)) throw new NotFoundError(`${source.label} has no market "${symbol}"`);
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * One page of the market's past trades. `symbol` is the trimmed, upper-cased
 * symbol as the provider's REST API spells it. Concurrent identical misses share
 * one load, which no single request can abort; a failure is not cached.
 */
export async function loadTradeHistory(history: TradeHistory, provider: string, symbol: string, start: TradeHistoryStart): Promise<TradeHistoryPage> {
  const source = sourceOf(provider);
  const now = history.now();
  const from = 'cursor' in start ? decodeCursor(start.cursor) : { before: Math.min(start.before, now) };
  from.before = Math.min(from.before, now);
  // A source with the latest trades only never hands out a cursor.
  if (source.window && 'id' in from) throw new InputError('cursor is not one this server made');
  /** No trade of the page is later than this. */
  const end = 'at' in from ? Math.min(from.before, from.at) : from.before;
  if (!source.window && end < now - source.depthMs) return { ...encodeTradeHistory([]), next: null, depthMs: source.depthMs };

  const key = JSON.stringify([provider, symbol, start]);
  const hit = history.pages.get(key);
  if (hit && now < hit.expires) return hit.page;
  let load = history.pending.get(key);
  if (!load) {
    load = loadPage(history, provider, source, symbol, from)
      .then((page) => {
        // What the latest trades hold depends on when they were asked for, however old the window.
        const expires = !source.window && end < now - HISTORY_FRESH_MS ? Infinity : history.now() + HISTORY_NEWEST_TTL_MS;
        history.pages.delete(key);
        // A page that got nowhere is not kept: asking for its `next` has to try again.
        if ('cursor' in start && page.next === start.cursor) return page;
        history.pages.set(key, { page, expires });
        if (history.pages.size > MAX_HISTORY_PAGES) history.pages.delete(history.pages.keys().next().value!);
        return page;
      })
      .finally(() => history.pending.delete(key));
    history.pending.set(key, load);
  }
  return load;
}
