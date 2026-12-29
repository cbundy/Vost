/** The Chain tab's two dialogs: every strike of an expiry, and the latest option trades. */
import { useEffect, useRef } from 'react';
import type { OptionTrade, OptionsSnapshot } from '../../../../shared/options.ts';
import { compactMoney } from '../../lib/options';
import { Modal } from '../Modal';
import { chainRows, formatContracts, rowsAroundSpot } from './chain';
import { ChainTable, ExpiryStrip, type ChainBar } from './ChainTable';

export function FullChain({
  snapshot,
  expiry,
  bar,
  onExpiry,
  onClose,
}: {
  snapshot: OptionsSnapshot;
  expiry: number | undefined;
  bar: ChainBar;
  onExpiry: (expiry: number) => void;
  onClose: () => void;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const { rows, spotIndex } = rowsAroundSpot(chainRows(snapshot.instruments, expiry), snapshot.spot, Infinity);

  // Opens (and changes expiry) at the price; a refresh leaves the reader where they are.
  useEffect(() => {
    const el = scroller.current;
    const spot = el?.querySelector<HTMLElement>('.options-chain-spot');
    if (el && spot) el.scrollTop += spot.getBoundingClientRect().top - el.getBoundingClientRect().top - el.clientHeight / 2;
  }, [expiry]);

  return (
    <Modal title={`${snapshot.currency} options - full chain`} onClose={onClose} width={760} className="options-chain-dialog" floating={false}>
      <ExpiryStrip expiries={snapshot.expiries} selected={expiry} onSelect={onExpiry} />
      <div className="options-chain-scroll" ref={scroller}>
        <ChainTable currency={snapshot.currency} spot={snapshot.spot} rows={rows} spotIndex={spotIndex} sides="both" bar={bar} iv />
      </div>
    </Modal>
  );
}

const time = (ms: number): string => new Date(ms).toISOString().slice(11, 19);

export function TradeTable({ trades }: { trades: OptionTrade[] }) {
  if (trades.length === 0) return <p className="options-note-sub">No recent option trades.</p>;
  return (
    <table className="options-tape">
      <thead>
        <tr>
          <th>Time (UTC)</th>
          <th>Instrument</th>
          <th>Side</th>
          <th>Size</th>
          <th>Premium</th>
          <th>IV</th>
        </tr>
      </thead>
      <tbody>
        {trades.map((t, i) => (
          <tr key={`${t.time}-${t.instrument}-${i}`}>
            <td>{time(t.time)}</td>
            <td>{t.instrument}</td>
            <td className={t.side}>{t.side === 'buy' ? 'Buy' : 'Sell'}</td>
            <td>{formatContracts(t.size)}</td>
            <td>{compactMoney(t.premium)}</td>
            <td>{(t.iv * 100).toFixed(1)}%</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function FlowTape({ snapshot, onClose }: { snapshot: OptionsSnapshot; onClose: () => void }) {
  return (
    <Modal title={`${snapshot.currency} options - flow tape`} onClose={onClose} width={640} className="options-chain-dialog" floating={false}>
      <div className="options-chain-scroll">
        <TradeTable trades={snapshot.trades} />
      </div>
    </Modal>
  );
}
