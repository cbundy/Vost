import { useEffect, useState, type FormEvent } from 'react';
import { DEFAULT_TRADE_SETTINGS, type OrderSide } from '../../../../shared/trading.ts';
import { fmtAmount, fmtSize, latestPrice, placeOrder } from '../../lib/trading';
import { useChart } from '../../state/chartContext';
import { useStore } from '../../state/store';
import { useTrading } from '../../state/trading';
import { Modal } from '../Modal';
import { CLIENT_ONLY_NOTICE, message, providerName, TYPE_LABEL, useCanTrade, useClientOnly } from './common';
import { confirmOrder } from './confirmTrade';
import { buildOrder, EMPTY_TICKET, expectedPrice, ticketQuantity, type SizeMode, type TicketForm, type TicketType } from './ticket';
import { TradingNotice } from './TradingNotice';
import { useTradingNotices } from './useTradingNotices';

/** How often the ticket reads the latest price again. */
const PRICE_POLL_MS = 3000;

function useLatestPrice(provider: string, symbol: string, enabled: boolean): number | null {
  const [price, setPrice] = useState<{ key: string; value: number | null }>({ key: '', value: null });
  const key = `${provider}|${symbol}`;
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const read = async () => {
      const value = await latestPrice(provider, symbol, controller.signal);
      if (controller.signal.aborted) return;
      setPrice({ key, value });
      timer = setTimeout(() => void read(), PRICE_POLL_MS);
    };
    void read();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [provider, symbol, key, enabled]);
  return enabled && price.key === key ? price.value : null;
}

function Segments<T extends string>({ label, value, options, onChange, className }: { label: string; value: T; options: Array<[T, string]>; onChange: (v: T) => void; className?: string }) {
  return (
    <div className={`ticket-segments${className ? ` ${className}` : ''}`} role="radiogroup" aria-label={label}>
      {options.map(([v, text]) => (
        <button key={v} type="button" role="radio" aria-checked={value === v} className={`ticket-segment ${v}${value === v ? ' active' : ''}`} onClick={() => onChange(v)}>
          {text}
        </button>
      ))}
    </div>
  );
}

