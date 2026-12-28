import type { ButtonHTMLAttributes } from 'react';
import { TRADING_TAB_LABEL, visibleTradingTabs, type TradingTab } from '../../lib/dockTabs';
import { openOrders, openPositions } from '../../lib/trading';
import { useStore } from '../../state/store';
import { useTrading } from '../../state/trading';

/** The trading tabs at the start of the dock's strip, with their counts. */
export function TradingTabs({ tabProps }: { tabProps: (t: TradingTab) => ButtonHTMLAttributes<HTMLButtonElement> }) {
  const shown = useStore((s) => s.dockShownTabs);
  const snapshot = useTrading((s) => s.snapshot);
  const counts: Partial<Record<TradingTab, number>> = snapshot
    ? { balances: 1, positions: openPositions(snapshot.positions).length, 'open-orders': openOrders(snapshot.orders).length }
    : {};
  return (
    <>
      {visibleTradingTabs(shown).map((t) => (
        <button key={t} {...tabProps(t)}>
          <span>{TRADING_TAB_LABEL[t]}</span>
          {!!counts[t] && <span className="badge">{counts[t]}</span>}
        </button>
      ))}
    </>
  );
}
