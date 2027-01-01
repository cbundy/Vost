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

interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface Panel {
  id: string;
  /** Its height, header included. */
  size: number;
}

/** What TradeCanvas draws an indicator pane from. */
export interface PanelInfo {
  instanceId: string;
  rect: Rect;
  viewport: Viewport & Record<string, unknown>;
}

interface LayoutManager {
  containerHeight: number;
  setPriceAxisWidth(width: number): void;
  resize(width: number, height: number): void;
  resolve(): { mainChartRect: Rect; panels: { config: Panel; rect: Rect }[] };
  getPanels(): Panel[];
  /** The sizes it shrinks panes to when they take more of the height than it allows. */
  squeezed(panels: unknown[]): Map<string, number>;
  setPanelHeightOnScreen(id: string, size: number): void;
}

interface PaneLayout {
  invalidate(): void;
  resolved(): ReturnType<LayoutManager['resolve']>;
  panels(state: () => unknown): PanelInfo[];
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
  layoutManager: LayoutManager;
  panes: PaneLayout;
  timeAxis: { render(ctx: CanvasRenderingContext2D, ...rest: unknown[]): void };
  /** The viewport the left price axis is drawn from; null while it is not shown. */
  computeLeftViewport(): (Viewport & Record<string, unknown>) | null;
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
  layoutManager: ['setPriceAxisWidth', 'resize', 'resolve', 'getPanels', 'squeezed', 'setPanelHeightOnScreen'],
  panes: ['invalidate', 'resolved', 'panels'],
  timeAxis: ['render'],
};

/**
 * Keeps TradeCanvas from naming its time zone in the time axis' corner: it is told UTC, while the app's formatters write
 * the times in the zone the user picked. No switch turns the name off; it is the axis' one right-aligned text.
 */
export function hideZoneName({ timeAxis }: Internals): void {
  const render = timeAxis.render.bind(timeAxis);
  timeAxis.render = (ctx, ...rest) => {
    const { fillText } = ctx;
    ctx.fillText = (...args) => {
      if (ctx.textAlign !== 'right') fillText.apply(ctx, args);
    };
    try {
      render(ctx, ...rest);
    } finally {
      ctx.fillText = fillText;
    }
  };
}

/** The chart's inside, checked to be what the adapter was written against. */
export function connect(chart: Chart): Internals {
  const inner = chart as unknown as Internals;
  const missing = Object.entries(NEEDED).flatMap(([part, methods]) => {
    const held = (inner as unknown as Record<string, Record<string, unknown> | undefined>)[part];
    return methods.filter((method) => typeof held?.[method] !== 'function').map((method) => `${part}.${method}`);
  });
  for (const method of ['fitPriceScale', 'emitViewportEvents', 'updateViewportAndRender', 'computeLeftViewport'] as const) {
    if (typeof inner[method] !== 'function') missing.push(method);
  }
  if (missing.length) throw new Error(`this TradeCanvas version lacks what the adapter reaches for: ${missing.join(', ')}`);
  return inner;
}