function PriceField({ label, value, onChange, placeholder }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string }) {
  return (
    <label className="ticket-field">
      <span>{label}</span>
      <input type="text" inputMode="decimal" value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

export function OrderTicket({ onClose }: { onClose: () => void }) {
  const provider = useChart((s) => s.providerId);
  const symbol = useChart((s) => s.symbol).trim().toUpperCase();
  const clientOnly = useClientOnly();
  const canTrade = useCanTrade();
  const notices = useTradingNotices();
  const settings = useTrading((s) => s.snapshot?.settings) ?? DEFAULT_TRADE_SETTINGS;
  const last = useLatestPrice(provider, symbol, !clientOnly);
  const [form, setForm] = useState<TicketForm>(EMPTY_TICKET);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<TicketForm>) => {
    setError(null);
    setForm((f) => ({ ...f, ...patch }));
  };

  const quantity = ticketQuantity(form, last);
  const at = expectedPrice(form, last);
  const verb = form.side === 'buy' ? 'Buy' : 'Sell';

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || clientOnly || !canTrade) return;
    const built = buildOrder(form, { provider, symbol }, last);
    if (!built.input) return setError(built.error);
    const { input } = built;
    setError(null);
    setBusy(true);
    try {
      const where = input.type === 'market' ? 'at the market price' : input.type === 'limit' ? `at ${fmtSize(input.price!)} or better` : `once the price reaches ${fmtSize(input.stopPrice!)}`;
      const exits = [input.takeProfit !== undefined ? ` Take-profit ${fmtSize(input.takeProfit)}.` : '', input.stopLoss !== undefined ? ` Stop-loss ${fmtSize(input.stopLoss)}.` : ''].join('');
      const question = {
        title: `${verb} ${symbol}?`,
        text: `${TYPE_LABEL[input.type]} ${input.side} of ${fmtSize(input.quantity)} ${symbol} on ${providerName(provider)} ${where}.${exits}`,
        confirmLabel: `${verb} ${symbol}`,
        cancelLabel: "Don't send",
      };
      const answer = await confirmOrder('new', settings, question, { side: input.side, type: input.type, price: input.price, stopPrice: input.stopPrice, last });
      if (!answer) return;
      const order = await placeOrder(answer.confirmed ? { ...input, confirmed: true } : input);
      if (order.status === 'rejected') return setError(`Order rejected: ${order.rejectReason ?? 'no reason given'}`);
      useStore.getState().pushToast('success', `${verb} ${fmtSize(order.quantity)} ${symbol}: ${order.status === 'filled' ? `filled at ${fmtSize(order.fillPrice!)}` : 'order placed'}`);
      onClose();
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="Order" onClose={onClose} width={400}>
      {notices}
      {clientOnly && <TradingNotice kind="info">{CLIENT_ONLY_NOTICE}</TradingNotice>}
      <form className="ticket" onSubmit={(e) => void submit(e)} noValidate>
        <div className="ticket-market">
          <strong>{symbol}</strong> <span className="trade-sub">{providerName(provider)}</span>
          <span className="ticket-last" data-testid="ticket-last">
            {last === null ? '-' : fmtSize(last)}
          </span>
        </div>
        <Segments<OrderSide> label="Side" className="ticket-side" value={form.side} options={[['buy', 'Buy'], ['sell', 'Sell']]} onChange={(side) => set({ side })} />
        <Segments<TicketType> label="Order type" value={form.type} options={[['market', 'Market'], ['limit', 'Limit'], ['stop', 'Stop']]} onChange={(type) => set({ type })} />
        {form.type === 'limit' && <PriceField label="Limit price" value={form.price} placeholder={last === null ? undefined : String(last)} onChange={(price) => set({ price })} />}
        {form.type === 'stop' && <PriceField label="Stop price" value={form.stopPrice} placeholder={last === null ? undefined : String(last)} onChange={(stopPrice) => set({ stopPrice })} />}
        <Segments<SizeMode> label="Size in" value={form.sizeMode} options={[['usd', 'USD'], ['quantity', 'Quantity']]} onChange={(sizeMode) => set({ sizeMode, size: '' })} />
        {form.sizeMode === 'usd' && (
          <div className="ticket-presets">
            {settings.sizePresets.map((p, i) => (
              <button key={i} type="button" className={`ticket-preset${Number(form.size) === p ? ' active' : ''}`} onClick={() => set({ size: String(p) })}>
                ${fmtSize(p)}
              </button>
            ))}
          </div>
        )}
        <PriceField label={form.sizeMode === 'usd' ? 'Size (USD)' : 'Quantity'} value={form.size} onChange={(size) => set({ size })} />
        <div className="ticket-exits">
          <PriceField label="Take-profit" value={form.takeProfit} placeholder="Optional" onChange={(takeProfit) => set({ takeProfit })} />
          <PriceField label="Stop-loss" value={form.stopLoss} placeholder="Optional" onChange={(stopLoss) => set({ stopLoss })} />
        </div>
        <dl className="ticket-summary" data-testid="ticket-summary">
          <dt>Quantity</dt>
          <dd>{quantity === null ? '-' : fmtSize(quantity)}</dd>
          <dt>Estimated value</dt>
          <dd>{quantity === null || at === null ? '-' : `$${fmtAmount(Number((quantity * at).toFixed(2)))}`}</dd>
        </dl>
        {error && (
          <p className="ticket-error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className={`ticket-submit ${form.side}`} data-testid="ticket-submit" disabled={busy || clientOnly || !canTrade}>
          {verb} {symbol}
        </button>
      </form>
    </Modal>
  );
}
