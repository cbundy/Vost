/** The quick trade pill at the top left of the chart, under the legend: a market order of a USD preset in one press. */
import type { OrderSide } from '../../../../shared/trading.ts';
import { fmtSize } from '../../lib/trading';

export interface QuickTradePillProps {
  /** USD. */
  presets: readonly number[];
  /** The chosen one's index. */
  preset: number;
  onPreset(index: number): void;
  /** The chart's last close, as shown; null when there is none. */
  price: string | null;
  disabled: boolean;
  onOrder(side: OrderSide): void;
}

export function QuickTradePill({ presets, preset, onPreset, price, disabled, onOrder }: QuickTradePillProps) {
  const button = (side: OrderSide, label: string) => (
    <button type="button" className={`quick-trade-btn ${side}`} data-testid={`quick-${side}`} disabled={disabled} onClick={() => onOrder(side)}>
      <span>{label}</span>
      <span className="quick-trade-price">{price ?? '-'}</span>
    </button>
  );
  return (
    <div className="quick-trade" role="group" aria-label="Quick trade">
      {button('sell', 'Sell')}
      <select aria-label="Order size in USD" value={preset} onChange={(e) => onPreset(Number(e.target.value))}>
        {presets.map((p, i) => (
          <option key={i} value={i}>
            ${fmtSize(p)}
          </option>
        ))}
      </select>
      {button('buy', 'Buy')}
    </div>
  );
}
