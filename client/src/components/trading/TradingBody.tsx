import type { TradingTab } from '../../lib/dockTabs';
import { useTrading } from '../../state/trading';
import { AlgosTab } from './AlgosTab';
import { BalancesTab } from './BalancesTab';
import { CLIENT_ONLY_NOTICE, Empty, useClientOnly } from './common';
import { FundingHistoryTab, OrderHistoryTab, TradeHistoryTab } from './HistoryTabs';
import { OpenOrdersTab } from './OpenOrdersTab';
import { PortfolioTab } from './PortfolioTab';
import { PositionsTab } from './PositionsTab';
import { TradingNotice } from './TradingNotice';
import { useTradingNotices } from './useTradingNotices';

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
  const notices = useTradingNotices();
  const clientOnly = useClientOnly();
  const Tab = TABS[tab];
  return (
    <>
      {notices}
      {clientOnly && <TradingNotice kind="info">{CLIENT_ONLY_NOTICE}</TradingNotice>}
      {snapshot ? <Tab snapshot={snapshot} /> : !error && <Empty>Loading the Paper account...</Empty>}
    </>
  );
}
