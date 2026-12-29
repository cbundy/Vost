/** The expiry strip and the strike table, shared by the Chain tab and the Full chain dialog. */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { OptionInstrument, OptionsCurrency } from '../../../../shared/options.ts';
import { NO_FIGURE, formatStrike } from '../../lib/options';
import { coinPrice, daysToExpiry, expiryStripLabels, formatContracts, strikeDistance, type ChainRow } from './chain';

export type ChainSides = 'calls' | 'puts' | 'both';
export type ChainBar = 'openInterest' | 'volume';

export function ExpiryStrip({ expiries, selected, onSelect }: { expiries: number[]; selected: number | undefined; onSelect: (expiry: number) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState({ left: false, right: false });
  const labels = expiryStripLabels(expiries);

  const measure = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const left = el.scrollLeft > 1;
    const right = el.scrollWidth - el.clientWidth - el.scrollLeft > 1;
    setMore((m) => (m.left === left && m.right === right ? m : { left, right }));
  }, []);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [measure]);
  useEffect(measure, [measure, expiries.length]);

  // A strip that opens on a far expiry (the Full chain dialog) shows it.
  useEffect(() => {
    const el = ref.current;
    const button = el?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (el && button && button.offsetLeft + button.offsetWidth > el.scrollLeft + el.clientWidth) el.scrollLeft = button.offsetLeft - el.clientWidth / 2;
  }, []);

  const scroll = (direction: number) => ref.current?.scrollBy({ left: direction * ref.current.clientWidth * 0.8, behavior: 'smooth' });

  return (
    <div className="options-chain-strip">
      {more.left && (
        <button type="button" className="ghost options-chain-arrow" aria-label="Earlier expiries" onClick={() => scroll(-1)}>
          ‹
        </button>
      )}
      <div className="options-chain-expiries" role="group" aria-label="Expiry" ref={ref} onScroll={measure}>
        {expiries.map((expiry, i) => (
          <button key={expiry} type="button" className="options-chain-expiry" aria-pressed={expiry === selected} onClick={() => onSelect(expiry)}>
            <span>{daysToExpiry(expiry, Date.now())} DTE</span>
            <strong>{labels[i]}</strong>
          </button>
        ))}
      </div>
      {more.right && (
        <button type="button" className="ghost options-chain-arrow" aria-label="Later expiries" onClick={() => scroll(1)}>
          ›
        </button>
      )}
    </div>
  );
}

export interface ChainTableProps {
  currency: OptionsCurrency;
  spot: number;
  rows: ChainRow[];
  /** Where the underlying price row goes: before the row of this index, or after the last. */
  spotIndex: number;
  sides: ChainSides;
  bar: ChainBar;
  /** Adds each side's mark IV. */
  iv?: boolean;
}

export function ChainTable({ currency, spot, rows, spotIndex, sides, bar, iv = false }: ChainTableProps) {
  const calls = sides !== 'puts';
  const puts = sides !== 'calls';
  const largest = (type: 'call' | 'put') => Math.max(0, ...rows.map((r) => r[type]?.[bar] ?? 0));
  const max = { call: largest('call'), put: largest('put') };
  const columns = 1 + (calls ? 1 : 0) + (puts ? 1 : 0) + (iv ? Number(calls) + Number(puts) : 0);

  const underlying = (
    <tr key="spot" className="options-chain-spot">
      <td colSpan={columns}>
        <span className="options-chain-pill">
          <span className={`options-chain-coin ${currency.toLowerCase()}`} aria-hidden="true">
            {currency === 'BTC' ? '₿' : 'Ξ'}
          </span>
          <strong>{currency}</strong>
          <span>{spot.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
          <span className="options-chain-pill-note">Chain-row underlying price</span>
        </span>
      </td>
    </tr>
  );
  const ivCell = (option: OptionInstrument | undefined, itm: boolean) => (
    <td className={`options-chain-iv${itm ? ' itm' : ''}`}>{typeof option?.markIv === 'number' ? `${(option.markIv * 100).toFixed(1)}%` : NO_FIGURE}</td>
  );
  const quote = (type: 'call' | 'put', option: OptionInstrument | undefined, itm: boolean) => {
    const value = option?.[bar];
    const share = value && max[type] > 0 ? (value / max[type]) * 100 : 0;
    return (
      <td className={`options-chain-quote ${type}${itm ? ' itm' : ''}`}>
        <div className="options-chain-price">
          {coinPrice(option?.bid, option?.forward)} × {coinPrice(option?.ask, option?.forward)}
        </div>
        <div className="options-chain-size">
          <span className="options-chain-value">{formatContracts(value)}</span>
          <span className="options-chain-track">
            <span style={{ width: `${share}%` }} />
          </span>
        </div>
      </td>
    );
  };

  const body = rows.map((row) => {
    const callItm = row.strike < spot;
    const putItm = row.strike > spot;
    return (
      <tr key={row.strike} className="options-chain-row">
        {calls && iv && ivCell(row.call, callItm)}
        {calls && quote('call', row.call, callItm)}
        <th scope="row" className="options-chain-strike">
          <strong>{formatStrike(row.strike)}</strong>
          <span>{strikeDistance(row.strike, spot)}</span>
        </th>
        {puts && quote('put', row.put, putItm)}
        {puts && iv && ivCell(row.put, putItm)}
      </tr>
    );
  });
  body.splice(spotIndex, 0, underlying);

  return (
    <table className={`options-chain-table${iv ? ' with-iv' : ''}`}>
      <thead>
        <tr>
          {calls && iv && <th className="options-chain-iv">IV</th>}
          {calls && <th>Calls · bid × ask</th>}
          <th className="options-chain-strike">↓ Strike</th>
          {puts && <th>Bid × ask · puts</th>}
          {puts && iv && <th className="options-chain-iv">IV</th>}
        </tr>
      </thead>
      <tbody>{body}</tbody>
    </table>
  );
}
