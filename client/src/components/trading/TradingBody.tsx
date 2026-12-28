import { NOT_WRITABLE } from '../../../../shared/trading.ts';
import type { TradingTab } from '../../lib/dockTabs';
import { providers } from '../../lib/providers';
import { useChart } from '../../state/chartContext';
import { useTrading } from '../../state/trading';
import { AlgosTab } from './AlgosTab';
import { BalancesTab } from './BalancesTab';
import { Empty } from './common';
import { FundingHistoryTab, OrderHistoryTab, TradeHistoryTab } from './HistoryTabs';
import { OpenOrdersTab } from './OpenOrdersTab';
import { PortfolioTab } from './PortfolioTab';
import { PositionsTab } from './PositionsTab';
import { TradingNotice } from './TradingNotice';

const TABS = {
  balances: BalancesTab,
  positions: PositionsTab,
  'open-orders': OpenOrdersTab,
  algos: AlgosTab,
  'trade-history': TradeHistoryTab,
  'order-history': OrderHistoryTab,
  'funding-history': FundingHistoryTab,
  portfolio: PortfolioTab,
};

/** A trading tab under the lines that say why trading is limited, if it is. */
export function TradingBody({ tab }: { tab: TradingTab }) {
  const snapshot = useTrading((s) => s.snapshot);
  const error = useTrading((s) => s.error);
  const chartProvider = useChart((s) => s.providerId);
  const datasetActive = useChart((s) => s.activeDatasetId != null);
  // The alerts panel's rule: a dataset or a provider that lives only in the browser.
  const clientOnly = datasetActive || !providers.some((p) => !p.offline && p.id === chartProvider);
  const Tab = TABS[tab];
  return (
    <>
      {error && <TradingNotice kind="error">{error}</TradingNotice>}
      {snapshot && !snapshot.writable && <TradingNotice kind="warning">{NOT_WRITABLE}</TradingNotice>}
      {clientOnly && <TradingNotice kind="info">Paper trading needs a server provider. Pick Binance, Coinbase or another exchange.</TradingNotice>}
      {snapshot ? <Tab snapshot={snapshot} /> : !error && <Empty>Loading the Paper account...</Empty>}
    </>
  );
}
