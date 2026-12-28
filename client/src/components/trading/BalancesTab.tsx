import type { TradingSnapshot } from '../../../../shared/trading.ts';
import { equityOf, fmtAmount } from '../../lib/trading';
import { TradeTable } from './common';

export function BalancesTab({ snapshot }: { snapshot: TradingSnapshot }) {
  const { account, positions } = snapshot;
  return (
    <TradeTable head={['Asset', 'Cash', 'Equity', 'Available']}>
      <tr data-testid="balance-row">
        <td>{account.currency}</td>
        <td>{fmtAmount(account.cash)}</td>
        <td>{fmtAmount(equityOf(account, positions))}</td>
        <td>{fmtAmount(account.cash)}</td>
      </tr>
    </TradeTable>
  );
}
