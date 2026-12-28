/** One options snapshot: the five Deribit calls in parallel, joined, with greeks and the summary. */
import type { OptionsCurrency, OptionsSnapshot } from '../../shared/options.ts';
import { deribitBook, deribitDvol, deribitIndexPrice, deribitInstruments, deribitTrades } from '../providers/deribit.ts';
import type { UpstreamContext } from '../providers/upstream.ts';
import { greeks } from './blackScholes.ts';
import { summarize, type ChainOption } from './summary.ts';

/** ACT/365. */
const YEAR_MS = 365 * 86_400_000;

export async function loadOptionsSnapshot(currency: OptionsCurrency, ctx: UpstreamContext): Promise<OptionsSnapshot> {
  const now = Date.now();
  const [instruments, book, trades, spot, dvol] = await Promise.all([
    deribitInstruments(currency, ctx),
    deribitBook(currency, ctx),
    deribitTrades(currency, ctx),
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
    instruments: chain.map(({ forward: _forward, contractSize: _contractSize, ...instrument }) => instrument),
    summary: summarize(chain, spot, now),
    trades,
    dvol,
  };
}
