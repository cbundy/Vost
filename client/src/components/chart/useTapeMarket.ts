import { orderFlowSupport } from '../../../../shared/orderFlow.ts';
import { marketOf } from '../../state/chart';
import { useChart } from '../../state/chartContext';
import { useStore } from '../../state/store';

/** The market the chart shows, and whether it has the trades Tape draws. */
export function useTapeMarket(): { providerId: string; symbol: string; supported: boolean } {
  const providerId = useChart((s) => s.providerId);
  const symbol = useChart((s) => s.symbol);
  const timeframe = useChart((s) => s.timeframe);
  const activeDatasetId = useChart((s) => s.activeDatasetId);
  const datasets = useStore((s) => s.datasets);
  const market = marketOf({ providerId, symbol, timeframe, activeDatasetId }, datasets);
  return { providerId: market.providerId, symbol: market.symbol, supported: orderFlowSupport(market.providerId) };
}
