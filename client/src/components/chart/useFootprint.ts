/** Feeds and draws the Volume Footprint of one chart, and says what its legend row and hover card show. */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { IChartApi, MouseEventParams, Time } from 'lightweight-charts';
import type { Interval } from '../../../../shared/market.ts';
import { NO_ORDER_FLOW, orderFlowSupport } from '../../../../shared/orderFlow.ts';
import { inferTick } from '../../lib/domLadder';
import { createFootprint, type Footprint, type FootprintGrid } from '../../lib/footprint';
import { subscribeOrderFlow, TOO_MANY } from '../../lib/orderFlow';
import type { FootprintWait } from '../../lib/paneLegend';
import { chartTheme, downColor, themeFont, upColor } from '../../lib/theme';
import { marketOf } from '../../state/chart';
import { useChart } from '../../state/chartContext';
import { useStore } from '../../state/store';
import type { Candle } from '../../types';
import { FootprintPrimitive, type FootprintDrawing, type Inspected } from './footprintPrimitive';
import type { MainSeriesApi } from './mainSeries';

/** How often the clock is looked at while no trade has arrived, and the book at the price step. */
const CLOCK_MS = 250;

/** What the footprint's legend row says while nothing has traded, and how to try again. */
export interface FootprintFeedStatus {
  note: string | null;
  elapsed?: number;
  detail?: string;
  retry?: () => void;
}

export interface FootprintFeed {
  model: Footprint;
  /** The market's price step from its order book, or null before one. */
  tick(): number | null;
  stop(): void;
}

/**
 * Collects one market's trades into a footprint until stopped. `onStatus` is told the legend whenever it changes,
 * `onData` whenever the footprint or the price step does.
 */
export function openFootprintFeed(
  providerId: string,
  symbol: string,
  grid: FootprintGrid,
  on: { onStatus(status: FootprintFeedStatus): void; onData(): void },
  subscribe: typeof subscribeOrderFlow = subscribeOrderFlow,
): FootprintFeed {
  const model = createFootprint(grid);
  let since = Date.now();
  let tick: number | null = null;
  let traded = false;
  let refused = false;
  let limited = false;
  let detail: string | undefined;
  let stopped = false;
  let said: string | undefined;
  let clock: ReturnType<typeof setInterval> | undefined;

  const say = (): void => {
    const elapsed = Math.floor((Date.now() - since) / 1000);
    const status: FootprintFeedStatus = refused
      ? { note: NO_ORDER_FLOW }
      : traded
        ? { note: null }
        : { note: limited ? TOO_MANY : `Waiting on network ${elapsed}s`, elapsed, ...(detail !== undefined && { detail }), retry };
    const key = `${status.note}|${status.detail}|${status.elapsed}`;
    if (key === said) return;
    said = key;
    on.onStatus(status);
  };
  const stopClock = (): void => {
    clearInterval(clock);
    clock = undefined;
  };
  const retry = (): void => {
    since = Date.now();
    handle.restart();
    say();
  };

  const handle = subscribe(providerId, symbol, {
    onStatus: (status, next) => {
      if (stopped) return;
      if (next === NO_ORDER_FLOW) {
        refused = true;
        stopClock();
      }
      limited = next === TOO_MANY;
      detail = status === 'error' || status === 'reconnecting' ? next : undefined;
      say();
    },
    onBook: (book) => {
      if (stopped || tick !== null) return;
      tick = inferTick(book);
      if (tick !== null) on.onData();
    },
    onTrades: (trades) => {
      if (stopped) return;
      model.add(trades);
      if (!traded && trades.length > 0) {
        traded = true;
        stopClock();
        say();
      }
      on.onData();
    },
  });
  say();
  if (!traded && !refused) clock = setInterval(say, CLOCK_MS);

  return {
    model,
    tick: () => tick,
    stop() {
      stopped = true;
      stopClock();
      handle.stop();
    },
  };
}

export interface Footprinting {
  /** The legend row while the chart type is Volume Footprint, else null. */
  legend: { note: string | null; wait?: FootprintWait } | null;
  /** The row under the pointer, with the pointer's place in the price pane. */
  inspected: (Inspected & { x: number; y: number }) | null;
}

