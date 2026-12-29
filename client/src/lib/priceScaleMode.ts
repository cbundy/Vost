import { PriceScaleMode, type IPriceScaleApi } from 'lightweight-charts';

/** How the main chart's price scale maps prices to height. */
export type PriceScaleModeId = 'linear' | 'log' | 'percent' | 'indexed';

export const DEFAULT_PRICE_SCALE_MODE: PriceScaleModeId = 'linear';

export const PRICE_SCALE_MODES: readonly { id: PriceScaleModeId; label: string }[] = [
  { id: 'linear', label: 'Linear' },
  { id: 'log', label: 'Logarithmic' },
  { id: 'percent', label: 'Percent' },
  { id: 'indexed', label: 'Indexed to 100' },
];

const LW_MODE: Record<PriceScaleModeId, PriceScaleMode> = {
  linear: PriceScaleMode.Normal,
  log: PriceScaleMode.Logarithmic,
  percent: PriceScaleMode.Percentage,
  indexed: PriceScaleMode.IndexedTo100,
};

/** The lightweight-charts mode a mode id stands for. */
export function lightweightMode(id: PriceScaleModeId): PriceScaleMode {
  return LW_MODE[id];
}

/** A saved value as a mode id; anything unknown is linear. */
export function sanitizePriceScaleMode(v: unknown): PriceScaleModeId {
  return PRICE_SCALE_MODES.some((m) => m.id === v) ? (v as PriceScaleModeId) : DEFAULT_PRICE_SCALE_MODE;
}

/** What the "L" button sets: linear when logarithmic is on, otherwise logarithmic. */
export function toggleLogMode(current: PriceScaleModeId): PriceScaleModeId {
  return current === 'log' ? 'linear' : 'log';
}

/* lightweight-charts 5.2.1 reads a log scale's range as prices but writes it unconverted, and switching modes through
 * `applyOptions` converts nothing. These two keep a range held by hand meaning the same prices. */

type RangeScale = Pick<IPriceScaleApi, 'options' | 'applyOptions' | 'getVisibleRange' | 'setVisibleRange' | 'setAutoScale'>;

/** Holds the scale at the prices `from`..`to` (in a percent mode: at those percent values). */
export function setPriceRange(scale: RangeScale, from: number, to: number): void {
  if (scale.options().mode !== PriceScaleMode.Logarithmic) {
    scale.setVisibleRange({ from, to });
    return;
  }
  // A log scale stores sign(p) * (log10(|p| + 10^-offset) + offset); the offset depends on the data it last fitted,
  // so it is read back from a known stored value.
  scale.setVisibleRange({ from: 29, to: 30 });
  const probe = scale.getVisibleRange();
  if (!probe) return;
  const offset = Math.round(30 - Math.log10(probe.to));
  const stored = (p: number) => (p === 0 ? 0 : Math.sign(p) * (Math.log10(Math.abs(p) + 10 ** -offset) + offset));
  scale.setVisibleRange({ from: stored(from), to: stored(to) });
}

const holdsPrices = (mode: PriceScaleMode) => mode === PriceScaleMode.Normal || mode === PriceScaleMode.Logarithmic;

/** Switches the scale's mode. A range held by hand stays between linear and log; into or out of percent it fits the data again. */
export function applyScaleMode(scale: RangeScale, id: PriceScaleModeId): void {
  const { mode: from, autoScale } = scale.options();
  const to = lightweightMode(id);
  if (from === to) return;
  const held = !autoScale && holdsPrices(from) && holdsPrices(to) ? scale.getVisibleRange() : null;
  scale.applyOptions({ mode: to });
  if (held) setPriceRange(scale, held.from, held.to);
  else if (!autoScale) scale.setAutoScale(true);
}
