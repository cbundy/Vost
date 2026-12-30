/** Sends the order of a ladder click through the chart's confirm step, toasts and API. */
import type { TradeSettings } from '../../../../shared/trading.ts';
import type { ChartMarket } from '../chart/tradingLines';
import { CHART_ORDER_DEPS, chartOrderInput, sendChartOrder, type ChartOrderDeps } from '../trading/chartOrders';
import { ladderConfirmSettings, type LadderOrder } from './ladderOrders';

export async function placeLadderOrder(
  order: LadderOrder,
  presetUsd: number,
  market: ChartMarket,
  /** The ladder's own last trade; null before one. */
  lastPrice: number | null,
  settings: TradeSettings,
  size: string,
  deps: ChartOrderDeps = CHART_ORDER_DEPS,
): Promise<void> {
  const input = order.price > 0 ? chartOrderInput(order.side, order.type, order.price, presetUsd, market, lastPrice) : null;
  if (!input) return deps.toast('error', `Could not place the order: ${size} gives no quantity at this price.`);
  // Without a last price the click could not tell a limit from a stop: the confirm step is then forced, as for any
  // limit with no price to check it against.
  await sendChartOrder(input, ladderConfirmSettings(settings), lastPrice === null ? { ...deps, latest: async () => null } : deps);
}
