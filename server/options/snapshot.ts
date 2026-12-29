/** One options snapshot: the Deribit calls in parallel, joined, with greeks, the summary and the flow totals. */
import type { OptionsCurrency, OptionsSnapshot } from '../../shared/options.ts';
import { deribitBook, deribitDvol, deribitIndexPrice, deribitInstruments } from '../providers/deribit.ts';
import type { UpstreamContext } from '../providers/upstream.ts';
import { greeks, YEAR_MS } from '../../shared/optionsMath.ts';
import { buildFlow } from '../../shared/optionsFlow.ts';
import { summarize, type ChainOption } from './summary.ts';
import type { TradeWindow } from './tradeWindow.ts';

/** How many of the window's trades the snapshot lists. */
export const TRADE_COUNT = 100;

export async function loadOptionsSnapshot(currency: OptionsCurrency, ctx: UpstreamContext, tradeWindow: TradeWindow): Promise<OptionsSnapshot> {
  const now = Date.now();
  const [instruments, book, window, spot, dvol] = await Promise.all([
    deribitInstruments(currency, ctx),
    deribitBook(currency, ctx),
    tradeWindow.load(currency, now, ctx),
    deribitIndexPrice(currency, ctx),
    deribitDvol(currency, ctx, now),
  ]);

  // An option listed or expired between the two calls is in only one of them, and is left out.
  const markets = new Map(book.map((b) => [b.name, b]));
  const chain: ChainOption[] = instruments
    .flatMap((i) => {
      const market = markets.get(i.name);
      if (!market) return [];
      const g = greeks(i.type, market.forward, i.strike, market.markIv ?? 0, (i.expiry - now) / YEAR_MS);
      return [{ ...i, ...market, delta: g?.delta ?? null, gamma: g?.gamma ?? null }];
    })
    .sort((a, b) => a.expiry - b.expiry || a.strike - b.strike || a.type.localeCompare(b.type));

  return {
    currency,
    asOf: now,
    spot,
    expiries: [...new Set(chain.map((o) => o.expiry))],
    instruments: chain,
    summary: summarize(chain, spot, now),
    trades: window.trades.slice(-TRADE_COUNT).reverse(),
    flow: buildFlow(window.trades, window),
    dvol,
  };
}
