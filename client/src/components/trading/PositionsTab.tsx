import type { PaperPosition, TradingSnapshot } from '../../../../shared/trading.ts';
import { flattenPosition, fmtPnl, fmtSize, openPositions, pnlClass, reversePosition } from '../../lib/trading';
import { useStore } from '../../state/store';
import { useTrading } from '../../state/trading';
import { accepted, Empty, message, providerName, TradeTable, useBusy, useCanTrade } from './common';
import { confirmTrade } from './confirmTrade';

const keyOf = (p: PaperPosition): string => `${p.provider}|${p.symbol}`;
const describe = (p: PaperPosition): string => `${p.quantity > 0 ? 'long' : 'short'} ${fmtSize(Math.abs(p.quantity))} ${p.symbol} on ${providerName(p.provider)}`;

export function PositionsTab({ snapshot }: { snapshot: TradingSnapshot }) {
  const positions = openPositions(snapshot.positions);
  const canTrade = useCanTrade();
  const { isBusy, run } = useBusy();
  const all = isBusy('all');

  const close = async (p: PaperPosition) => {
    const question = { title: 'Close position?', text: `Close the ${describe(p)} at the market price.`, confirmLabel: 'Close position' };
    if (!(await confirmTrade('close', snapshot.settings, question))) return;
    await run(keyOf(p), `Could not close ${p.symbol}`, async () => accepted(await flattenPosition(p)));
  };

  const reverse = async (p: PaperPosition) => {
    const question = { title: 'Reverse position?', text: `Reverse the ${describe(p)}: a market order of twice its size.`, confirmLabel: 'Reverse position' };
    if (!(await confirmTrade('reverse', snapshot.settings, question))) return;
    await run(keyOf(p), `Could not reverse ${p.symbol}`, async () => accepted(await reversePosition(p)));
  };

  const flattenAll = async () => {
    const question = { title: 'Flatten all positions?', text: `Close every open position (${positions.length}) at the market price.`, confirmLabel: 'Flatten all' };
    if (!(await confirmTrade('flatten-all', snapshot.settings, question))) return;
    await run('all', 'Could not flatten', async () => {
      const failed: string[] = [];
      // What is open now, which may differ from what was open when the question was asked.
      for (const p of openPositions(useTrading.getState().snapshot?.positions ?? [])) {
        try {
          accepted(await flattenPosition(p));
        } catch (err) {
          failed.push(`${p.symbol} (${message(err)})`);
        }
      }
      if (failed.length) useStore.getState().pushToast('error', `Could not close: ${failed.join(', ')}`);
    });
  };

  if (positions.length === 0) return <Empty>No open positions.</Empty>;
  return (
    <TradeTable
      head={['Symbol', 'Provider', 'Side', 'Size', 'Entry', 'Mark', 'Unrealized PnL']}
      actions={
        <button className="trade-btn" disabled={!canTrade || all} onClick={() => void flattenAll()}>
          Flatten all
        </button>
      }
    >
      {positions.map((p) => {
        const disabled = !canTrade || all || isBusy(keyOf(p));
        return (
          <tr key={keyOf(p)} data-testid="position-row">
            <td>{p.symbol}</td>
            <td>{providerName(p.provider)}</td>
            <td>
              <span className={p.quantity > 0 ? 'up' : 'down'}>{p.quantity > 0 ? 'Long' : 'Short'}</span>
            </td>
            <td>{fmtSize(Math.abs(p.quantity))}</td>
            <td>{fmtSize(p.averageEntry)}</td>
            <td>{p.lastPrice === null ? '-' : fmtSize(p.lastPrice)}</td>
            <td className={p.lastPrice === null ? '' : pnlClass(p.unrealizedPnl)}>{p.lastPrice === null ? '-' : fmtPnl(p.unrealizedPnl)}</td>
            <td className="trade-actions">
              <button className="trade-btn" disabled={disabled} onClick={() => void close(p)}>
                Close
              </button>
              <button className="trade-btn" disabled={disabled} onClick={() => void reverse(p)}>
                Reverse
              </button>
            </td>
          </tr>
        );
      })}
    </TradeTable>
  );
}
