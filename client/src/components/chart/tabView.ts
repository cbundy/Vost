/**
 * The view of a chart on a layout tab that is left, so the chart mounted again for it can show the same bars, zoom
 * and price ranges. Kept in the chart's store (`viewMemo`) for the session, never persisted.
 */
import type { IChartApi, LogicalRange } from 'lightweight-charts';
import { setPriceRange } from '../../lib/priceScaleMode';
import type { Candle } from '../../types';

export interface PaneView {
  autoScale: boolean;
  /** The prices the scale is held at; null while it fits the data by itself. */
  range: { from: number; to: number } | null;
  /** The pane's share of the height, so a dragged pane keeps its size (and with it its price range). */
  stretch: number;
}

export interface ViewMemo {
  /** The data set the view is of. */
  dataKey: string;
  logical: { from: number; to: number };
  /** Pixels per bar, the zoom. */
  barSpacing: number;
  /** The last bar was on screen: the view then keeps its distance from the last bar. */
  atLiveEdge: boolean;
  lastTime: number;
  /** The position of the last bar, which older pages merged in meanwhile move. */
  lastIndex: number;
  panes: PaneView[];
  /** The view to go back to on leaving a replay. */
  beforeReplay: { from: number; to: number } | null;
}

/** The view as it is now; null while the chart shows no bars. */
export function captureView(chart: IChartApi, candles: readonly Candle[], dataKey: string, beforeReplay: ViewMemo['beforeReplay'] = null): ViewMemo | null {
  const ts = chart.timeScale();
  const logical = ts.getVisibleLogicalRange();
  if (!logical || candles.length === 0) return null;
  const lastIndex = candles.length - 1;
  return {
    dataKey,
    logical: { from: logical.from, to: logical.to },
    // `options().barSpacing` is only the configured one, not the zoom: the library's own relation between the two is used.
    barSpacing: ts.width() / (logical.to - logical.from + 1),
    atLiveEdge: logical.to >= lastIndex,
    lastTime: candles[lastIndex].time,
    lastIndex,
    panes: chart.panes().map((pane, i) => {
      const scale = chart.priceScale('right', i);
      const { autoScale } = scale.options();
      const range = autoScale ? null : scale.getVisibleRange();
      return { autoScale, range: range && { from: range.from, to: range.to }, stretch: pane.getStretchFactor() };
    }),
    beforeReplay,
  };
}

/**
 * The logical range that shows the memo's view on `candles`, which may have gained bars at either end, in a time
 * scale `width` pixels wide (0 while not laid out).
 */
export function restoredRange(memo: ViewMemo, candles: readonly Candle[], width: number): LogicalRange {
  let at = candles.length - 1;
  while (at > 0 && candles[at].time > memo.lastTime) at--;
  // At the live edge the view follows the newest bar; scrolled back it stays on the same bars.
  const shift = (memo.atLiveEdge ? candles.length - 1 : at) - memo.lastIndex;
  const to = memo.logical.to + shift;
  // The same zoom in a plot resized meanwhile shows more or fewer bars on the left.
  const span = width > 0 && memo.barSpacing > 0 ? width / memo.barSpacing - 1 : memo.logical.to - memo.logical.from;
  return { from: to - span, to } as LogicalRange;
}

/** Puts the pane heights and the time view back. */
export function restoreTimeView(chart: IChartApi, memo: ViewMemo, candles: readonly Candle[]): LogicalRange {
  chart.panes().forEach((pane, i) => {
    const kept = memo.panes[i];
    if (kept) pane.setStretchFactor(kept.stretch);
  });
  const ts = chart.timeScale();
  const range = restoredRange(memo, candles, ts.width());
  ts.setVisibleLogicalRange(range);
  return range;
}

/** Puts each pane's price scale back: fitting the data, or held at the same prices. */
export function restorePriceScales(chart: IChartApi, memo: ViewMemo): void {
  chart.panes().forEach((_, i) => {
    const kept = memo.panes[i];
    if (!kept) return;
    const scale = chart.priceScale('right', i);
    if (kept.autoScale) scale.setAutoScale(true);
    else if (kept.range) {
      scale.setAutoScale(false);
      setPriceRange(scale, kept.range.from, kept.range.to);
    }
  });
}
