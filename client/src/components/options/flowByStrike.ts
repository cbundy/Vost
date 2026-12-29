/** Flow by Strike: the net premium of the last 24 hours at each strike, and where its bars go. */
import type { OptionsFlow } from '../../../../shared/options.ts';
import { compactMoney } from '../../lib/options';
import { strikeNetBars, type BarSide, type StrikeBar } from './gexProfile';

/** The legend note of both flow studies while there is nothing traded to draw. */
export const AWAITING_FLOW = 'Options flow: awaiting Deribit trade data';

export interface FlowBar extends StrikeBar {
  /** The row whose colour its sign picks. */
  row: 'bullish' | 'bearish';
  /** Written beside the top bar. */
  label: string;
}

/** Bullish minus bearish premium per strike, over every contract (all expiries, calls and puts), ascending. */
export function flowRows(flow: OptionsFlow): Array<{ strike: number; net: number }> {
  const nets = new Map<number, number>();
  for (const { strike, all } of flow.contracts) nets.set(strike, (nets.get(strike) ?? 0) + all.bullish - all.bearish);
  // To the cent: a strike whose sides balance must not keep a rounding remainder, and with it a bar.
  return [...nets].map(([strike, net]) => ({ strike, net: Math.round(net * 100) / 100 || 0 })).sort((a, b) => a.strike - b.strike);
}

export function flowBars(flow: OptionsFlow, paneWidth: number, priceToY: (price: number) => number | null, side: BarSide): FlowBar[] {
  return strikeNetBars(flowRows(flow), paneWidth, priceToY, side).map((bar) => ({ ...bar, row: bar.net > 0 ? 'bullish' : 'bearish', label: compactMoney(bar.net) }));
}
