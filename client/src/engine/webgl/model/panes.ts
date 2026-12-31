/** Panes: the price scales each one holds, their series, and how they share the chart's height. */
import { DEFAULT_PRICE_SCALE_OPTIONS, PriceScale, type PriceScaleEnv, type PriceSource } from './priceScale.ts';
import type { PriceScaleOptions } from './types.ts';

export const SEPARATOR_HEIGHT = 1;
export const DEFAULT_STRETCH_FACTOR = 1;
/** As small as dragging a separator makes a pane. */
export const MIN_PANE_HEIGHT = 30;

/** The chart-level options new price scales start from. */
export interface ScaleDefaults {
  left(): PriceScaleOptions;
  right(): PriceScaleOptions;
  overlay(): PriceScaleOptions;
}

export interface PaneMember extends PriceSource {
  priceScaleId(): string;
}

export class Pane<S extends PaneMember = PaneMember> {
  /** Bottom of the z-order first. */
  series: S[] = [];
  private stretch = DEFAULT_STRETCH_FACTOR;
  private heightPx = 0;
  private readonly scales = new Map<string, PriceScale>();
  private readonly attached = new Map<S, PriceScale>();

  constructor(
    private readonly env: PriceScaleEnv,
    private readonly defaults: ScaleDefaults,
    /** Called when the pane asks for another share of the height. */
    private readonly resized: () => void = () => {},
    readonly preserveEmptyPane = false,
  ) {
    this.scales.set('left', new PriceScale('left', defaults.left(), env));
    this.scales.set('right', new PriceScale('right', defaults.right(), env));
  }

  /** `left`, `right`, or an overlay scale some series of this pane is on; null otherwise. */
  priceScale(id: string): PriceScale | null {
    return this.scales.get(id) ?? null;
  }

  priceScales(): PriceScale[] {
    return [...this.scales.values()];
  }

  scaleOf(series: S): PriceScale {
    return this.attached.get(series)!;
  }

  attach(series: S): void {
    const id = series.priceScaleId();
    let scale = this.scales.get(id);
    if (!scale) {
      // An overlay scale is its own, drawn without an axis.
      scale = new PriceScale(id, { ...this.defaults.overlay(), visible: true, autoScale: true }, this.env);
      scale.setHeight(this.heightPx);
      this.scales.set(id, scale);
    }
    this.series.push(series);
    this.attached.set(series, scale);
    scale.addSource(series);
  }

  detach(series: S): void {
    const scale = this.attached.get(series);
    if (!scale) return;
    this.series = this.series.filter((s) => s !== series);
    this.attached.delete(series);
    scale.removeSource(series);
    if (scale.isUnused() && scale.id !== 'left' && scale.id !== 'right') this.scales.delete(scale.id);
  }

  /**
   * The scale that stands for the pane, which the crosshair reads and a vertical drag moves: the preferred side when it
   * is shown and used, else the other, else the first series' own.
   */
  defaultPriceScale(preferred: string): PriceScale {
    const [first, second] = [preferred === 'left' ? 'left' : 'right', preferred === 'left' ? 'right' : 'left'].map((id) => this.scales.get(id)!);
    const shown = [first, second].find((s) => s.options().visible && !s.isUnused());
    if (shown) return shown;
    if (this.series.length) return this.scaleOf(this.series[0]);
    return first.options().visible || !second.options().visible ? first : second;
  }

  getStretchFactor(): number {
    return this.stretch;
  }

  setStretchFactor(factor: number): void {
    this.stretch = factor;
    this.resized();
  }

  getHeight(): number {
    return this.heightPx;
  }

  setHeight(height: number): void {
    this.heightPx = height;
    for (const scale of this.scales.values()) scale.setHeight(height);
  }
}

/**
 * A drag of the boundary between two neighbouring panes: it takes how far the pointer moved down since now and shares
 * their two stretch factors accordingly, each pane keeping `MIN_PANE_HEIGHT`. Null when they are too small to.
 */
export function paneResize(top: Pane, bottom: Pane): ((dy: number) => void) | null {
  const stretch = top.getStretchFactor() + bottom.getStretchFactor();
  const perPixel = stretch / (top.getHeight() + bottom.getHeight());
  const least = MIN_PANE_HEIGHT * perPixel;
  if (!(stretch > least * 2)) return null;
  const start = top.getStretchFactor();
  return (dy) => {
    const next = Math.min(Math.max(start + dy * perPixel, least), stretch - least);
    top.setStretchFactor(next);
    bottom.setStretchFactor(stretch - next);
  };
}

export interface LayoutInput {
  width: number;
  height: number;
  stretchFactors: readonly number[];
  /** What the price axes and the time axis need, measured from their text; 0 when hidden. */
  leftAxisWidth: number;
  rightAxisWidth: number;
  timeAxisHeight: number;
  pixelRatio: number;
}

export interface Layout {
  paneWidth: number;
  leftAxisWidth: number;
  rightAxisWidth: number;
  timeAxisHeight: number;
  panes: Array<{ top: number; height: number }>;
}

const even = (v: number) => v + (v % 2);

/** Splits the height between the panes by stretch factor, on whole device pixels, with a separator between two. */
export function layoutPanes(input: LayoutInput): Layout {
  const { width, height, stretchFactors, pixelRatio } = input;
  const leftAxisWidth = even(input.leftAxisWidth);
  const rightAxisWidth = even(input.rightAxisWidth);
  const timeAxisHeight = even(input.timeAxisHeight);
  const others = SEPARATOR_HEIGHT * Math.max(0, stretchFactors.length - 1) + timeAxisHeight;
  const total = height < others ? 0 : height - others;
  const perStretch = total / stretchFactors.reduce((sum, f) => sum + f, 0);
  const panes: Layout['panes'] = [];
  let used = 0;
  let top = 0;
  stretchFactors.forEach((factor, i) => {
    const exact =
      i === stretchFactors.length - 1
        ? Math.ceil((total - used) * pixelRatio) / pixelRatio
        : Math.round(factor * perStretch * pixelRatio) / pixelRatio;
    const paneHeight = Math.max(exact, 2);
    used += paneHeight;
    panes.push({ top, height: paneHeight });
    top += paneHeight + SEPARATOR_HEIGHT;
  });
  return { paneWidth: Math.max(width - leftAxisWidth - rightAxisWidth, 0), leftAxisWidth, rightAxisWidth, timeAxisHeight, panes };
}

export const defaultScaleOptions = (visible: boolean): PriceScaleOptions => ({
  ...DEFAULT_PRICE_SCALE_OPTIONS,
  scaleMargins: { ...DEFAULT_PRICE_SCALE_OPTIONS.scaleMargins },
  visible,
});
