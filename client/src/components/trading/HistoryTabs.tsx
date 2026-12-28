import type { PaperOrder, TradingSnapshot } from '../../../../shared/trading.ts';
import { fmtAmount, fmtPnl, fmtSize, orderHistory, pnlClass, tradeHistory } from '../../lib/trading';
import { Empty, providerName, sideText, TradeTable, TYPE_LABEL, useTimeText } from './common';

export function TradeHistoryTab({ snapshot }: { snapshot: TradingSnapshot }) {
  const time = useTimeText();
  const fills = tradeHistory(snapshot.fills);
  if (fills.length === 0) return <Empty>No trades yet.</Empty>;
  return (
    <TradeTable head={['Time', 'Symbol', 'Side', 'Size', 'Price', 'Value', 'Fee', 'Realized PnL']}>
      {fills.map((f) => (
        <tr key={f.id} data-testid="fill-row">
          <td>{time(f.time)}</td>
          <td>
            {f.symbol} <span className="trade-sub">{providerName(f.provider)}</span>
          </td>
          <td>{sideText(f.side)}</td>
          <td>{fmtSize(f.quantity)}</td>
          <td>{fmtSize(f.price)}</td>
          <td>{fmtAmount(f.value)}</td>
          <td>{fmtAmount(f.fee)}</td>
          <td className={pnlClass(f.realizedPnl)}>{fmtPnl(f.realizedPnl)}</td>
        </tr>
      ))}
    </TradeTable>
  );
}

const STATUS_LABEL: Record<PaperOrder['status'], string> = { open: 'Open', filled: 'Filled', cancelled: 'Cancelled', rejected: 'Rejected' };

export function OrderHistoryTab({ snapshot }: { snapshot: TradingSnapshot }) {
  const time = useTimeText();
  const orders = orderHistory(snapshot.orders);
  if (orders.length === 0) return <Empty>No past orders.</Empty>;
  return (
    <TradeTable head={['Time', 'Symbol', 'Side', 'Type', 'Size', 'Price', 'Status', 'Reason']}>
      {orders.map((o) => {
        const price = o.fillPrice ?? o.price ?? o.stopPrice;
        return (
          <tr key={o.id} data-testid="past-order-row">
            <td>{time(o.updatedAt)}</td>
            <td>
              {o.symbol} <span className="trade-sub">{providerName(o.provider)}</span>
            </td>
            <td>{sideText(o.side)}</td>
            <td>{TYPE_LABEL[o.type]}</td>
            <td>{fmtSize(o.quantity)}</td>
            <td>{price === undefined ? '-' : fmtSize(price)}</td>
            <td>{STATUS_LABEL[o.status]}</td>
            <td className="trade-reason">{o.rejectReason ?? ''}</td>
          </tr>
        );
      })}
    </TradeTable>
  );
}

export function FundingHistoryTab() {
  return <Empty>Paper has no funding payments.</Empty>;
}
