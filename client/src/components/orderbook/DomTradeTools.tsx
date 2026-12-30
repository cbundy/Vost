/** The DOM header's trading controls: the Trade switch (one-click), the order size and Trade settings. */
import { DEFAULT_TRADE_SETTINGS } from '../../../../shared/trading.ts';
import { oneClick } from '../../lib/oneClick';
import { fmtSize } from '../../lib/trading';
import { useTrading } from '../../state/trading';
import { GearIcon } from '../Icons';
import { openTradeSettings } from '../trading/TradeButton';
import { DomMenu } from './DomMenu';
import { useTradeArmed } from './useLadderTrading';

export function DomTradeTools() {
  const { armed, blocked } = useTradeArmed();
  const presets = useTrading((s) => s.snapshot?.settings.sizePresets) ?? DEFAULT_TRADE_SETTINGS.sizePresets;
  const picked = useTrading((s) => s.ladderPreset);
  const setPreset = useTrading((s) => s.setLadderPreset);
  const index = picked < presets.length ? picked : 0;
  return (
    <>
      <button
        type="button"
        className="ghost dom-trade"
        aria-pressed={armed}
        disabled={blocked !== null}
        title={blocked ?? (armed ? 'Trading from the ladder is on: a click places a paper order' : 'Trade from the ladder with one click')}
        onClick={() => (armed ? oneClick().disarm() : oneClick().arm())}
      >
        Trade
      </button>
      <DomMenu
        name="Order size"
        value={index}
        options={presets.map((_, i) => i)}
        text={(i) => `$${fmtSize(presets[i])}`}
        title={blocked ?? 'Order size'}
        disabled={blocked !== null}
        onPick={setPreset}
      />
      <button type="button" className="ghost icon" aria-label="Trade settings" title="Trade settings" onClick={openTradeSettings}>
        <GearIcon />
      </button>
      <span className="dom-tools-gap" />
    </>
  );
}
