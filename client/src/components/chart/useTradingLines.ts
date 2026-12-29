/**
 * The Paper account on a chart: attaches the primitive that draws it, takes the presses on its lines and their "x"
 * ahead of drawings and panning, and returns what the right-click menu and the quick trade pill need.
 */
import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import type { IChartApi } from 'lightweight-charts';
import { DEFAULT_TRADE_SETTINGS } from '../../../../shared/trading.ts';
import type { Candle } from '../../types';
import { intervalEndMs } from '../../lib/pine/marketFeed';
import { fmtSize } from '../../lib/trading';
import { useChart } from '../../state/chartContext';
import { useTrading } from '../../state/trading';
import { useCanTrade, useClientOnly } from '../trading/common';
import { cancelFromChart, chartOrderInput, moveOrder, sendChartOrder } from '../trading/chartOrders';
import type { QuickTradePillProps } from '../trading/QuickTradePill';
import type { MainSeriesApi } from './mainSeries';
import {
  chartLines,
  DRAG_START_PX,
  dragPrice,
  fillBar,
  hitLine,
  layoutLines,
  tradeMenuItems,
  type ChartMarket,
  type LineHit,
  type Measure,
} from './tradingLines';
import { canvasMeasure, TradingPrimitive, type TradingDrawing } from './tradingPrimitive';

export interface ChartTradeMenu {
  title: string;
  items(price: number): Array<{ key: string; label: string; disabled: boolean; run(): void }>;
}

/** A line shown away from the server's price: being dragged, or waiting for its change to be answered. */
interface Moved {
  key: string;
  price: number;
}

interface PointerDeps {
  drawing(): TradingDrawing;
  canCancel(): boolean;
  canDrag(): boolean;
  /** The dragged line is at a new price; null puts it back. */
  onDrag(moved: Moved | null): void;
  onDrop(hit: LineHit, price: number): void;
  onCancel(orderId: string): void;
}

/**
 * The presses on order lines, listened to on the chart container's parent in the capture phase: a press that hits
 * stops there, so neither the drawings (which listen on the container) nor the chart's panning see it.
 */
