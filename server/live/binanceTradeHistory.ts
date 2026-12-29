/**
 * Binance spot and USD-M perpetuals: `aggTrades`, which pages by aggregate trade
 * id (`fromId`, ascending) and finds a moment by `startTime`/`endTime`.
 */
import { UpstreamError } from '../providers/errors.ts';
import { historyTrades, type TradeBatch, type PagedTradeSource, type TradeCalls } from './tradeSource.ts';

/** Most rows one `aggTrades` call returns. */
const LIMIT = 1000;
/** `startTime` and `endTime` together must span less than an hour. */
const HOUR_MS = 3_600_000;
/** A `before` this close to now is usually inside the latest trades, so they are asked for first. */
const RECENT_MS = 60_000;

interface Row {
  a?: unknown;
  p?: unknown;
  q?: unknown;
  T?: unknown;
  m?: unknown;
}

/** An `aggTrades` reply; `m` means the buyer was the maker, so the seller crossed the spread. */
export function parseBinanceTrades(label: string, url: string, body: unknown): ReturnType<typeof historyTrades> {
  return historyTrades<Row>(label, url, body, (row) => ({
    id: typeof row.a === 'number' ? row.a : NaN,
    time: typeof row.T === 'number' ? row.T : NaN,
    price: Number(row.p),
    size: Number(row.q),
    side: row.m ? 'sell' : 'buy',
  }));
}

/** `bases` are tried in turn: the first is used until it fails, then the next for the rest of the page. */
export function binanceTradeSource(label: string, depthMs: number, bases: string[]): PagedTradeSource {
  const unknownSymbol = (err: UpstreamError): boolean => err.status === 400 && err.body.includes('-1121');

  /** The host that last answered, kept for the page's remaining calls. */
  const working = new WeakMap<TradeCalls, number>();

  async function rows(calls: TradeCalls, symbol: string, query: string): Promise<ReturnType<typeof historyTrades>> {
    for (let i = working.get(calls) ?? 0; ; i++) {
      const url = `${bases[i]}?symbol=${encodeURIComponent(symbol)}&${query}`;
      try {
        const body = await calls.get(url);
        working.set(calls, i);
        return parseBinanceTrades(label, url, body);
      } catch (err) {
        // An answer about the symbol or a rate limit is the same on every host, and asking another would dodge the limit.
        const final = !(err instanceof UpstreamError) || unknownSymbol(err) || err.status === 429 || err.status === 418;
        if (final || i + 1 >= bases.length || calls.left() === 0) throw err;
      }
    }
  }

  const batch = ({ trades, oldest }: ReturnType<typeof historyTrades>): TradeBatch => ({ trades, upper: oldest?.id ?? 0, at: oldest?.time, done: !oldest || oldest.id === 0 });

  return {
    label,
    depthMs,
    unknownSymbol,

    async first(calls, symbol, before) {
      let latest = before >= calls.now() - RECENT_MS ? await rows(calls, symbol, `limit=${LIMIT}`) : undefined;
      /** The latest trades reach back past `before`, so nothing lies between them and it. */
      const covers = (): boolean => latest !== undefined && (!latest.oldest || latest.oldest.time < before);
      if (covers()) return batch(latest!);

      /** The first trade of the hour from `from`, as the point to page back from. */
      const anchor = async (from: number): Promise<TradeBatch | null> => {
        const [trade] = (await rows(calls, symbol, `startTime=${from}&endTime=${from + HOUR_MS - 1}&limit=1`)).trades;
        return trade ? { trades: [], upper: trade.id, at: before, done: trade.id === 0 } : null;
      };
      let from = before;
      let found = await anchor(from);
      if (found) return found;
      latest ??= await rows(calls, symbol, `limit=${LIMIT}`);
      // An hour without trades: look in the following ones, up to where the latest trades begin.
      while (!covers() && latest.oldest && from + HOUR_MS < latest.oldest.time && calls.left() > 0) {
        from += HOUR_MS;
        found = await anchor(from);
        if (found) return found;
      }
      // Nothing earlier found: page back from the latest trades. Out of calls, the next page goes on from there.
      return batch(latest);
    },

    async older(calls, symbol, upper) {
      const fromId = Math.max(0, upper - LIMIT);
      const { trades } = await rows(calls, symbol, `fromId=${fromId}&limit=${upper - fromId}`);
      // Ids can have holes, so the reply can run past `upper`.
      const below = trades.filter((trade) => trade.id < upper);
      return { trades: below, upper: below[0]?.id ?? fromId, at: below[0]?.time, done: fromId === 0 };
    },
  };
}
