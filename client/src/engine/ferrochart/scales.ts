/**
 * The price scales of a pane. FerroChart has one to a pane and fits it itself, so the adapter holds every scale, the
 * right one included, fits each with the model's `PriceScale`, and hands FerroChart the right one's range outright. A
 * series on another scale is drawn on the right one: its values are mapped to the prices there that sit at the height
 * its own scale gives them.
 */
import type { FerroChart } from '@ferrochart/core';
import { PriceScale, type PriceScaleEnv, type PriceSource } from '../webgl/model/priceScale';
import { merge, PriceScaleMode, type PriceScaleOptions } from '../webgl/model/types';
import type { ValueMap } from './data';
import { PRICE_SCALE_MODES } from './look';

export interface ScaledSeries extends PriceSource {
  priceScaleId(): string;
}

/** A range laid over a pane's height, its margins as shares of it. */
interface Laid {
  lo: number;
  hi: number;
  above: number;
  below: number;
  inverted: boolean;
}

/** What FerroChart's scale of a pane is to be. */
export interface Drawn extends Omit<Laid, 'lo' | 'hi'> {
  mode: PriceScaleMode;
  /** In the units FerroChart takes: prices, or percentages in its percent modes. Null leaves it to fit. */
  range: { low: number; high: number } | null;
  autoScale: boolean;
}

/** Where a series' values go on FerroChart's scale, and back. */
export interface Mapping {
  /** Equal keys draw the same. */
  key: string;
  draw: ValueMap;
  read: ValueMap;
  /** The series is on another scale than the right one. */
  overlaid: boolean;
}

const IDENTITY: Mapping = { key: '', draw: (value) => value, read: (value) => value, overlaid: false };

/** The share of the height, from the top, at which `value` is. */
function share({ lo, hi, above, below, inverted }: Laid, value: number): number {
  const up = ((value - lo) / (hi - lo)) * (1 - above - below);
  return inverted ? above + up : 1 - below - up;
}

function unshare({ lo, hi, above, below, inverted }: Laid, at: number): number {
  return lo + (hi - lo) * ((inverted ? at - above : 1 - below - at) / (1 - above - below));
}

/** FerroChart refuses margins that leave no height. */
function margins(above: number, below: number): { above: number; below: number } {
  const most = 0.999;
  const held = (margin: number) => Math.min(Math.max(margin, 0), most);
  const [top, bottom] = [held(above), held(below)];
  const over = (top + bottom) / most;
  return over > 1 ? { above: top / over, below: bottom / over } : { above: top, below: bottom };
}

/** FerroChart takes only a range with room in it, and a positive one on a log scale. */
function drawable(mode: PriceScaleMode, low: number, high: number): { low: number; high: number } {
  if (mode === PriceScaleMode.Logarithmic) {
    if (!(high > 0)) return { low: 1, high: 10 };
    if (!(low > 0)) low = high * 1e-6;
    return low < high ? { low, high } : { low: low / 2, high: high * 2 };
  }
  return low < high ? { low, high } : { low: low - 0.5, high: high + 0.5 };
}

const close = (a: number, b: number) => Math.abs(a - b) <= 1e-9 * Math.max(Math.abs(a), Math.abs(b), 1e-9);

export class PaneScales {
  private readonly scales = new Map<string, PriceScale>();
  /** What FerroChart's scale was last told. */
  private told: Drawn | null = null;
  /** What it is to be as of the last `refit`. */
  drawn: Drawn | null = null;

  constructor(
    private readonly env: PriceScaleEnv,
    right: PriceScaleOptions,
    /** What a new scale other than the right one starts from. */
    private readonly overlay: () => PriceScaleOptions,
  ) {
    this.scales.set('right', new PriceScale('right', right, env));
  }

  get right(): PriceScale {
    return this.scales.get('right')!;
  }

  get(id: string): PriceScale | undefined {
    return this.scales.get(id);
  }

  overlays(): PriceScale[] {
    return [...this.scales.values()].filter((scale) => scale !== this.right);
  }

