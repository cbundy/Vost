import type { ReactNode } from 'react';

export function TradingNotice({ kind, children }: { kind: 'info' | 'warning' | 'error'; children: ReactNode }) {
  return (
    <div className={`trade-notice ${kind}`} role={kind === 'info' ? 'note' : 'alert'}>
      {children}
    </div>
  );
}
