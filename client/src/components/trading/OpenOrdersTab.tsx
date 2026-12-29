import { useState } from 'react';
import type { PaperOrder, PaperOrderEdit, TradeSettings, TradingSnapshot } from '../../../../shared/trading.ts';
import { cancelAllOrders, cancelOrder, editOrder, fmtSize, latestPrice, openOrders } from '../../lib/trading';
import { useStore } from '../../state/store';
import { Empty, message, providerName, sideText, TradeTable, TYPE_LABEL, typeText, useBusy, useCanTrade, useTimeText } from './common';
import { confirmOrder, confirmTrade } from './confirmTrade';

type Field = 'price' | 'stopPrice' | 'quantity';

const FIELD_LABEL: Record<Field, string> = { price: 'price', stopPrice: 'stop price', quantity: 'size' };

const describe = (o: PaperOrder): string => `${TYPE_LABEL[o.type].toLowerCase()} ${o.side} of ${fmtSize(o.quantity)} ${o.symbol}`;

/** A number that turns into an input when clicked: Enter saves, Escape or leaving drops the edit. */
function EditableValue({ value, label, disabled, onSave }: { value: number; label: string; disabled: boolean; onSave: (next: number) => void }) {
  const [text, setText] = useState<string | null>(null);
  if (text === null || disabled) {
    return (
      <button className="trade-edit" title={`Edit ${label}`} aria-label={`Edit ${label} ${fmtSize(value)}`} disabled={disabled} onClick={() => setText(String(value))}>
        {fmtSize(value)}
      </button>
    );
  }
  return (
    <input
      className="trade-input"
      type="number"
      step="any"
      aria-label={label}
      autoFocus
      value={text}
      onFocus={(e) => e.target.select()}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => setText(null)}
      onKeyDown={(e) => {
        if (e.key !== 'Enter' && e.key !== 'Escape') return;
        e.preventDefault();
        e.stopPropagation();
        setText(null);
        if (e.key === 'Enter' && Number(text) !== value) onSave(Number(text));
      }}
    />
  );
}

function OrderRow({ order, settings, canTrade }: { order: PaperOrder; settings: TradeSettings; canTrade: boolean }) {
  const { isBusy, run } = useBusy();
  const [error, setError] = useState<string | null>(null);
  const time = useTimeText();
  const busy = isBusy('row');
  const disabled = !canTrade || busy;

  const save = async (field: Field, next: number) => {
    setError(null);
    const question = { title: 'Change order?', text: `Change the ${FIELD_LABEL[field]} of the ${describe(order)} to ${fmtSize(next)}.`, confirmLabel: 'Change order' };
    await run('row', 'Could not change the order', async () => {
      const changed = { ...order, [field]: next };
      // A stop-limit that already triggered is a resting limit, as the server sees it.
      const type = order.type === 'stop-limit' && order.triggeredAt !== undefined ? 'limit' : order.type;
      const last = type === 'limit' ? await latestPrice(order.provider, order.symbol) : null;
      const answer = await confirmOrder('edit', settings, question, { side: order.side, type, price: changed.price, stopPrice: changed.stopPrice, last });
      if (!answer) return;
      // A refusal stays on the row, beside the value it could not change.
      await editOrder(order.id, { [field]: next, ...(answer.confirmed ? { confirmed: true } : {}) } satisfies PaperOrderEdit).then(
        () => undefined,
        (err: unknown) => setError(message(err)),
      );
    });
  };

  const cancel = async () => {
    setError(null);
    const question = { title: 'Cancel order?', text: `Cancel the ${describe(order)}.`, confirmLabel: 'Cancel order' };
    if (!(await confirmTrade('cancel', settings, question))) return;
    await run('row', 'Could not cancel the order', () => cancelOrder(order.id).then(() => undefined));
  };

  const value = (field: Field, v: number) => <EditableValue value={v} label={FIELD_LABEL[field]} disabled={disabled} onSave={(n) => void save(field, n)} />;
  const hasStop = order.stopPrice !== undefined && order.triggeredAt === undefined;

  return (
    <>
      <tr data-testid="order-row">
        <td>
          {order.symbol} <span className="trade-sub">{providerName(order.provider)}</span>
        </td>
        <td>{sideText(order.side)}</td>
        <td>{typeText(order)}</td>
        <td>{value('quantity', order.quantity)}</td>
        <td>
          {order.price !== undefined && value('price', order.price)}
          {hasStop && (
            <span className="trade-stop">
              <span className="trade-sub">stop</span> {value('stopPrice', order.stopPrice!)}
            </span>
          )}
        </td>
        <td>{order.reduceOnly ? 'Yes' : 'No'}</td>
        <td>{time(order.createdAt)}</td>
        <td className="trade-actions">
          <button className="trade-btn" disabled={disabled} onClick={() => void cancel()}>
            Cancel
          </button>
        </td>
      </tr>
      {error && (
        <tr className="trade-error-row">
          <td colSpan={8} role="alert">
            {error}
          </td>
        </tr>
      )}
    </>
  );
}

export function OpenOrdersTab({ snapshot }: { snapshot: TradingSnapshot }) {
  const orders = openOrders(snapshot.orders);
  const canTrade = useCanTrade();
  const { isBusy, run } = useBusy();

  const cancelAll = async () => {
    const question = { title: 'Cancel all orders?', text: `Cancel every open order (${orders.length}).`, confirmLabel: 'Cancel all' };
    if (!(await confirmTrade('cancel-all', snapshot.settings, question))) return;
    await run('all', 'Could not cancel the orders', async () => {
      const { cancelled } = await cancelAllOrders();
      useStore.getState().pushToast('info', `${cancelled} order${cancelled === 1 ? '' : 's'} cancelled`);
    });
  };

  if (orders.length === 0) return <Empty>No open orders.</Empty>;
  return (
    <TradeTable
      head={['Symbol', 'Side', 'Type', 'Size', 'Price', 'Reduce only', 'Created']}
      actions={
        <button className="trade-btn" disabled={!canTrade || isBusy('all')} onClick={() => void cancelAll()}>
          Cancel all
        </button>
      }
    >
      {orders.map((o) => (
        <OrderRow key={o.id} order={o} settings={snapshot.settings} canTrade={canTrade && !isBusy('all')} />
      ))}
    </TradeTable>
  );
}