  attach(series: ScaledSeries): void {
    const id = series.priceScaleId();
    let scale = this.scales.get(id);
    if (!scale) this.scales.set(id, (scale = new PriceScale(id, merge({} as PriceScaleOptions, this.overlay()), this.env)));
    scale.addSource(series);
  }

  /** Takes the series off the scale `id`; a scale other than the right one goes with its last series. */
  detach(series: ScaledSeries, id = series.priceScaleId()): void {
    const scale = this.scales.get(id)!;
    scale.removeSource(series);
    if (id !== 'right' && scale.isUnused()) this.scales.delete(id);
  }

  /** Fits every scale to a pane of this height, and works out what FerroChart's is to be. */
  refit(height: number): void {
    for (const scale of this.scales.values()) scale.setHeight(height);
    const right = this.right;
    const { mode, invertScale, autoScale, scaleMargins } = right.options();
    const shared = this.scales.size > 1;
    // FerroChart measures percentages from each series' own first value, so no value it is given can be placed at a
    // chosen height there. With other scales in the pane it gets a plain scale of percentages, and every series of the
    // right scale is converted here.
    const drawnMode = shared && right.isPercent() ? PriceScaleMode.Normal : mode;
    const extent = right.extent();
    let range: Drawn['range'] = null;
    if (extent) {
      const { minValue, maxValue } = extent.range;
      const price = (value: number) => (mode === PriceScaleMode.Logarithmic ? right.fromUnit(value, 0) : value);
      range = drawable(drawnMode, price(minValue), price(maxValue));
    } else if (shared) {
      // Nothing on the right scale, which the others still need to be drawn on.
      range = drawable(drawnMode, 1, 10);
    }
    const asked = extent ?? {
      above: invertScale ? scaleMargins.bottom : scaleMargins.top,
      below: invertScale ? scaleMargins.top : scaleMargins.bottom,
    };
    this.drawn = { mode: drawnMode, range, autoScale, inverted: invertScale, ...margins(asked.above, asked.below) };
  }

  /** Tells FerroChart the last `refit`, if it differs from what it was told. */
  apply(fc: FerroChart, pane: number): void {
    const next = this.drawn!;
    if (JSON.stringify(next) === JSON.stringify(this.told)) return;
    const { mode, inverted, above, below, range, autoScale } = next;
    fc.applyPriceScaleOptions(
      {
        mode: PRICE_SCALE_MODES[mode],
        inverted,
        margins: inverted ? { top: below, bottom: above } : { top: above, bottom: below },
        // A range turns fitting off, and FerroChart refuses the two together.
        ...(range ? { range } : { autoScale }),
      },
      pane,
    );
    this.told = next;
  }

  /**
   * Takes over what the user did to FerroChart's scale since it was last told: an axis drag or zoom holds the range,
   * an axis reset fits it again. FerroChart also moves a range it was given when the pane is dragged, which leaves a
   * fitted scale alone in lightweight-charts: after a gesture in the plot a move counts only on a held scale.
   */
  adopt(fc: FerroChart, pane: number, inPlot: boolean): void {
    const told = this.told?.range;
    if (!told) return;
    const { autoScale, range } = fc.priceScale(pane);
    const right = this.right;
    if (autoScale) right.setAutoScale(true);
    else if (!range || (close(range.low, told.low) && close(range.high, told.high))) return;
    else if ((!inPlot || !right.options().autoScale) && !right.isPercent()) {
      const held = (price: number) => (this.told!.mode === PriceScaleMode.Logarithmic ? right.toUnit(price, 0) : price);
      right.setVisibleRange({ from: held(range.low), to: held(range.high) });
    }
    // FerroChart no longer shows what it was told.
    this.told = null;
  }

