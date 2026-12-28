import { NOT_WRITABLE } from '../../../../shared/trading.ts';
import { useTrading } from '../../state/trading';
import { TradingNotice } from './TradingNotice';

/** The dock's lines that say why changes are off: the server cannot be reached, or cannot save. */
export function useTradingNotices() {
  const snapshot = useTrading((s) => s.snapshot);
  const error = useTrading((s) => s.error);
  return (
    <>
      {error && <TradingNotice kind="error">{error}</TradingNotice>}
      {snapshot && !snapshot.writable && <TradingNotice kind="warning">{NOT_WRITABLE}</TradingNotice>}
    </>
  );
}
