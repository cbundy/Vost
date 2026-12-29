import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import type { FootprintRow } from '../lib/footprint';
import type { FootprintColors } from '../lib/footprintColors';
import { stepDecimals } from '../lib/domLadder';
import type { FootprintUnit } from '../lib/footprintSettings';
import { signedVolumeText, volumeText } from './chart/footprintStats';

/** The card of the footprint row under the pointer, in the footprint's colours, beside it and kept inside the chart. `x` and `y` are in the price pane. */
export function FootprintInspector({ row, rowSize, unit, colors, x, y, container }: { row: FootprintRow; rowSize: number; unit: FootprintUnit; colors: Pick<FootprintColors, 'buy' | 'sell'>; x: number; y: number; container: RefObject<HTMLDivElement | null> }) {
  const ref = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);

  useLayoutEffect(() => {
    const card = ref.current;
    const chart = container.current;
    if (!card || !chart) return;
    const beside = x + 14 + card.offsetWidth <= chart.clientWidth ? x + 14 : Math.max(0, x - 14 - card.offsetWidth);
    const below = Math.max(0, Math.min(y + 14, chart.clientHeight - card.offsetHeight));
    setAt({ left: chart.offsetLeft + beside, top: chart.offsetTop + below });
  }, [x, y, container, row]);

  const decimals = stepDecimals(rowSize);
  const price = (v: number) => v.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  return (
    <div ref={ref} className="footprint-inspector" role="tooltip" style={at ?? { visibility: 'hidden' }}>
      <div className="footprint-inspector-price">
        {price(row.price)} - {price(row.price + rowSize)}
      </div>
      <dl>
        <dt>Buy</dt>
        <dd style={{ color: colors.buy }}>{volumeText(row.buy, unit)}</dd>
        <dt>Sell</dt>
        <dd style={{ color: colors.sell }}>{volumeText(row.sell, unit)}</dd>
        <dt>Delta</dt>
        <dd style={{ color: row.delta >= 0 ? colors.buy : colors.sell }}>
          {signedVolumeText(row.delta, unit)}
        </dd>
        <dt>Trades</dt>
        <dd>{row.trades}</dd>
      </dl>
    </div>
  );
}
