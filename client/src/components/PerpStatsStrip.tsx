/** The line under the legend of a perpetual chart: mark price, funding rate and the countdown to the next funding. */
import { useEffect, useState } from 'react';
import { fmtPrice } from '../lib/format';
import { fmtFunding, fmtFundingCountdown, fundingClass } from '../lib/perpStats';
import { usePerpStats } from './usePerpStats';

export function PerpStatsStrip() {
  const stats = usePerpStats();
  const [now, setNow] = useState(Date.now);
  const shown = stats !== null;

  useEffect(() => {
    if (!shown) return;
    setNow(Date.now());
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, [shown, stats]);

  if (!stats) return null;
  return (
    <div className="legend-perp">
      Mark <b>{fmtPrice(stats.markPrice)}</b> · Funding <b className={fundingClass(stats.fundingRate)}>{fmtFunding(stats.fundingRate)}</b> ·{' '}
      <b>{fmtFundingCountdown(stats.nextFundingTime, now)}</b>
    </div>
  );
}