  /** How a series' values are drawn; null while there is nothing to place them with. */
  mapping(series: ScaledSeries): Mapping | null {
    const right = this.right;
    const drawn = this.drawn;
    const scale = this.scales.get(series.priceScaleId());
    if (!drawn || !scale) return null;
    const first = scale.isPercent() ? series.firstValue()?.value : 0;
    if (scale === right) {
      if (drawn.mode === right.options().mode) return IDENTITY;
      if (first === undefined) return null;
      return {
        key: `percent ${right.options().mode} ${first}`,
        draw: (price) => right.toUnit(price, first),
        read: (value) => right.fromUnit(value, first),
        overlaid: false,
      };
    }
    const extent = scale.extent();
    if (!extent || !drawn.range || first === undefined) return null;
    const { minValue: lo, maxValue: hi } = extent.range;
    const { mode, invertScale: inverted } = scale.options();
    const own: Laid = { lo, hi, inverted, ...margins(extent.above, extent.below) };
    const onto = laid(drawn);
    const log = drawn.mode === PriceScaleMode.Logarithmic;
    return {
      key: JSON.stringify([mode, first, own, onto, log]),
      draw: (price) => {
        const value = unshare(onto, share(own, scale.toUnit(price, first)));
        return log ? Math.exp(value) : value;
      },
      read: (value) => scale.fromUnit(unshare(own, share(onto, log ? Math.log(value) : value)), first),
      overlaid: true,
    };
  }

  /**
   * A series' price as the right scale's labels show it, which are also the units FerroChart's crosshair reports:
   * prices, or percentages in the percent modes.
   */
  drawnValue(series: ScaledSeries, price: number): number | null {
    return this.valuesOf(series)?.(price) ?? null;
  }

  /** `drawnValue` of one series, which works out its mapping once for however many prices. */
  private valuesOf(series: ScaledSeries): ValueMap | null {
    const mapping = this.mapping(series);
    const drawn = this.drawn;
    if (!mapping || !drawn) return null;
    if (!isPercent(drawn.mode)) return mapping.draw;
    const first = series.firstValue();
    return first ? (price) => this.right.toUnit(mapping.draw(price), first.value) : null;
  }

  /** The y at which FerroChart draws one of the values of its scale, in a pane of this height. */
  valueToY(value: number, height: number): number | null {
    const drawn = this.drawn;
    if (!drawn?.range) return null;
    const y = height * share(laid(drawn), drawn.mode === PriceScaleMode.Logarithmic ? Math.log(value) : value);
    return Number.isFinite(y) ? y : null;
  }

  yToValue(y: number, height: number): number | null {
    const drawn = this.drawn;
    if (!drawn?.range || !height) return null;
    const at = unshare(laid(drawn), y / height);
    return drawn.mode === PriceScaleMode.Logarithmic ? Math.exp(at) : at;
  }

  /** The y of a series' price in a pane of this height, as FerroChart draws it. */
  priceToY(series: ScaledSeries, price: number, height: number): number | null {
    return this.yOf(series, height)?.(price) ?? null;
  }

  /** `priceToY` of one series, for drawing all of it. */
  yOf(series: ScaledSeries, height: number): ((price: number) => number | null) | null {
    const value = this.valuesOf(series);
    return value && ((price) => this.valueToY(value(price), height));
  }

  yToPrice(series: ScaledSeries, y: number, height: number): number | null {
    const mapping = this.mapping(series);
    let value = this.yToValue(y, height);
    if (!mapping || value === null) return null;
    if (isPercent(this.drawn!.mode)) {
      const first = series.firstValue();
      if (!first) return null;
      value = this.right.fromUnit(value, first.value);
    }
    const price = mapping.read(value);
    return Number.isFinite(price) ? price : null;
  }
}

const isPercent = (mode: PriceScaleMode) => mode === PriceScaleMode.Percentage || mode === PriceScaleMode.IndexedTo100;

/** FerroChart's scale as it places a value: a log scale by the logarithm of it. */
function laid({ mode, range, above, below, inverted }: Drawn): Laid {
  const at = (value: number) => (mode === PriceScaleMode.Logarithmic ? Math.log(value) : value);
  return { lo: at(range!.low), hi: at(range!.high), above, below, inverted };
}
