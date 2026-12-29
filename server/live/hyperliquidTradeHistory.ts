/**
 * Hyperliquid perps and spot: `POST /info` `recentTrades` for the resolved coin.
 * There is no public call for older trades.
 */
import { HYPERLIQUID_INFO_URL, liveSymbols, resolveMarket, type HyperliquidKind } from '../providers/hyperliquid.ts';
import { historyTrades, type HistoryTrade, type WindowTradeSource } from './tradeSource.ts';

interface Row {
  side?: unknown;
  px?: unknown;
  sz?: unknown;
  time?: unknown;
  tid?: unknown;
}

/** A `recentTrades` reply; `side` is the aggressor's, B (bid) a buy and A (ask) a sell. `tid` does not grow with time. */
export function parseHyperliquidTradeHistory(label: string, url: string, body: unknown): HistoryTrade[] {
  return historyTrades<Row>(label, url, body, (row) => ({
    id: typeof row.tid === 'number' ? row.tid : NaN,
    time: (row.side === 'B' || row.side === 'A') && typeof row.time === 'number' ? row.time : NaN,
    price: Number(row.px),
    size: Number(row.sz),
    side: row.side === 'B' ? 'buy' : 'sell',
  })).trades;
}

/**
 * Depth found on 2026-12-29: the latest 10 trades only, as `recentTrades` takes
 * no parameter but the coin.
 */
export function hyperliquidTradeSource(label: string, kind: HyperliquidKind): WindowTradeSource {
  return {
    label,
    window: true,
    async recent(calls, symbol) {
      const { coin } = await calls.bounded(HYPERLIQUID_INFO_URL, (ctx) => resolveMarket(kind, symbol, ctx, liveSymbols));
      return parseHyperliquidTradeHistory(label, HYPERLIQUID_INFO_URL, await calls.post(HYPERLIQUID_INFO_URL, { type: 'recentTrades', coin }));
    },
    // The resolver answers for an unknown coin before any trades call.
    unknownSymbol: () => false,
  };
}
