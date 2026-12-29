/**
 * Coinbase Exchange: `/products/<id>/trades`, newest first, where `after=<id>`
 * pages to older trades. It has no way to jump to a moment, so a page before a
 * past one walks back to it from the newest trade.
 */
import { historyTrades, type TradeBatch, type PagedTradeSource, type TradeCalls } from './tradeSource.ts';

const LIMIT = 1000;

interface Row {
  trade_id?: unknown;
  side?: unknown;
  size?: unknown;
  price?: unknown;
  time?: unknown;
}

/** A trades reply; `side` is the resting (maker) order's, so the aggressor is the other one. */
export function parseCoinbaseTrades(label: string, url: string, body: unknown): ReturnType<typeof historyTrades> {
  return historyTrades<Row>(label, url, body, (row) => ({
    id: typeof row.trade_id === 'number' ? row.trade_id : NaN,
    time: row.side === 'buy' || row.side === 'sell' ? Date.parse(String(row.time)) : NaN,
    price: Number(row.price),
    size: Number(row.size),
    side: row.side === 'buy' ? 'sell' : 'buy',
  }));
}

export function coinbaseTradeSource(label: string, depthMs: number): PagedTradeSource {
  async function page(calls: TradeCalls, symbol: string, upper?: number): Promise<TradeBatch> {
    const url = `https://api.exchange.coinbase.com/products/${encodeURIComponent(symbol)}/trades?limit=${LIMIT}${upper === undefined ? '' : `&after=${upper}`}`;
    const { trades, oldest } = parseCoinbaseTrades(label, url, await calls.get(url));
    // Trade ids start at 1.
    return { trades, upper: oldest?.id ?? 0, at: oldest?.time, done: !oldest || oldest.id <= 1 };
  }
  return {
    label,
    depthMs,
    first: (calls, symbol) => page(calls, symbol),
    older: page,
    unknownSymbol: (err) => err.status === 404,
  };
}
