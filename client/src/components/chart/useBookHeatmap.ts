/** Feeds and draws the order book heatmap of one chart, and says what its legend row shows. */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { IChartApi } from 'lightweight-charts';
import { NO_ORDER_FLOW, orderFlowSupport, type OrderFlowBook } from '../../../../shared/orderFlow.ts';
import { BookHeatmap } from '../../lib/bookHeatmap';
import type { IndicatorSpec } from '../../lib/indicatorCompute';
import { subscribeOrderFlow } from '../../lib/orderFlow';
import { HEATMAP_PLOT } from '../../lib/paintedStudies';
import { resolveRow } from '../../lib/plotStyle';
import { marketOf } from '../../state/chart';
import { useChart } from '../../state/chartContext';
import { useStore } from '../../state/store';
import type { Candle } from '../../types';
import { HeatmapPrimitive, type HeatmapDrawing } from './heatmapPrimitive';
import type { MainSeriesApi } from './mainSeries';

/** How often the clock is looked at: for the loading count and for a second in which the book did not change. */
const CLOCK_MS = 250;

/** What the heatmap's legend row says: why there is nothing drawn, and how to try again. */
export interface HeatmapLegend {
  note: string | null;
  retry?: () => void;
}

export interface HeatmapFeed {
  heat: BookHeatmap;
  stop(): void;
}

/**
 * Samples one market's book into a heatmap until stopped. `onLegend` is told the legend whenever it changes, `onColumn`
 * whenever the history does.
 */
export function openHeatmapFeed(
  providerId: string,
  symbol: string,
  on: { onLegend(legend: HeatmapLegend): void; onColumn(): void },
  subscribe: typeof subscribeOrderFlow = subscribeOrderFlow,
): HeatmapFeed {
  const heat = new BookHeatmap();
  let since = Date.now();
  let book: OrderFlowBook | null = null;
  /** The book is current: false while the feed is interrupted, when nothing is known to rest anywhere. */
  let current = false;
  let refused = false;
  let stopped = false;
  let said: string | null | undefined;

  const say = (): void => {
    const note = refused ? NO_ORDER_FLOW : book ? null : `Still loading ${Math.floor((Date.now() - since) / 1000)}s`;
    if (note === said) return;
    said = note;
    on.onLegend({ note, ...(note !== null && !refused && { retry }) });
  };
  const sample = (): void => {
    heat.add(book!, Math.floor(Date.now() / 1000));
    on.onColumn();
  };
  const retry = (): void => {
    since = Date.now();
    handle.restart();
    say();
  };

  const handle = subscribe(providerId, symbol, {
    onStatus: (status, detail) => {
      if (stopped) return;
      if (status === 'reconnecting' || status === 'connecting' || status === 'error') current = false;
      if (detail === NO_ORDER_FLOW) refused = true;
      say();
    },
    onBook: (next) => {
      if (stopped) return;
      book = next;
      current = true;
      sample();
      say();
    },
  });
  say();
  const clock = setInterval(() => {
    say();
    // A book that did not change still rests there.
    if (current && Math.floor(Date.now() / 1000) > heat.newest) sample();
  }, CLOCK_MS);

  return {
    heat,
    stop() {
      stopped = true;
      clearInterval(clock);
      handle.stop();
    },
  };
}

/**
 * Returns the heatmap's legend, or null without one. History is sampled while the chart holds the study, drawn or not,
 * and belongs to the market: a change of timeframe keeps it. `drawn` are the indicators shown on this timeframe.
 */
export function useBookHeatmap(chart: IChartApi | null, series: MainSeriesApi | null, drawn: readonly IndicatorSpec[], candles: readonly Candle[]): HeatmapLegend | null {
  const providerId = useChart((s) => s.providerId);
  const symbol = useChart((s) => s.symbol);
  const timeframe = useChart((s) => s.timeframe);
  const activeDatasetId = useChart((s) => s.activeDatasetId);
  const added = useChart((s) => s.indicators.some((i) => i.kind === 'order-book-heatmap'));
  const replaying = useChart((s) => s.replay?.phase === 'active');
  const datasets = useStore((s) => s.datasets);
  const market = marketOf({ providerId, symbol, timeframe, activeDatasetId }, datasets);
  const supported = orderFlowSupport(market.providerId);
  const key = `${market.providerId}:${market.symbol.toUpperCase()}`;
  const times = useMemo(() => (added ? candles.map((c) => c.time) : []), [added, candles]);
  const spec = drawn.find((i) => i.kind === 'order-book-heatmap');
  const style = spec && resolveRow({ key: HEATMAP_PLOT.key, title: HEATMAP_PLOT.title, hline: false, type: 'line', color: HEATMAP_PLOT.color(), width: 1, lineStyle: 'solid' }, spec.style?.plots?.[HEATMAP_PLOT.key]);

  const [legend, setLegend] = useState<(HeatmapLegend & { key: string }) | null>(null);
  const heatRef = useRef<BookHeatmap | null>(null);
  const primRef = useRef<HeatmapPrimitive | null>(null);
  const live = useRef<HeatmapDrawing>({ heat: null, times, until: Infinity, color: null });
  const last = times.length - 1;
  live.current = {
    heat: heatRef.current,
    times,
    // A replayed chart shows the past: nothing after its last bar.
    until: replaying && last > 0 ? times[last] + (times[last] - times[last - 1]) : Infinity,
    color: style?.visible ? style.color : null,
  };

  useEffect(() => {
    if (!chart || !series) return;
    const prim = new HeatmapPrimitive(() => ({ ...live.current, heat: heatRef.current }));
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

  useEffect(() => {
    if (!added || !supported) return;
    const feed = openHeatmapFeed(market.providerId, market.symbol, {
      onLegend: (next) => setLegend({ ...next, key }),
      onColumn: () => primRef.current?.update(),
    });
    heatRef.current = feed.heat;
    primRef.current?.update();
    return () => {
      feed.stop();
      heatRef.current = null;
      setLegend(null);
      primRef.current?.update();
    };
    // `key` names the market.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [added, supported, key]);

  useEffect(() => {
    primRef.current?.update();
  }, [times, style?.visible, style?.color, replaying]);

  return useMemo(() => {
    if (!added) return null;
    if (!supported) return { note: NO_ORDER_FLOW };
    return legend?.key === key ? legend : null;
  }, [added, supported, legend, key]);
}
