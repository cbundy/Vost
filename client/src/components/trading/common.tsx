/** What the trading tabs share: the table frame, empty lines, names, times and how an action reports. */
import { useState, type ReactNode } from 'react';
import type { OrderSide, PaperOrder } from '../../../../shared/trading.ts';
import { fmtTime } from '../../lib/format';
import { providers } from '../../lib/providers';
import { useChart } from '../../state/chartContext';
import { useStore } from '../../state/store';
import { useTrading } from '../../state/trading';

export const message = (err: unknown): string => (err instanceof Error ? err.message : String(err));

export const providerName = (id: string): string => providers.find((p) => p.id === id)?.name ?? id;

/** Changes are possible only on a live stream to a server that can save. */
export const useCanTrade = (): boolean => useTrading((s) => s.connected && s.snapshot?.writable === true);

/** Paper trading cannot reach the chart's market: a dataset, or a provider that lives only in the browser (the alerts panel's rule). */
export function useClientOnly(): boolean {
  const chartProvider = useChart((s) => s.providerId);
  const datasetActive = useChart((s) => s.activeDatasetId != null);
  return datasetActive || !providers.some((p) => !p.offline && p.id === chartProvider);
}

export const CLIENT_ONLY_NOTICE = 'Paper trading needs a server provider. Pick Binance, Coinbase or another exchange.';

export function useTimeText(): (ms: number) => string {
  const timeZone = useStore((s) => s.timeZone);
  return (ms) => fmtTime(ms / 1000, { timeZone });
}

export const sideText = (side: OrderSide) => <span className={side === 'buy' ? 'up' : 'down'}>{side === 'buy' ? 'Buy' : 'Sell'}</span>;

export const TYPE_LABEL: Record<PaperOrder['type'], string> = { market: 'Market', limit: 'Limit', stop: 'Stop', 'stop-limit': 'Stop limit' };

/** The order type, with a tag on the orders an agent placed. */
export const typeText = (order: PaperOrder) => (
  <>
    {TYPE_LABEL[order.type]}
    {order.placedBy === 'agent' && <span className="trade-sub"> Agent</span>}
  </>
);

export function Empty({ children }: { children: ReactNode }) {
  return <div className="trade-empty">{children}</div>;
}

export function TradeTable({ head, children, actions }: { head: string[]; children: ReactNode; actions?: ReactNode }) {
  return (
    <div className="trade-scroll">
      <table className="data-table trade-table">
        <thead>
          <tr>
            {head.map((h) => (
              <th key={h}>{h}</th>
            ))}
            {actions !== undefined && <th className="trade-actions">{actions}</th>}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

/** Runs one change at a time per key, so a second press cannot send it again. Failures are toasts. */
export function useBusy() {
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const run = async (key: string, what: string, action: () => Promise<void>): Promise<void> => {
    setBusy((s) => new Set(s).add(key));
    try {
      await action();
    } catch (err) {
      useStore.getState().pushToast('error', `${what}: ${message(err)}`);
    } finally {
      setBusy((s) => new Set([...s].filter((k) => k !== key)));
    }
  };
  return { isBusy: (key: string) => busy.has(key), run };
}

/** Throws the reason of an order the server refused. */
export function accepted(order: PaperOrder): void {
  if (order.status === 'rejected') throw new Error(order.rejectReason ?? 'the order was rejected');
}
