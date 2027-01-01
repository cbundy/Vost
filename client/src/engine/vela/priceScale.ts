/** `IPriceScaleApi` of the right price scale of Vela's price pane. */
import { PriceScaleMode, type IPriceScaleApi } from 'lightweight-charts';
import { fromLog, logFormulaFor } from '../webgl/model/priceScale';
import { merge } from '../webgl/model/types';
import { guarded } from '../webgl/notImplemented';
import { copyOptions } from '../webgl/options';
import type { Market } from './market';
import type { PriceScaleState } from './options';
import type { PricePane, RendererInternals } from './renderer';

export interface PriceScaleContext {
  renderer(): RendererInternals;
  market(): Market | null;
  options(): PriceScaleState;
  /** The width of the axis, 0 when it is hidden. */
  width(): number;
  assertAlive(): void;
  apply(): void;
  /** Draws what is waiting to be drawn, which is when Vela fits its price scale. */
  settle(): RendererInternals;
}

/** The price pane as it is now fitted; null while there is nothing to measure a price by. */
export function pricePane(context: Pick<PriceScaleContext, 'market' | 'settle'>): PricePane | null {
  if (!context.market()?.slots.some((s) => !s.whitespace)) return null;
  return context.settle().scene.panes.get('price') ?? null;
}

/**
 * What a range of the scale is written in, both ways: prices, but percent or indexed values in those modes, and on a
 * log scale lightweight-charts takes the values it stores and gives back prices.
 */
function rangeValues(context: PriceScaleContext) {
  const mode = context.options().mode ?? PriceScaleMode.Normal;
  const same = (value: number) => value;
  const market = context.market();
  if (!market) return { read: same, write: same };
  if (mode === PriceScaleMode.Logarithmic) {
    const items = market.slots.filter((s) => !s.whitespace);
    const formula = logFormulaFor({
      minValue: Math.min(...items.map((s) => s.bar.low)),
      maxValue: Math.max(...items.map((s) => s.bar.high)),
    });
    return { read: same, write: (value: number) => fromLog(value, formula) };
  }
  if (mode === PriceScaleMode.Normal) return { read: same, write: same };
  const first = Math.max(0, Math.floor(context.renderer().coords.visibleLogicalRange().from));
  const base = market.slots.slice(first).find((s) => !s.whitespace)?.bar.close;
  if (!base) return { read: same, write: same };
  const shift = mode === PriceScaleMode.IndexedTo100 ? 100 : 0;
  return {
    read: (price: number) => (100 * (price - base)) / Math.abs(base) + shift,
    write: (value: number) => ((value - shift) / 100) * Math.abs(base) + base,
  };
}

export function createPriceScale(context: PriceScaleContext) {
  /** Holding the scale where it is needs it fitted first. */
  function setAutoScale(on: boolean): void {
    pricePane(context);
    context.renderer().setPriceAuto(on);
    context.renderer().scheduler.invalidate(4);
  }

  function applyOptions(change: Partial<PriceScaleState>): void {
    const { autoScale, ...rest } = change;
    merge(context.options(), rest);
    context.apply();
    if (autoScale !== undefined) setAutoScale(autoScale);
  }

  const api: IPriceScaleApi = {
    applyOptions: (change) => applyOptions(change as Partial<PriceScaleState>),
    options: () =>
      copyOptions({ ...context.options(), autoScale: context.renderer().priceAuto }) as unknown as ReturnType<IPriceScaleApi['options']>,
    width: () => context.width(),
    getVisibleRange() {
      const pane = pricePane(context);
      if (!pane) return null;
      const { read } = rangeValues(context);
      return { from: read(pane.scale.min), to: read(pane.scale.max) };
    },
    setVisibleRange({ from, to }) {
      setAutoScale(false);
      const pane = pricePane(context);
      if (!pane) return;
      const { write } = rangeValues(context);
      const log = context.options().mode === PriceScaleMode.Logarithmic;
      context.renderer().setManualScale(pane, { min: write(from), max: write(to), log });
    },
    setAutoScale,
  };
  return guarded(api, context.assertAlive);
}