function listenToLines(chart: IChartApi, series: MainSeriesApi, el: HTMLElement, deps: PointerDeps, measure: Measure = canvasMeasure()): () => void {
  const parent = el.parentElement!;
  let gesture: { id: number; hit: LineHit; x: number; y: number; from: number; price: number; dragging: boolean; over: boolean } | null = null;
  /** The pointer whose press was taken, until it lifts: the chart gets none of its events, also after Escape. */
  let taken: number | null = null;
  /** The cursor this put on the container, and the one it replaced. */
  let cursor: { set: string; was: string } | null = null;

  const point = (e: PointerEvent) => {
    const r = el.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const hitAt = (x: number, y: number): LineHit | null => {
    const pane = chart.paneSize(0);
    if (y < 0 || y >= pane.height) return null;
    const { lines } = deps.drawing();
    const hit = hitLine(layoutLines(lines, (p) => series.priceToCoordinate(p), pane.width, measure, deps.canCancel()), x, y, pane.width);
    if (!hit) return null;
    return hit.part === 'cancel' || deps.canDrag() ? hit : null;
  };
  const setCursor = (next: string | null) => {
    if (next === null) {
      if (cursor && el.style.cursor === cursor.set) el.style.cursor = cursor.was;
      cursor = null;
    } else {
      if (el.style.cursor !== next) cursor = { set: next, was: el.style.cursor };
      el.style.cursor = next;
    }
  };
  const restore = () => {
    try {
      chart.applyOptions({ handleScroll: true, handleScale: true });
    } catch {
      /* the chart is already removed */
    }
    setCursor(null);
    window.removeEventListener('keydown', onKey, true);
  };
  /** Ends the gesture with nothing sent; the press stays taken until the pointer lifts. */
  const abort = () => {
    if (!gesture) return;
    gesture = null;
    deps.onDrag(null);
    restore();
  };
  function onKey(e: KeyboardEvent) {
    if (e.key !== 'Escape' || !gesture) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    abort();
  }
  const swallow = (e: Event) => {
    e.stopPropagation();
    if (e.cancelable) e.preventDefault();
  };

  const onDown = (e: PointerEvent) => {
    if (e.button !== 0 || !e.isPrimary || !(e.target instanceof Node) || !el.contains(e.target)) return;
    taken = null;
    const { x, y } = point(e);
    const hit = hitAt(x, y);
    if (!hit) return;
    const line = deps.drawing().lines.find((l) => l.order?.id === hit.orderId && l.order.field === hit.field);
    if (!line) return;
    swallow(e);
    const focused = document.activeElement as HTMLElement | null;
    if (focused?.matches('input, textarea, select, [contenteditable]')) focused.blur();
    taken = e.pointerId;
    gesture = { id: e.pointerId, hit, x, y, from: line.price, price: line.price, dragging: false, over: false };
    chart.applyOptions({ handleScroll: false, handleScale: false });
    chart.clearCrosshairPosition();
    window.addEventListener('keydown', onKey, true);
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      /* synthetic pointer */
    }
  };

  const onMove = (e: PointerEvent) => {
    if (e.pointerId !== taken) return;
    swallow(e);
    const g = gesture;
    if (!g) return;
    const { x, y } = point(e);
    if (!g.dragging) {
      if (Math.hypot(x - g.x, y - g.y) <= DRAG_START_PX) return;
      // A press on the "x" is a click or nothing.
      if (g.hit.part === 'cancel') return void (g.over = true);
      g.dragging = true;
      setCursor('ns-resize');
    }
    const price = dragPrice(y, (at) => series.coordinateToPrice(at), deps.drawing().precision, chart.paneSize(0).height);
    if (price === null) return;
    g.price = price;
    deps.onDrag({ key: `${g.hit.orderId}:${g.hit.field}`, price });
  };

  const onUp = (e: PointerEvent) => {
    if (e.pointerId !== taken) return;
    swallow(e);
    taken = null;
    const g = gesture;
    if (!g) return;
    gesture = null;
    restore();
    if (e.type === 'pointercancel') return deps.onDrag(null);
    if (g.hit.part === 'cancel') {
      const { x, y } = point(e);
      const at = hitAt(x, y);
      if (!g.over && at?.part === 'cancel' && at.orderId === g.hit.orderId) deps.onCancel(g.hit.orderId);
    } else if (g.dragging && g.price !== Number(g.from.toFixed(deps.drawing().precision))) deps.onDrop(g.hit, g.price);
    else deps.onDrag(null);
  };

  /* lightweight-charts listens to mouse and touch events: those of a taken press stop here too. */
  const onCompat = (e: Event) => {
    if (taken !== null) swallow(e);
  };
  /* A second press on a line (a double click) is not a double click on the drawing under it. */
  const onDblClick = (e: MouseEvent) => {
    if (!(e.target instanceof Node) || !el.contains(e.target)) return;
    const r = el.getBoundingClientRect();
    if (hitAt(e.clientX - r.left, e.clientY - r.top)) swallow(e);
  };
  /* After the drawings' own handler on the container (bubble phase), so that the cursor over a line is this one. */
  const onHover = (e: PointerEvent) => {
    if (e.buttons !== 0 || !(e.target instanceof Node) || !el.contains(e.target)) return;
    const { x, y } = point(e);
    const hit = hitAt(x, y);
    setCursor(!hit ? null : hit.part === 'cancel' ? 'pointer' : 'ns-resize');
  };

  const compat = ['mousedown', 'touchstart', 'touchmove'] as const;
  parent.addEventListener('pointerdown', onDown, true);
  parent.addEventListener('pointermove', onMove, true);
  parent.addEventListener('pointerup', onUp, true);
  parent.addEventListener('pointercancel', onUp, true);
  parent.addEventListener('dblclick', onDblClick, true);
  parent.addEventListener('pointermove', onHover);
  for (const type of compat) parent.addEventListener(type, onCompat, { capture: true, passive: false });
  return () => {
    abort();
    parent.removeEventListener('pointerdown', onDown, true);
    parent.removeEventListener('pointermove', onMove, true);
    parent.removeEventListener('pointerup', onUp, true);
    parent.removeEventListener('pointercancel', onUp, true);
    parent.removeEventListener('dblclick', onDblClick, true);
    parent.removeEventListener('pointermove', onHover);
    for (const type of compat) parent.removeEventListener(type, onCompat, true);
  };
}

