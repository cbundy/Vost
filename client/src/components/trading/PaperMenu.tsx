import { DEFAULT_STARTING_BALANCE, DEFAULT_TRADE_SETTINGS } from '../../../../shared/trading.ts';
import { equityOf, fmtAmount, resetAccount } from '../../lib/trading';
import { useStore } from '../../state/store';
import { useTrading } from '../../state/trading';
import { ChevronDownIcon } from '../Icons';
import { message, useCanTrade } from './common';
import { confirmTrade } from './confirmTrade';
import { DockPopover } from './DockPopover';

async function reset(): Promise<void> {
  const settings = useTrading.getState().snapshot?.settings ?? DEFAULT_TRADE_SETTINGS;
  const yes = await confirmTrade('reset', settings, {
    title: 'Reset paper account?',
    text: `Positions, orders and history are deleted and the balance goes back to ${fmtAmount(DEFAULT_STARTING_BALANCE)} USD. This cannot be undone.`,
    confirmLabel: 'Reset account',
    danger: true,
  });
  if (!yes) return;
  try {
    useTrading.getState().replace(await resetAccount());
  } catch (err) {
    useStore.getState().pushToast('error', `Could not reset the paper account: ${message(err)}`);
  }
}

export function PaperMenu() {
  const snapshot = useTrading((s) => s.snapshot);
  const canTrade = useCanTrade();
  return (
    <DockPopover label="Paper account" title="Paper account" className="paper-pill" popClass="paper-menu" button={<><span className="paper-mark" aria-hidden="true">P</span> Paper <ChevronDownIcon /></>}>
      {(close) => (
        <>
          <dl className="paper-totals">
            <dt>Equity</dt>
            <dd>{snapshot ? fmtAmount(equityOf(snapshot.account, snapshot.positions)) : '-'}</dd>
            <dt>Cash</dt>
            <dd>{snapshot ? fmtAmount(snapshot.account.cash) : '-'}</dd>
          </dl>
          <button
            type="button"
            className="dock-pop-item"
            disabled={!canTrade}
            onClick={() => {
              close();
              void reset();
            }}
          >
            Reset paper account...
          </button>
        </>
      )}
    </DockPopover>
  );
}
