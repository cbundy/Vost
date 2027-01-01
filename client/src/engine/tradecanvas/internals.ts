/**
 * Everything the adapter reaches into TradeCanvas for that its public types do not give, on `@tradecanvas/chart` 3.19.0.
 * TradeCanvas converts no price or time to a pixel, takes no bar spacing or price range and tells the visible range only
 * in whole bars, so the adapter works its viewport itself. A new version can rename any of these: `connect` throws when
 * one is gone. `docs/spikes/tradecanvas/README.md` section 2 has what each is for and the risk of it.
 */
import type { Chart } from '@tradecanvas/chart';

type Viewport = Parameters<typeof import('@tradecanvas/chart').priceToY>[1];

export interface InnerViewport {
  /** The geometry every drawing reads, as the public `priceToY` and `barIndexToX` take it. */
  getState(): Viewport & { offset: number; barWidth: number; barSpacing: number };
  /** Writes through to the state; `invalidate` drops the copy `getState` answers with. */
  state: { offset: number };
  invalidate(): void;
  applyUnit(pixelsPerBar: number): void;
  updateVisibleRange(): void;
  setPriceRange(min: number, max: number): void;
  setPriceAxisWidth(width: number): void;
  setRightMargin(bars: number): void;
  /** The limits of the bar spacing, which the adapter replaces with lightweight-charts'. */
  minUnit(): number;
  maxUnit(): number;
}

interface PointerHandlers {
  panHandler: unknown;
  zoomHandler: unknown;
  axisDragHandler: unknown;
  setAltClickHandler(handler: null): void;
  setMeasureHandlers(handlers: null): void;
  setBoxSelectHandlers(handlers: null): void;
}

export interface Internals {
  viewport: InnerViewport;
  priceFit: {
    isAuto(): boolean;
    hold(): void;
    snapshot(): object;
    restore(snapshot: object): void;
  };
  interactionManager: PointerHandlers;
  layoutManager: { setPriceAxisWidth(width: number): void };
  panes: { invalidate(): void };
  priceAxisWidth: number;
  /** Called to fit the price scale, whenever it is not held. */
  fitPriceScale(): void;
  /** Called after every change of the view, the user's included. */
  emitViewportEvents(): void;
  updateViewportAndRender(): void;
}

const NEEDED: Record<string, string[]> = {
  viewport: ['getState', 'invalidate', 'applyUnit', 'updateVisibleRange', 'setPriceRange', 'setPriceAxisWidth', 'setRightMargin', 'minUnit', 'maxUnit'],
  priceFit: ['isAuto', 'hold', 'snapshot', 'restore'],
  interactionManager: ['setAltClickHandler', 'setMeasureHandlers', 'setBoxSelectHandlers'],
  layoutManager: ['setPriceAxisWidth'],
  panes: ['invalidate'],
};

/** The chart's inside, checked to be what the adapter was written against. */
export function connect(chart: Chart): Internals {
  const inner = chart as unknown as Internals;
  const missing = Object.entries(NEEDED).flatMap(([part, methods]) => {
    const held = (inner as unknown as Record<string, Record<string, unknown> | undefined>)[part];
    return methods.filter((method) => typeof held?.[method] !== 'function').map((method) => `${part}.${method}`);
  });
  for (const method of ['fitPriceScale', 'emitViewportEvents', 'updateViewportAndRender'] as const) {
    if (typeof inner[method] !== 'function') missing.push(method);
  }
  if (missing.length) throw new Error(`this TradeCanvas version lacks what the adapter reaches for: ${missing.join(', ')}`);
  return inner;
}