export function useTradingLines(
  chart: IChartApi | null,
  series: MainSeriesApi | null,
  containerRef: RefObject<HTMLDivElement | null>,
  candles: readonly Candle[],
  precision: number,
): { menu?: ChartTradeMenu; pill?: QuickTradePillProps } {
  const providerId = useChart((s) => s.providerId);
  const symbol = useChart((s) => s.symbol).trim().toUpperCase();
  const timeframe = useChart((s) => s.timeframe);
  const dataKey = useChart((s) => s.dataKey);
  /** Replay, or a time range that ends in the past: the last close is not the market's. */
  const historic = useChart((s) => s.replay?.phase === 'active' || s.chartRange?.to != null);
  const clientOnly = useClientOnly();
  const canTrade = useCanTrade();
  const snapshot = useTrading((s) => s.snapshot);
  const settings = snapshot?.settings ?? DEFAULT_TRADE_SETTINGS;

  // The bars keep the old market's until the new one's arrive (and a typed symbol may never load): their market and
  // timeframe are those of the moment they arrived.
  const marketKey = `${providerId}|${symbol}`;
  const loaded = useRef({ dataKey, marketKey, timeframe });
  if (loaded.current.dataKey !== dataKey) loaded.current = { dataKey, marketKey, timeframe };
  const market: ChartMarket | null = !clientOnly && loaded.current.marketKey === marketKey ? { provider: providerId, symbol } : null;
  const lastBar = candles[candles.length - 1];
  const last = market && lastBar ? lastBar.close : null;

  const [moved, setMoved] = useState<Moved | null>(null);
  const [preset, setPreset] = useState(0);
  const [sending, setSending] = useState(false);
  /** Orders with a change on its way, so that a second one cannot be sent. */
  const busy = useRef(new Set<string>());

  const times = useMemo(() => candles.map((c) => c.time), [candles]);
  const account = chartLines(snapshot, market, settings, last, historic);
  const lastEnd = lastBar ? intervalEndMs(lastBar.time * 1000, loaded.current.timeframe) : 0;
  const drawing: TradingDrawing = {
    lines: account.lines.map((l) => (l.key === moved?.key ? { ...l, price: moved.price } : l)),
    fills: account.fills.flatMap((f) => {
      const bar = fillBar(f.time, times, lastEnd);
      return bar === null ? [] : [{ bar, price: f.price, side: f.side }];
    }),
    canCancel: canTrade,
    precision,
  };
  const live = useRef(drawing);
  live.current = drawing;
  const primRef = useRef<TradingPrimitive | null>(null);

  useEffect(() => {
    if (!chart || !series) return;
    const prim = new TradingPrimitive(() => live.current);
    series.attachPrimitive(prim);
    primRef.current = prim;
    return () => {
      primRef.current = null;
      try {
        series.detachPrimitive(prim);
      } catch {
        /* the chart is already removed */
      }
    };
  }, [chart, series]);

  useEffect(() => primRef.current?.update());

  const can = useRef({ cancel: canTrade, drag: false });
  can.current = { cancel: canTrade, drag: canTrade && settings.dragOrderLine };

  useEffect(() => {
    const el = containerRef.current;
    if (!chart || !series || !el) return;
    /** The open order, unless a change of it is on its way. */
    const take = (id: string) => {
      const snap = useTrading.getState().snapshot;
      const order = snap?.orders.find((o) => o.id === id && o.status === 'open');
      return order && !busy.current.has(id) ? { order, settings: snap!.settings } : null;
    };
    const change = (id: string, run: () => Promise<void>) => {
      busy.current.add(id);
      void run().finally(() => {
        busy.current.delete(id);
        setMoved(null);
      });
    };
    return listenToLines(chart, series, el, {
      drawing: () => live.current,
      canCancel: () => can.current.cancel,
      canDrag: () => can.current.drag,
      onDrag: setMoved,
      onDrop: (hit, price) => {
        const found = take(hit.orderId);
        if (!found) return setMoved(null);
        change(hit.orderId, () => moveOrder(found.order, hit.field, price, found.settings));
      },
      onCancel: (id) => {
        const found = take(id);
        if (found) change(id, () => cancelFromChart(found.order, found.settings));
      },
    });
    // The market: a drag under way is dropped when the chart shows another.
  }, [chart, series, containerRef, market?.provider, market?.symbol]);

  if (!market) return {};
  const presets = settings.sizePresets;
  const size = presets[preset] ?? presets[0];

  const menu: ChartTradeMenu = {
    title: `Trade $${fmtSize(presets[0])}`,
    items: (price) =>
      tradeMenuItems(price, last).map(({ side, type }) => {
        const input = chartOrderInput(side, type, price, presets[0], market, last);
        return {
          key: `${side}-${type}`,
          label: `${side === 'buy' ? 'Buy' : 'Sell'} ${type} at ${price.toFixed(precision)}`,
          disabled: !canTrade || input === null,
          run: () => {
            if (input) void sendChartOrder(input, settings);
          },
        };
      }),
  };

  const pill: QuickTradePillProps | undefined = settings.quickTradePill
    ? {
        presets,
        preset: presets[preset] === undefined ? 0 : preset,
        onPreset: setPreset,
        price: last === null ? null : last.toFixed(precision),
        disabled: !canTrade || sending || last === null || chartOrderInput('buy', 'market', null, size, market, last) === null,
        onOrder: (side) => {
          const input = chartOrderInput(side, 'market', null, size, market, last);
          if (!input) return;
          setSending(true);
          void sendChartOrder(input, settings).finally(() => setSending(false));
        },
      }
    : undefined;

  return { menu, pill };
}
