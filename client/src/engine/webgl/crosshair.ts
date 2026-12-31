/**
 * The crosshair and the events about it, built as lightweight-charts 5.2.1 builds them: where it is, snapped to a bar
 * and by magnet to a price, what is under it, and who is told. `render/crosshairOverlay.ts` draws it.
 */
import { CrosshairMode, type ISeriesApi, type MouseEventParams, type SeriesType, type Time, type TouchMouseEventData } from 'lightweight-charts';
import { hitTestPane, type SeriesHit } from './hitTest';
import type { ChartModel, Series } from './model/chartModel';
import type { Pane } from './model/panes';
import { Listeners } from './model/types';
import type { ChartState } from './options';

type Api = ISeriesApi<SeriesType, Time>;
export type Handler = (param: MouseEventParams<Time>) => void;

export interface CrosshairPosition {
  pane: Pane<Series>;
  /** The bar under the pointer, whose middle the vertical line is at; NaN with no bars. */
  index: number;
  x: number;
  /** After the magnet; NaN in a pane with nothing to measure a price by. */
  y: number;
  price: number;
}

interface Env {
  model: ChartModel;
  options: ChartState;
  ensureLayout(): void;
  seriesApi(series: Series): Api;
  /** The crosshair looks different. */
  repaint(): void;
}

interface Where {
  pane: Pane<Series> | null;
  index: number | null;
  point?: { x: number; y: number };
  sourceEvent?: TouchMouseEventData;
}