/**
 * Trades are collected only while the chart type is Volume Footprint; they belong to the market, so another timeframe
 * re-buckets them and another market starts again.
 */
export function useFootprint(
  chart: IChartApi | null,
  series: MainSeriesApi | null,
  candles: readonly Candle[],
  barColor: (time: number) => string | undefined,
): Footprinting {
  const providerId = useChart((s) => s.providerId);
  const symbol = useChart((s) => s.symbol);
  const timeframe = useChart((s) => s.timeframe);
  const activeDatasetId = useChart((s) => s.activeDatasetId);
  const active = useChart((s) => s.chartType === 'volume-footprint');
  const setChartType = useChart((s) => s.setChartType);
  const datasets = useStore((s) => s.datasets);
  const market = marketOf({ providerId, symbol, timeframe, activeDatasetId }, datasets);
  const supported = orderFlowSupport(market.providerId);
  const key = `${market.providerId}:${market.symbol.toUpperCase()}`;
  // `marketOf` names only intervals that parse.
  const grid: FootprintGrid = { interval: (market.interval ?? timeframe) as Interval, anchor: candles.at(-1)?.time ?? null };

  const [status, setStatus] = useState<(FootprintFeedStatus & { key: string }) | null>(null);
  const [inspected, setInspected] = useState<Footprinting['inspected']>(null);
  const feedRef = useRef<FootprintFeed | null>(null);
  const primRef = useRef<FootprintPrimitive | null>(null);
  /** The pointer's place in the price pane, so that the card follows new trades under a still pointer. */
  const pointer = useRef<{ x: number; y: number } | null>(null);
  const live = useRef({ candles, grid, barColor });
  live.current = { candles, grid, barColor };

  const inspect = useRef(() => {
    const at = pointer.current;
    const found = at && primRef.current?.inspect(at.x, at.y);
    setInspected(at && found ? { ...found, ...at } : null);
  }).current;

  useEffect(() => {
    if (!chart || !series || !active) return;
    const drawing = (): FootprintDrawing => ({
      model: feedRef.current?.model ?? null,
      candles: live.current.candles,
      tick: feedRef.current?.tick() ?? null,
      colors: { buy: upColor(), sell: downColor(), text: chartTheme.text },
      barColor: (time) => live.current.barColor(time),
      font: themeFont().ui,
    });
    const prim = new FootprintPrimitive(drawing, inspect);
    series.attachPrimitive(prim);
    primRef.current = prim;
    series.applyOptions({ footprintOwns: (time: number) => prim.owns(time) });
    const onMove = (param: MouseEventParams<Time>) => {
      pointer.current = param.point && (param.paneIndex ?? 0) === 0 ? { x: param.point.x, y: param.point.y } : null;
      inspect();
    };
    chart.subscribeCrosshairMove(onMove);
    return () => {
      primRef.current = null;
      pointer.current = null;
      setInspected(null);
      try {
        chart.unsubscribeCrosshairMove(onMove);
        series.applyOptions({ footprintOwns: () => false });
        series.detachPrimitive(prim);
      } catch {
        /* the chart is already removed */
      }
    };
  }, [chart, series, active, inspect]);

  useEffect(() => {
    if (!active || !supported) return;
    const feed = openFootprintFeed(market.providerId, market.symbol, live.current.grid, {
      onStatus: (next) => setStatus({ ...next, key }),
      onData: () => primRef.current?.update(),
    });
    feedRef.current = feed;
    primRef.current?.update();
    return () => {
      feed.stop();
      feedRef.current = null;
      setStatus(null);
      primRef.current?.update();
    };
    // `key` names the market.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, supported, key]);

  useEffect(() => {
    feedRef.current?.model.setGrid(live.current.grid);
    primRef.current?.update();
  }, [grid.interval, grid.anchor, candles]);

  const legend = useMemo((): Footprinting['legend'] => {
    if (!active) return null;
    if (!supported) return { note: NO_ORDER_FLOW };
    if (status?.key !== key) return { note: null };
    const { note, elapsed, detail, retry } = status;
    return { note, ...(retry && { wait: { elapsed: elapsed ?? 0, detail, retry, switchToCandle: () => setChartType('candle') } }) };
  }, [active, supported, status, key, setChartType]);

  return { legend, inspected };
}
