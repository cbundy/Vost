/**
 * The price pane's scale on TapeDelta: its mode, auto scale, margins and range. One object serves
 * `chart.priceScale('right', 0)` and the drawn series' `priceScale()`, and it alone sets TapeDelta's margins: the ones
 * asked for, widened by the room the drawn series' `autoscaleInfoProvider` asks. What is asked before the engine is there
 * is handed over when it is.
 */
import { PriceScaleMode, type AutoscaleInfoProvider, type IPriceScaleApi, type PriceScaleOptions } from 'lightweight-charts';
import type { ChartEngine as Engine, PriceScaleMargins, PriceScaleMode as EngineMode } from 'kline-orderbook-chart';
import { fromLog, logFormulaFor } from '../webgl/model/priceScale';
import { fitMargins } from './autoscale';
import type { Handle } from './handle';
import { visibleBars, visibleExtent, type Bars } from './mainSeries';

const MODES: Record<PriceScaleMode, EngineMode> = {
  [PriceScaleMode.Normal]: 'linear',
  [PriceScaleMode.Logarithmic]: 'log',
  [PriceScaleMode.Percentage]: 'percent',
  [PriceScaleMode.IndexedTo100]: 'indexed',
};
const LIBRARY_MODES: Record<EngineMode, PriceScaleMode> = {
  linear: PriceScaleMode.Normal,
  log: PriceScaleMode.Logarithmic,
  percent: PriceScaleMode.Percentage,
  indexed: PriceScaleMode.IndexedTo100,
};

type Range = { from: number; to: number };

export interface MainPriceScale {
  api: IPriceScaleApi;
  /** Called when the engine is there, holds the bars and has drawn them. */
  ready(engine: Engine): void;
  /** Called after the bars were replaced. */
  barsChanged(): void;
  /** Whose room the scale makes; null once the drawn series is gone. */
  setProvider(provider: (() => AutoscaleInfoProvider | undefined) | null): void;
  /** Sets the margins anew, as the room asked and the data in view have it. */
  fit(): void;
}

export function makePriceScale(handle: Handle, bars: Bars, width: () => number): MainPriceScale {
  let asked = { autoScale: true, mode: PriceScaleMode.Normal, invertScale: false, visible: true, scaleMargins: { top: 0.2, bottom: 0.1 } };
  /** TapeDelta keeps its own margins until the app asks for some. */
  let margins: PriceScaleMargins | null = null;
  let applied: PriceScaleMargins | null = null;
  let provider: (() => AutoscaleInfoProvider | undefined) | null = null;
  /** Auto scale was turned off with no bars to hold: it is turned off once they are there. */
  let hold = false;

  /** The engine, once it has bars to place prices by. */
  const live = () => {
    const engine = handle.engine();
    return engine && bars.times.length ? engine : null;
  };

  function fit(): void {
    const engine = handle.engine();
    if (!engine) return;
    const asks = provider?.();
    applied = fitMargins(engine, asks, asks ? visibleExtent(engine, bars) : null, margins, applied);
  }

  /** A percentage, or a figure from 100, in the modes that count from the first close in view; a price in the others. */
  function convert(engine: Engine, price: number, toShown: boolean): number {
    const mode = LIBRARY_MODES[engine.getPriceScale()];
    if (mode !== PriceScaleMode.Percentage && mode !== PriceScaleMode.IndexedTo100) return price;
    const base = visibleBars(engine, bars)[0]?.close;
    if (!base) return price;
    const from = mode === PriceScaleMode.Percentage ? 100 : 0;
    return toShown ? (price / base) * 100 - from : (base * (price + from)) / 100;
  }

  function range(): Range | null {
    const engine = live();
    const shown = engine?.getVisibleRange();
    return shown ? { from: convert(engine!, shown.priceLow, true), to: convert(engine!, shown.priceHigh, true) } : null;
  }

  function setVisibleRange({ from, to }: Range): void {
    const engine = live();
    if (!engine) return;
    // As lightweight-charts 5.2.1, which `lib/priceScaleMode.ts` relies on: a log scale takes its own log values. Their
    // formula is the data's, which a range held by hand does not change.
    if (engine.getPriceScale() === 'log') {
      const data = visibleExtent(engine, bars) ?? { min: 0, max: 1 };
      const formula = logFormulaFor({ minValue: data.min, maxValue: data.max });
      [from, to] = [fromLog(from, formula), fromLog(to, formula)];
    }
    engine.setPriceRange(convert(engine, from, false), convert(engine, to, false));
    asked.autoScale = false;
  }

  function setMode(engine: Engine, mode: PriceScaleMode): void {
    if (engine.getPriceScale() === MODES[mode]) return;
    // TapeDelta turns auto scale back on with a new mode; the library keeps a scale held by hand as it was.
    const held = live() && !engine.getYAutoScale() ? engine.getVisibleRange() : null;
    engine.setPriceScale(MODES[mode]);
    if (held) engine.setPriceRange(held.priceLow, held.priceHigh);
  }

  function setAutoScale(on: boolean): void {
    asked.autoScale = on;
    hold = !on && !live();
    if (!hold) handle.engine()?.setYAutoScale(on);
  }

  function applyOptions(next: Partial<typeof asked>): void {
    asked = { ...asked, ...next, scaleMargins: { ...asked.scaleMargins, ...next.scaleMargins } };
    if (next.scaleMargins) margins = { ...asked.scaleMargins };
    const engine = handle.engine();
    if (engine && next.mode !== undefined) setMode(engine, next.mode);
    if (next.autoScale !== undefined) setAutoScale(next.autoScale);
    fit();
  }

  const api = {
    applyOptions,
    // What the user does on the axis shows here: a drag turns auto scale off.
    options(): PriceScaleOptions {
      const engine = handle.engine();
      return {
        ...asked,
        ...(engine && { mode: LIBRARY_MODES[engine.getPriceScale()] }),
        ...(live() && { autoScale: live()!.getYAutoScale() }),
      } as PriceScaleOptions;
    },
    width,
    setVisibleRange,
    getVisibleRange: range,
    setAutoScale,
  };

  return {
    api: api as unknown as IPriceScaleApi,
    ready(engine) {
      setMode(engine, asked.mode);
      fit();
      this.barsChanged();
    },
    barsChanged() {
      const engine = live();
      if (!engine || !hold) return;
      hold = false;
      engine.setYAutoScale(false);
    },
    setProvider(next) {
      provider = next;
    },
    fit,
  };
}