export function createCrosshair({ model, options, ensureLayout, seriesApi, repaint }: Env) {
  const moved = new Listeners<[MouseEventParams<Time>]>();
  const clicked = new Listeners<[MouseEventParams<Time>]>();
  const doubleClicked = new Listeners<[MouseEventParams<Time>]>();
  /** Where the pointer (or the app) put it, before any snapping; null while there is no crosshair. */
  let origin: { pane: Pane<Series>; x: number; y: number } | null = null;
  let position: CrosshairPosition | null = null;
  let hovered: SeriesHit | null = null;

  const paneAlive = (pane: Pane<Series>) => model.panes().includes(pane);

  /** The hovered series, unless it has since left the chart. */
  const stillHovered = () => (hovered && model.panes().some((p) => p.series.includes(hovered!.series)) ? hovered : null);

  /** The price the magnet modes hold the line at: the nearest of the bar's values, in pixels, of any series in view. */
  function magnet(price: number, index: number, pane: Pane<Series>): number {
    const { mode } = options.crosshair;
    if (mode === CrosshairMode.Normal) return price;
    const scale = pane.defaultPriceScale(options.defaultVisiblePriceScaleId);
    const first = scale.firstValue();
    if (first === null) return price;
    const y = scale.priceToCoordinate(price, first);
    let nearest: number | null = null;
    for (const series of pane.series) {
      const id = series.priceScaleId();
      if ((id !== 'left' && id !== 'right') || !series.visible()) continue;
      const own = series.priceScale();
      const row = own.isEmpty() ? null : series.source.rowByIndex(index);
      const base = series.firstValue();
      if (!row || !base) continue;
      const values = mode === CrosshairMode.MagnetOHLC ? [row.open, row.high, row.low, row.close] : [row.close];
      for (const value of values) {
        const at = own.priceToCoordinate(value, base.value);
        if (nearest === null || Math.abs(at - y) < Math.abs(nearest - y)) nearest = at;
      }
    }
    return nearest === null ? price : scale.coordinateToPrice(nearest, first);
  }

  /** Where the crosshair is for `origin`, in the view as it now is. */
  function place(at: { pane: Pane<Series>; x: number; y: number }): CrosshairPosition {
    const time = model.timeScale();
    const visible = time.visibleStrictRange();
    let index = time.coordinateToLogical(at.x) ?? NaN;
    if (visible) index = Math.min(Math.max(visible.from, index), visible.to);
    const scale = at.pane.defaultPriceScale(options.defaultVisiblePriceScaleId);
    const first = scale.firstValue();
    const placeable = first !== null && !scale.isEmpty();
    const price = placeable ? magnet(scale.coordinateToPrice(at.y, first), index, at.pane) : NaN;
    return {
      pane: at.pane,
      index,
      x: Number.isNaN(index) ? NaN : (time.logicalToCoordinate(index) ?? NaN),
      y: placeable ? scale.priceToCoordinate(price, first) : NaN,
      price,
    };
  }

  function param({ pane, index, point, sourceEvent }: Where): MouseEventParams<Time> {
    const logical = index === null || Number.isNaN(index) ? undefined : index;
    const seriesData = new Map<Api, unknown>();
    if (logical !== undefined) {
      for (const series of model.panes().flatMap((p) => p.series)) {
        const row = series.source.rowByIndex(logical);
        if (row) seriesData.set(seriesApi(series), { ...row.item });
      }
    }
    const found = pane ? model.panes().indexOf(pane) : -1;
    const paneIndex = found < 0 ? undefined : found;
    const hit = stillHovered();
    const hoveredSeries = hit ? seriesApi(hit.series) : undefined;
    return {
      time: (logical === undefined ? undefined : (model.timeScale().indexToTime(logical) ?? undefined)) as Time | undefined,
      logical,
      point,
      paneIndex,
      hoveredSeries,
      hoveredObjectId: undefined,
      hoveredInfo: hit
        ? { type: hit.type, sourceKind: 'series', objectKind: hit.type === 'price-line' ? 'custom-price-line' : 'series', series: hoveredSeries, objectId: undefined, paneIndex }
        : undefined,
      seriesData,
      sourceEvent,
    } as unknown as MouseEventParams<Time>;
  }

  /** Tells the move subscribers where it is, or that it has gone. */
  function report(sourceEvent?: TouchMouseEventData): void {
    if (!moved.size) return;
    moved.fire(
      param(
        origin && position
          ? { pane: origin.pane, index: position.index, point: { x: origin.x, y: origin.y }, sourceEvent }
          : { pane: null, index: null },
      ),
    );
  }

  function set(pane: Pane<Series>, x: number, y: number): void {
    origin = { pane, x, y };
    position = place(origin);
    repaint();
  }

  function hide(): void {
    origin = null;
    position = null;
    repaint();
  }

  /** Re-applies the position to a view that may have changed; true when it came out elsewhere. */
  function reapply(): boolean {
    if (!origin) return false;
    ensureLayout();
    if (!paneAlive(origin.pane)) {
      hide();
      return false;
    }
    const before = position!;
    position = place(origin);
    return (['index', 'x', 'y', 'price'] as const).some((key) => !Object.is(before[key], position![key]));
  }

  function fireAt(list: typeof clicked, pane: Pane<Series>, x: number, y: number, sourceEvent: TouchMouseEventData): void {
    if (list.size) list.fire(param({ pane, index: model.timeScale().coordinateToLogical(x), point: { x, y }, sourceEvent }));
  }

  return {
    position: (): CrosshairPosition | null => (origin && paneAlive(origin.pane) ? position : null),

    /** The pointer is over `pane` at `x`, `y`; a drag may have taken it past the edges, where it stays. */
    move(pane: Pane<Series>, x: number, y: number, sourceEvent: TouchMouseEventData): void {
      ensureLayout();
      const clampedX = Math.max(0, Math.min(x, model.timeScale().width() - 1));
      const clampedY = Math.max(0, Math.min(y, pane.getHeight() - 1));
      set(pane, clampedX, clampedY);
      hovered = hitTestPane(model, pane, clampedX, clampedY);
      report(sourceEvent);
    },

    /** The pointer left the panes. */
    leave(): void {
      hovered = null;
      hide();
      report();
    },

    /** `chart.setCrosshairPosition`: at a price of a series and a time, telling the move subscribers at once. */
    setPosition(price: number, time: number, series: Series): void {
      ensureLayout();
      const pane = model.paneOf(series);
      const scale = pane.defaultPriceScale(options.defaultVisiblePriceScaleId);
      const first = scale.firstValue();
      const index = model.timeScale().timeToIndex(time, true);
      if (first === null || index === null) return;
      set(pane, model.timeScale().logicalToCoordinate(index) ?? 0, scale.priceToCoordinate(price, first));
      report();
    },

    /** The data or the view moved under the pointer: the move subscribers hear what is there now. */
    refresh(): void {
      reapply();
      if (origin) report();
    },

    /** Before a frame: like `refresh`, but only when something did move. */
    sync(): void {
      if (reapply()) report();
    },

    click: (pane: Pane<Series>, x: number, y: number, sourceEvent: TouchMouseEventData) => fireAt(clicked, pane, x, y, sourceEvent),
    doubleClick: (pane: Pane<Series>, x: number, y: number, sourceEvent: TouchMouseEventData) => fireAt(doubleClicked, pane, x, y, sourceEvent),

    subscribeMove: (handler: Handler) => moved.subscribe(handler),
    unsubscribeMove: (handler: Handler) => moved.unsubscribe(handler),
    subscribeClick: (handler: Handler) => clicked.subscribe(handler),
    unsubscribeClick: (handler: Handler) => clicked.unsubscribe(handler),
    subscribeDoubleClick: (handler: Handler) => doubleClicked.subscribe(handler),
    unsubscribeDoubleClick: (handler: Handler) => doubleClicked.unsubscribe(handler),
  };
}

export type Crosshair = ReturnType<typeof createCrosshair>;
