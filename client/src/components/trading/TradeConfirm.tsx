import { Modal } from '../Modal';
import { useTradeConfirm } from './confirmTrade';

export function TradeConfirm() {
  const pending = useTradeConfirm((s) => s.pending);
  if (!pending) return null;
  return (
    <Modal
      title={pending.title}
      onClose={() => pending.answer(false)}
      width={420}
      footer={
        <>
          <button onClick={() => pending.answer(false)} autoFocus={pending.danger}>
            {pending.cancelLabel ?? 'Keep as is'}
          </button>
          <button className="primary" data-testid="trade-confirm" onClick={() => pending.answer(true)} autoFocus={!pending.danger}>
            {pending.confirmLabel}
          </button>
        </>
      }
    >
      <p className="trade-confirm-text">{pending.text}</p>
    </Modal>
  );
}
