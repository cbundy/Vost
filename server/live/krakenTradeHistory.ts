/**
 * Kraken: `/0/public/Trades`, 1000 rows a call. Without `since` it answers the
 * latest ones; with `since` (ns, exclusive) the ones after that moment, oldest
 * first. There is no paging towards older trades, so `since` is guessed below
 * the trade to reach and corrected until the reply gets there. Failures come as
 * HTTP 200 with an `error` list.
 */
import { UpstreamError } from '../providers/errors.ts';
import { historyTrades, NO_UPPER_ID, type HistoryTrade, type PagedTradeSource, type TradeBatch, type TradeCalls } from './tradeSource.ts';

const LIMIT = 1000;
/** A `before` this close to now is usually inside the latest trades, so they are asked for first. */
const RECENT_MS = 60_000;
/** How far below the target the first guess of a symbol's `since` lies. */
const FIRST_SPAN_MS = 300_000;
/** A guess aims a reply at this many trades below the target: the rest of its 1000 is room for the pace to vary. */
const AIM = 800;

/** `[price, volume, time (s), "b"|"s", type, misc, trade_id]` */
type Row = unknown[];

/** A trades reply; the side is the taker's. `rows` counts what the exchange sent. */
export function parseKrakenTradeHistory(label: string, url: string, body: unknown): { trades: HistoryTrade[]; rows: number } {
  const result = (body as { result?: Record<string, unknown> } | null)?.result ?? {};
  const list = Object.entries(result).find(([key]) => key !== 'last')?.[1];
  const { trades } = historyTrades<Row>(label, url, list, (row) => ({
    id: typeof row[6] === 'number' ? row[6] : NaN,
    time: (row[3] === 'b' || row[3] === 's') && typeof row[2] === 'number' ? Math.floor(Math.round(row[2] * 1e6) / 1000) : NaN,
    price: Number(row[0]),
    size: Number(row[1]),
    side: row[3] === 'b' ? 'buy' : 'sell',
  }));
  return { trades, rows: (list as unknown[]).length };
}

/**
 * Depth found on 2026-12-29: `since` reaches back years, so the 24 h the server
 * serves (`depthMs`) are all there.
 */
export function krakenTradeSource(label: string, depthMs: number): PagedTradeSource {
  /** By symbol: the span that held about `AIM` trades when last seen. */
  const spans = new Map<string, number>();

  async function fetch(calls: TradeCalls, symbol: string, since?: number): Promise<ReturnType<typeof parseKrakenTradeHistory>> {
    // `since` in ns is past the safe integers, so it is written from the ms.
    const query = since === undefined ? '' : `&since=${since}000000`;
    const url = `https://api.kraken.com/0/public/Trades?pair=${encodeURIComponent(symbol)}&count=${LIMIT}${query}`;
    return parseKrakenTradeHistory(label, url, await calls.get(url));
  }

  /**
   * The trades just below `upper`, none of which is later than `at`. Trades are
   * handed on only once the replies reach `upper`: stopping short would leave a
   * hole above them. A reply that stops a little short is kept and continued
   * from; one that stops far short is dropped for a later guess. A guess that
   * lands above them all lowers `at`, which the cursor carries, so a long quiet
   * stretch is crossed even over several pages.
   */
  async function below(calls: TradeCalls, symbol: string, upper: number, at: number, latest: boolean): Promise<TradeBatch> {
    // Just under the oldest moment served, as `since` leaves its own moment out.
    const horizon = calls.now() - depthMs - 1;
    /** Just before the last trade of a reply that stopped short: from here on there are trades below `upper`. */
    let early: number | undefined;
    /** A jump from `early` landed above everything, so the replies are walked through one by one. */
    let walk = false;
    /** Replies that stopped short, each continuing the one before. */
    let held: HistoryTrade[] = [];
    let span = spans.get(symbol) ?? FIRST_SPAN_MS;
    let since = latest ? undefined : Math.max(0, horizon, at - span);
    for (;;) {
      const { trades, rows } = await fetch(calls, symbol, since);
      const first = trades[0];
      const last = trades.at(-1);
      const width = first && last ? last.time - first.time : 0;
      // Without `since` the reply ends at the newest trade, so it reaches anything.
      const reached = since === undefined || rows < LIMIT || !last || last.id >= upper - 1 || last.time > at;
      if (reached) {
        // A reply that continues another one repeats the trades of that one's last moment.
        const all = [...new Map([...held, ...trades].map((trade) => [trade.id, trade])).values()];
        const found = all.filter((trade) => trade.id < upper && trade.time <= at);
        if (width > 0) spans.set(symbol, Math.max(1, Math.ceil((width * AIM) / rows)));
        if (found.length > 0) return { trades: found, upper: found[0].id, at: found[0].time, done: false };
        if (since !== undefined) {
          // Kraken's ids start at 1.
          if (upper <= 1 || since <= horizon) return { trades: [], upper, at, done: true };
          // Nothing below `upper` is later than `since`: look further back.
          span = (at - since) * 4;
          at = since;
        }
        if (early !== undefined) {
          walk = true;
          since = early;
        } else {
          since = Math.max(0, horizon, at - span);
          spans.set(symbol, at - since);
        }
      } else {
        early = Math.max(since! + 1, last.time - 1);
        // More than another reply's worth short: jump to where this one's pace puts the target.
        const jump = !walk && at - last.time > width;
        held = jump ? [] : [...held, ...trades];
        since = jump ? Math.max(early, at - Math.floor(width * 0.9)) : early;
        spans.set(symbol, Math.max(1, at - since));
      }
      if (calls.left() === 0) return { trades: [], upper, at, done: false };
    }
  }

  return {
    label,
    depthMs,
    first: (calls, symbol, before) => below(calls, symbol, NO_UPPER_ID, before, before >= calls.now() - RECENT_MS),
    older: (calls, symbol, upper, at) => below(calls, symbol, upper, at, false),
    replyError(body, host) {
      const error = (body as { error?: unknown } | null)?.error;
      if (!Array.isArray(error) || error.length === 0) return null;
      const detail = error.join(', ');
      return new UpstreamError(label, host, /Too many requests|Rate limit exceeded/.test(detail) ? 429 : 200, detail);
    },
    unknownSymbol: (err) => err.body.includes('EQuery:Unknown asset pair'),
  };
}
