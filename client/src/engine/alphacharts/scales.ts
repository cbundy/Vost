/**
 * The price scales of a chart of this adapter. alphacharts has a scale only while a series is on it and gives neither
 * its range nor a way to set one, so the adapter keeps each scale's options itself and reads the range off alphacharts'
 * scale object. A range held by hand is handed back to alphacharts through the series' `autoscale` override.
 */
import type { Chart, PriceScaleOptions } from '@alphacharts/core';
import type { IPriceScaleApi, PriceScaleMode } from 'lightweight-charts';
import { fromLog, logFormulaFor } from '../webgl/model/priceScale';
import { copyOptions, type ChartState } from '../webgl/options';
import { defined } from './look';
import type { Pane, Panes } from './panes';

const MODES = ['linear', 'log', 'percent', 'indexed'] as const;
const LOG = 1;
const PERCENT = 2;
const INDEXED = 3;

/** What is read of alphacharts' own scale object, which is not in its public API. */
interface NativeScale {
  /** In display units: prices, their log10, or percentages. */
  min: number;
  max: number;
  /** The price the percentage modes count from. */
  base: number;
  /** False until a range was fitted. */
  ranged: boolean;
  options: PriceScaleOptions;
}

interface Range {
  from: number;
  to: number;
}

export interface ScaleState {
  pane: Pane;
  id: string;
  options: Record<string, any>;
  /** A range held by hand: prices, or percentages in the percentage modes. */
  held: Range | null;
}

export interface ScaleHost {
  chart: Chart;
  panes: Panes;
  options: ChartState;
  assertAlive(): void;
  /** Lays the chart out now if a change is waiting for its frame. */
  sync(): void;
  /** Something changed that the next read has to lay out again. */
  changed(): void;
}

export class Scales {
  /** alphacharts' scales that have had their state, so that one the user has dragged is not reset. */
  private readonly given = new WeakSet<NativeScale>();

  constructor(private readonly host: ScaleHost) {}

  private native(pane: Pane, id: string): NativeScale | undefined {
    const index = this.host.panes.list.indexOf(pane);
    return (this.host.chart as unknown as { panes: { scales: Map<string, NativeScale> }[] }).panes[index]?.scales.get(id);
  }

  private state(pane: Pane, id: string): ScaleState {
    let state = pane.scales.get(id);
    if (!state) {
      const { leftPriceScale, rightPriceScale, overlayPriceScales } = this.host.options;
      const from = id === 'left' ? leftPriceScale : id === 'right' ? rightPriceScale : overlayPriceScales;
      pane.scales.set(id, (state = { pane, id, options: copyOptions(from) as Record<string, any>, held: null }));
    }
    return state;
  }

  private push(state: ScaleState, change: Record<string, any>): void {
    if (!this.native(state.pane, state.id)) return;
    const { mode, autoScale, invertScale, scaleMargins, visible } = change;
    this.host.chart.priceScale(state.id, this.host.panes.list.indexOf(state.pane)).applyOptions(
      defined({
        mode: mode === undefined ? undefined : MODES[mode as PriceScaleMode],
        autoScale,
        invert: invertScale,
        marginTop: scaleMargins?.top,
        marginBottom: scaleMargins?.bottom,
        visible: state.id === 'left' || state.id === 'right' ? visible : undefined,
      }),
    );
  }

  /** Gives alphacharts' scale of a series, which it may have just made, what the adapter holds for it. */
  attach(pane: Pane, id: string): void {
    const native = this.native(pane, id);
    if (!native || this.given.has(native)) return;
    this.given.add(native);
    const state = this.state(pane, id);
    // A range held by hand is kept by fitting: see `fit`.
    this.push(state, { ...state.options, autoScale: state.options.autoScale || !!state.held });
  }

  private apply(state: ScaleState, change: Record<string, any>): void {
    Object.assign(state.options, defined(change), {
      scaleMargins: { ...state.options.scaleMargins, ...change.scaleMargins },
    });
    if (change.autoScale !== undefined) state.held = null;
    this.push(state, change);
    this.host.changed();
  }

  /** `chart.applyOptions({ rightPriceScale })`: every pane's scale of that side. */
  applySide(side: 'left' | 'right', change: Record<string, any>): void {
    this.state(this.host.panes.list[0], side);
    for (const pane of this.host.panes.list) {
      const state = pane.scales.get(side);
      if (state) this.apply(state, change);
    }
  }

  /** The user reset the scale, which gives up a range held by hand. */
  release(pane: Pane, id: string): void {
    const state = pane.scales.get(id);
    if (state) state.held = null;
  }

  /**
   * Holds the range of a scale that is not fitted to its data, which the user may have dragged: only alphacharts' scale
   * object has it, and that does not outlast a move to another pane.
   */
  keep(pane: Pane, id: string): void {
    const native = this.native(pane, id);
    if (!native?.ranged || native.options.autoScale) return;
    const state = this.state(pane, id);
    state.held = this.drawn(state, native);
    state.options.autoScale = false;
  }

  /** The prices to fit the scale to, when its range is held by hand; null to fit the data. */
  fit(pane: Pane, id: string): { low: number; high: number } | null {
    const state = pane.scales.get(id);
    if (!state?.held) return null;
    const { from, to } = state.held;
    const base = this.native(pane, id)?.base ?? 1;
    const price =
      state.options.mode === PERCENT
        ? (value: number) => base * (1 + value / 100)
        : state.options.mode === INDEXED
          ? (value: number) => (base * value) / 100
          : (value: number) => value;
    return { low: price(from), high: price(to) };
  }

  /** The range drawn, in lightweight-charts' terms: prices (on a log scale too), or percentages. */
  private range(state: ScaleState): Range | null {
    this.host.sync();
    const native = this.native(state.pane, state.id);
    if (!native?.ranged) return state.held && { ...state.held };
    return this.drawn(state, native);
  }

  private drawn(state: ScaleState, native: NativeScale): Range {
    const value = state.options.mode === LOG ? (v: number) => 10 ** v : (v: number) => v;
    return { from: value(native.min), to: value(native.max) };
  }

  api(pane: Pane, id: string): IPriceScaleApi {
    const state = this.state(pane, id);
    const alive = () => this.host.assertAlive();
    const api = {
      applyOptions: (change: Record<string, any>) => {
        alive();
        this.apply(state, change);
      },
      options: () => {
        alive();
        const drawn = this.native(pane, id)?.options.autoScale;
        return { ...copyOptions(state.options), autoScale: state.held ? false : (drawn ?? state.options.autoScale) };
      },
      width: () => {
        alive();
        if ((id !== 'left' && id !== 'right') || !state.options.visible) return 0;
        this.host.sync();
        return this.host.chart.priceAxisWidth(id);
      },
      setVisibleRange: ({ from, to }: Range) => {
        alive();
        // As lightweight-charts 5.2.1, which `lib/priceScaleMode.ts` relies on: a log scale takes its own log values.
        if (state.options.mode === LOG) {
          const drawn = this.range(state);
          const formula = logFormulaFor({ minValue: drawn?.from ?? 0, maxValue: drawn?.to ?? 1 });
          [from, to] = [fromLog(from, formula), fromLog(to, formula)];
        }
        state.held = { from, to };
        state.options.autoScale = false;
        // alphacharts asks the series' override only while it fits.
        this.push(state, { autoScale: true });
        this.host.changed();
      },
      getVisibleRange: () => {
        alive();
        return this.range(state);
      },
      setAutoScale: (on: boolean) => {
        alive();
        this.apply(state, { autoScale: on });
      },
    };
    return api as unknown as IPriceScaleApi;
  }
}
