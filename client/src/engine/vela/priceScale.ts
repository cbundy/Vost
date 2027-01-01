/**
 * The adapter's price scales: each is the model's, which fits it to the visible bars of its series, and what Vela is
 * given is the price at each edge of the pane. A range held by hand is kept as those two prices.
 */
import { PriceScaleMode, type IPriceScaleApi } from 'lightweight-charts';
import { fromLog, logFormulaFor, type PriceScale } from '../webgl/model/priceScale';
import type { DeepPartial, PriceScaleOptions } from '../webgl/model/types';
import { guarded } from '../webgl/notImplemented';
import { copyOptions } from '../webgl/options';
import type { RendererInternals, VelaScale } from './renderer';
import type { ChartSeries } from './series';

const held = new WeakMap<PriceScale, { min: number; max: number }>();

/** What Vela is to show of `scale`; null while there is nothing to place a price with. */
export function scaleEdges(scale: PriceScale): VelaScale | null {
  const { autoScale, mode, invertScale } = scale.options();
  if (autoScale) held.delete(scale);
  let range = held.get(scale);
  if (!range) {
    const first = scale.firstValue();
    if (scale.isEmpty() || (scale.isPercent() && first === null)) return null;
    const ends = [scale.coordinateToPrice(0, first ?? 0), scale.coordinateToPrice(scale.height(), first ?? 0)];
    range = { min: Math.min(...ends), max: Math.max(...ends) };
    if (!autoScale && first !== null) held.set(scale, range);
  }
  return { ...range, log: mode === PriceScaleMode.Logarithmic, invert: invertScale };
}

/** Switches autoscale off and holds the pane's edges at these prices. */
export function holdScale(scale: PriceScale, { min, max }: { min: number; max: number }): void {
  scale.applyOptions({ autoScale: false });
  held.set(scale, { min, max });
}

/** `applyOptions` of a scale: switching autoscale off holds what is on screen. */
export function applyScaleOptions(scale: PriceScale, change: DeepPartial<PriceScaleOptions>): void {
  const { autoScale, ...rest } = change;
  scale.applyOptions(rest);
  if (autoScale === undefined) return;
  const shown = !autoScale && scale.options().autoScale ? scaleEdges(scale) : null;
  if (shown) holdScale(scale, shown);
  else scale.applyOptions({ autoScale });
}

/**
 * In the percent modes each series is measured from its own first visible value, and the axis from the scale's. This
 * gives the price on the axis that stands as far from `to` as `price` does from `from`.
 */
export function rebase(scale: PriceScale, price: number, from: number | null, to: number | null): number {
  if (!scale.isPercent() || !from || !to) return price;
  return to + ((price - from) / Math.abs(from)) * Math.abs(to);
}

/** The y of `price` within the pane, for a series whose first visible value is `first`. */
export function priceToY(renderer: RendererInternals, scale: PriceScale, price: number, first: number | null): number | null {
  const edges = scaleEdges(scale);
  if (!edges) return null;
  return renderer.coords.priceToY(rebase(scale, price, first, scale.firstValue()), edges, { top: 0, height: scale.height() });
}

export function yToPrice(renderer: RendererInternals, scale: PriceScale, y: number, first: number | null): number | null {
  const edges = scaleEdges(scale);
  if (!edges) return null;
  const price = renderer.coords.yToPrice(y, edges, { top: 0, height: scale.height() });
  return rebase(scale, price, scale.firstValue(), first);
}

/**
 * What a range of the scale is written in, both ways: prices, but percent or indexed values in those modes, and on a
 * log scale lightweight-charts takes the values it stores and gives back prices.
 */
function rangeValues(scale: PriceScale, series: readonly ChartSeries[]) {
  const { mode } = scale.options();
  const same = (value: number) => value;
  if (mode === PriceScaleMode.Logarithmic) {
    const items = series.flatMap((s) => s.market.slots.filter((slot) => !slot.whitespace));
    const formula = logFormulaFor({
      minValue: Math.min(...items.map((s) => s.bar.low)),
      maxValue: Math.max(...items.map((s) => s.bar.high)),
    });
    return { read: same, write: (value: number) => fromLog(value, formula) };
  }
  const base = scale.isPercent() ? scale.firstValue() : null;
  if (!base) return { read: same, write: same };
  const shift = mode === PriceScaleMode.IndexedTo100 ? 100 : 0;
  return {
    read: (price: number) => (100 * (price - base)) / Math.abs(base) + shift,
    write: (value: number) => ((value - shift) / 100) * Math.abs(base) + base,
  };
}

export interface PriceScaleContext {
  assertAlive(): void;
  /** The scale and the series on it, as they are now; throws when the pane has no such scale. */
  find(): { scale: PriceScale; series: ChartSeries[] };
  applyOptions(change: DeepPartial<PriceScaleOptions>): void;
  /** The width of the scale's axis, 0 when it has none or it is hidden. */
  width(): number;
  /** Runs a change of the range and has it drawn. */
  change(run: () => void): void;
}

export function createPriceScale(context: PriceScaleContext): IPriceScaleApi {
  const api: IPriceScaleApi = {
    applyOptions: (change) => context.applyOptions(change as DeepPartial<PriceScaleOptions>),
    options: () => copyOptions(context.find().scale.options()) as unknown as ReturnType<IPriceScaleApi['options']>,
    width: () => context.width(),
    getVisibleRange() {
      const { scale, series } = context.find();
      if (!series.some((s) => s.hasValues())) return null;
      const edges = scaleEdges(scale);
      if (!edges) return null;
      const { read } = rangeValues(scale, series);
      return { from: read(edges.min), to: read(edges.max) };
    },
    setVisibleRange({ from, to }) {
      context.change(() => {
        const { scale, series } = context.find();
        applyScaleOptions(scale, { autoScale: false });
        if (!series.some((s) => s.hasValues())) return;
        const { write } = rangeValues(scale, series);
        holdScale(scale, { min: write(from), max: write(to) });
      });
    },
    setAutoScale: (on) => context.applyOptions({ autoScale: on }),
  };
  return guarded(api, context.assertAlive);
}
