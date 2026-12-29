/**
 * Past trades of a market, one bounded page at a time: the provider table, the
 * page's caps, the cursor to the next older page, a memory cache and the pause
 * after a rate limit. `GET /api/trades` is its only caller (`tradeHistoryRoute.ts`).
 */
import { NO_ORDER_FLOW, orderFlowSupport } from '../../shared/orderFlow.ts';
import { catalogEntry } from '../../shared/providerCatalog.ts';
import { encodeTradeHistory, type TradeHistoryPage } from '../../shared/tradeHistory.ts';
import { InputError, NotFoundError, UpstreamError } from '../providers/errors.ts';
import { upstreamJson, type FetchFn } from '../providers/upstream.ts';
import { binanceTradeSource } from './binanceTradeHistory.ts';
import { coinbaseTradeSource } from './coinbaseTradeHistory.ts';
import type { HistoryTrade, TradeCalls, TradeSource } from './tradeSource.ts';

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

/** By catalogue id. */
const SOURCES = new Map<string, TradeSource>([
  ['binance', binanceTradeSource('Binance', BINANCE_HISTORY_DEPTH_MS, ['https://api.binance.com/api/v3/aggTrades', 'https://data-api.binance.vision/api/v3/aggTrades'])],
  ['binance-perps', binanceTradeSource('Binance Perps', BINANCE_PERPS_HISTORY_DEPTH_MS, ['https://fapi.binance.com/fapi/v1/aggTrades'])],
  ['coinbase', coinbaseTradeSource('Coinbase', COINBASE_HISTORY_DEPTH_MS)],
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
  const info = catalogEntry(provider);
  if (!info) throw new InputError(`Unknown provider "${provider}". Use one of: ${[...SOURCES.keys()].join(', ')}.`);
  if (!orderFlowSupport(provider)) throw new NotFoundError(NO_ORDER_FLOW);
  throw new NotFoundError(`Trade history for ${info.name} is not available yet`);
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
  return {
    now: history.now,
    left: () => MAX_HISTORY_CALLS - made,
    async get(url) {
      const host = new URL(url).hostname;
      const timedOut = () => new UpstreamError(source.label, host, null, 'trade history timed out');
      const until = history.cooldowns.get(provider) ?? 0;
      if (history.now() < until) throw rateLimited(history, source.label, host, until);
      const timeoutMs = deadline - history.now();
      if (timeoutMs <= 0 || signal.aborted) throw timedOut();
      made++;
      try {
        return await upstreamJson(source.label, url, { fetch: history.fetch, signal }, { timeoutMs });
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
    },
  };
}

async function loadPage(history: TradeHistory, provider: string, source: TradeSource, symbol: string, from: Cursor | { before: number }): Promise<TradeHistoryPage> {
  const deadline = new AbortController();
  const timer = setTimeout(() => deadline.abort(), HISTORY_TIMEOUT_MS);
  const calls = pageCalls(history, provider, source, deadline.signal);
  const { before } = from;
  const horizon = history.now() - source.depthMs;
  try {
    let batch = 'id' in from ? await source.older(calls, symbol, from.id) : await source.first(calls, symbol, before);
    let at = 'id' in from ? from.at : before;
    const found: HistoryTrade[] = [];
    let reached = false;
    for (;;) {
      for (const trade of batch.trades) {
        if (trade.time < horizon) reached = true;
        else if (trade.time < before) found.push(trade);
      }
      at = batch.at ?? at;
      if (reached || batch.done || found.length >= MAX_HISTORY_TRADES || calls.left() === 0) break;
      batch = await source.older(calls, symbol, batch.upper);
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
    kept.sort((a, b) => a.time - b.time || a.id - b.id);
    return { ...encodeTradeHistory(kept), next, depthMs: source.depthMs };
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
  /** No trade of the page is later than this. */
  const end = 'at' in from ? Math.min(from.before, from.at) : from.before;
  if (end < now - source.depthMs) return { ...encodeTradeHistory([]), next: null, depthMs: source.depthMs };

  const key = JSON.stringify([provider, symbol, start]);
  const hit = history.pages.get(key);
  if (hit && now < hit.expires) return hit.page;
  let load = history.pending.get(key);
  if (!load) {
    load = loadPage(history, provider, source, symbol, from)
      .then((page) => {
        const expires = end < now - HISTORY_FRESH_MS ? Infinity : history.now() + HISTORY_NEWEST_TTL_MS;
        history.pages.delete(key);
        history.pages.set(key, { page, expires });
        if (history.pages.size > MAX_HISTORY_PAGES) history.pages.delete(history.pages.keys().next().value!);
        return page;
      })
      .finally(() => history.pending.delete(key));
    history.pending.set(key, load);
  }
  return load;
}
