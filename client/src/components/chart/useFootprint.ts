/** Feeds and draws the Volume Footprint of one chart, and says what its legend row and hover card show. */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { IChartApi, ISeriesPrimitive, MouseEventParams, Time } from 'lightweight-charts';
import { intervalSeconds, type Interval } from '../../../../shared/market.ts';
import { liquidationSupport, NO_ORDER_FLOW, orderFlowSupport } from '../../../../shared/orderFlow.ts';
import { catalogEntry } from '../../../../shared/providerCatalog.ts';
import type { ClusterHit } from '../../lib/clusterSearch';
import { inferTick } from '../../lib/domLadder';
import { createFootprint, type Footprint, type FootprintGrid, type TradeFilter } from '../../lib/footprint';
import { footprintColors, footprintThemeColors, type FootprintColors } from '../../lib/footprintColors';
import { createFootprintLiquidations, type FootprintLiquidations } from '../../lib/footprintLiquidations';
import type { FootprintSettings } from '../../lib/footprintSettings';
import { subscribeOrderFlow, TOO_MANY } from '../../lib/orderFlow';
import type { FootprintWait } from '../../lib/paneLegend';
import { fetchTradeHistoryApi } from '../../lib/providers/api';
import { createTradeHistoryPager, describeHistory, type FootprintHistoryNote, type TradeHistoryPagerOptions, type TradeHistoryState } from '../../lib/tradeHistory';
import { themeFont } from '../../lib/theme';
import { marketOf } from '../../state/chart';
import { useChart } from '../../state/chartContext';
import { useStore } from '../../state/store';
import type { Candle } from '../../types';
import { FootprintPrimitive, type FootprintDrawing, type Inspected } from './footprintPrimitive';
import type { MainSeriesApi } from './mainSeries';

/** How often the clock is looked at while no trade has arrived, and the book at the price step. */
const CLOCK_MS = 250;
/** How long the history waits for the first live trade, to end where the live trades begin. */
export const HISTORY_WAIT_MS = 3000;

/**
 * What the footprint's legend row says while nothing has traded and how to try again, and where the history stands.
 */
export interface FootprintFeedStatus {
  note: string | null;
  elapsed?: number;
  detail?: string;
  retry?: () => void;
  history?: TradeHistoryState;
}

export interface FootprintFeed {
  model: Footprint;
  /** The liquidations heard since the chart started listening, by bar. */
  liquidations: FootprintLiquidations;
  /** Puts trades and liquidations in the grid's bars. */
  setGrid(grid: FootprintGrid): void;
  /** The open time (ms) of the chart's oldest bar, which the history reaches back to. */
  setRangeStart(time: number): void;
  /** Every trade from this time (ms) on is held; null while the history is not yet known or still loading. */
  coveredFrom(): number | null;
  /** Where the history stands; null until both its start and the range are known. */
  history(): TradeHistoryState | null;
  retryHistory(): void;
  /** The market's price step from its order book, or null before one. */
  tick(): number | null;
  stop(): void;
}

/**
 * Collects one market's trades into a footprint until stopped: the live ones and, before them, the exchange's recent
 * history. `onStatus` is told the legend whenever it changes, `onData` whenever the footprint, its coverage or the price
 * step does.
 *
 * The history ends before the seam and the live trades take over there, so that each trade counts once. The seam is the
 * earliest live trade seen when the history is asked for, or the moment of subscribing when none has come in
 * `HISTORY_WAIT_MS`; an older live trade arriving later moves it down, cutting the history it covers.
 */
export function openFootprintFeed(
  providerId: string,
  symbol: string,
  grid: FootprintGrid,
  on: { onStatus(status: FootprintFeedStatus): void; onData(): void },
  subscribe: typeof subscribeOrderFlow = subscribeOrderFlow,
  fetchPage: TradeHistoryPagerOptions['fetchPage'] = (start, signal) => fetchTradeHistoryApi(providerId, symbol, start, signal),
): FootprintFeed {
  const model = createFootprint(grid);
  const liquidations = createFootprintLiquidations(grid);
  const subscribed = Date.now();
  let since = subscribed;
  let seam: number | null = null;
  let waitForLive: ReturnType<typeof setTimeout> | undefined;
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
    const history = refused ? null : pager.state();
    const status: FootprintFeedStatus = {
      ...(refused
        ? { note: NO_ORDER_FLOW }
        : traded
          ? { note: null }
          : { note: limited ? TOO_MANY : `Waiting on network ${elapsed}s`, elapsed, ...(detail !== undefined && { detail }), retry }),
      ...(history && { history }),
    };
    const key = `${status.note}|${status.detail}|${status.elapsed}|${JSON.stringify(history)}`;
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

  const pager = createTradeHistoryPager({
    fetchPage,
    onPage: (trades) => {
      const older = trades.filter((t) => t.time < seam!);
      const dropped = older.length - model.addHistory(older);
      on.onData();
      return dropped;
    },
    onState: () => {
      say();
      on.onData();
    },
  });
  const startHistory = (at: number): void => {
    clearTimeout(waitForLive);
    seam = at;
    pager.start(at);
  };

  const handle = subscribe(providerId, symbol, {
    onStatus: (status, next) => {
      if (stopped) return;
      if (next === NO_ORDER_FLOW) {
        refused = true;
        stopClock();
        clearTimeout(waitForLive);
        pager.stop();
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
      const earliest = trades.reduce((min, t) => Math.min(min, t.time), Infinity);
      if (seam !== null && earliest < seam) {
        seam = earliest;
        model.cutHistory(seam);
      }
      model.add(trades);
      if (seam === null && trades.length > 0) startHistory(earliest);
      if (!traded && trades.length > 0) {
        traded = true;
        stopClock();
        say();
      }
      on.onData();
    },
    onLiquidations: (heard) => {
      if (stopped) return;
      liquidations.add(heard);
      on.onData();
    },
  });
  say();
  if (seam === null && !refused) waitForLive = setTimeout(() => startHistory(subscribed), HISTORY_WAIT_MS);
  if (!traded && !refused) clock = setInterval(say, CLOCK_MS);

  return {
    model,
    liquidations,
    setGrid(next) {
      model.setGrid(next);
      liquidations.setGrid(next);
    },
    tick: () => tick,
    setRangeStart: (time) => pager.setRangeStart(time),
    coveredFrom() {
      const history = pager.state();
      if (seam === null || !history || history.status === 'loading') return null;
      return history.status === 'unavailable' ? seam : Math.min(history.coveredFrom ?? seam, seam);
    },
    history: () => pager.state(),
    retryHistory: () => pager.retry(),
    stop() {
      stopped = true;
      clearTimeout(waitForLive);
      pager.stop();
      stopClock();
      handle.stop();
    },
  };
}

/** What a cluster search scans: the footprint as it is now. */
export interface FootprintScanSource {
  model: Footprint;
  /** The row size the chart draws at now, or null before a price step is known. */
  rowSize: number | null;
  settings: Readonly<FootprintSettings>;
  /** Every trade from this time (ms) on is held; null while that is not known. */
  coveredFrom: number | null;
  history: TradeHistoryState | null;
}

export interface Footprinting {
  /** The legend row while the chart type is Volume Footprint, else null. */
  legend: { note: string | null; wait?: FootprintWait; history?: FootprintHistoryNote } | null;
  /** The row under the pointer, with the pointer's place in the price pane; null with the hover inspector off. */
  inspected: (Inspected & { x: number; y: number }) | null;
  /** The colours the footprint draws in, for the hover card. */
  colors: FootprintColors;
  /** The automatic row size in ticks at the chart's present scale, or null before a price step is known. */
  autoTicks(): number | null;
  /** Whether the chart's market has liquidations to mark. */
  liquidationsSupported: boolean;
  /** For the other series that reach to the bottom of the price pane (the volume bars): lifts them above the stats strip. */
  stripRoom: ISeriesPrimitive<Time>;
  /** Null while nothing is collected. */
  scanSource(): FootprintScanSource | null;
  /** Asks the history to reach back to this time (seconds), on a fresh budget if it had stopped. */
  reachHistory(time: number): void;
  /** The cells to ring on the chart, or null for none. */
  setHits(hits: readonly ClusterHit[] | null): void;
}

/** The trades the settings let into the footprint. */
const filterOf = ({ bigTrades, minVolume, thresholdUnit }: Readonly<FootprintSettings>): TradeFilter | null => (bigTrades ? { minSize: minVolume, unit: thresholdUnit } : null);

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
  const settings = useChart((s) => s.footprintSettings);
  const datasets = useStore((s) => s.datasets);
  const timeZone = useStore((s) => s.timeZone);
  const market = marketOf({ providerId, symbol, timeframe, activeDatasetId }, datasets);
  const supported = orderFlowSupport(market.providerId);
  const liquidationsSupported = liquidationSupport(market.providerId);
  const key = `${market.providerId}:${market.symbol.toUpperCase()}`;
  // `marketOf` names only intervals that parse.
  const grid: FootprintGrid = { interval: (market.interval ?? timeframe) as Interval, anchor: candles.at(-1)?.time ?? null };

  const [status, setStatus] = useState<(FootprintFeedStatus & { key: string }) | null>(null);
  const [inspected, setInspected] = useState<Footprinting['inspected']>(null);
  const feedRef = useRef<FootprintFeed | null>(null);
  const primRef = useRef<FootprintPrimitive | null>(null);
  /** The pointer's place in the price pane, so that the card follows new trades under a still pointer. */
  const pointer = useRef<{ x: number; y: number } | null>(null);
  const hitsRef = useRef<FootprintDrawing['hits']>(null);
  const live = useRef({ candles, grid, barColor, settings });
  live.current = { candles, grid, barColor, settings };

  const inspect = useRef(() => {
    const at = live.current.settings.inspector ? pointer.current : null;
    const found = at && primRef.current?.inspect(at.x, at.y);
    setInspected(at && found ? { ...found, ...at } : null);
  }).current;

  useEffect(() => {
    if (!chart || !series || !active) return;
    const drawing = (): FootprintDrawing => ({
      model: feedRef.current?.model ?? null,
      candles: live.current.candles,
      tick: feedRef.current?.tick() ?? null,
      settings: live.current.settings,
      colors: footprintColors(footprintThemeColors(), live.current.settings),
      coveredFrom: feedRef.current?.coveredFrom() ?? null,
      liquidations: feedRef.current?.liquidations.bar ?? null,
      barSeconds: intervalSeconds(live.current.grid.interval),
      barColor: (time) => live.current.barColor(time),
      font: themeFont().ui,
      hits: hitsRef.current,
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

  /** The history reaches back to the oldest loaded bar. */
  const reachBack = (): void => {
    const first = live.current.candles[0];
    if (first) feedRef.current?.setRangeStart(first.time * 1000);
  };

  useEffect(() => {
    if (!active || !supported) return;
    const feed = openFootprintFeed(market.providerId, market.symbol, live.current.grid, {
      onStatus: (next) => setStatus({ ...next, key }),
      onData: () => primRef.current?.update(),
    });
    feed.model.setFilter(filterOf(live.current.settings));
    feedRef.current = feed;
    reachBack();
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
    feedRef.current?.setGrid(live.current.grid);
    reachBack();
    primRef.current?.update();
  }, [grid.interval, grid.anchor, candles]);

  useEffect(() => {
    feedRef.current?.model.setFilter(filterOf(settings));
    primRef.current?.update();
  }, [settings]);

  const autoTicks = useRef(() => primRef.current?.autoTicks() ?? null).current;
  const stripRoom = useRef<ISeriesPrimitive<Time>>({ autoscaleInfo: () => primRef.current?.autoscaleInfo() ?? null }).current;

  const search = useRef<Pick<Footprinting, 'scanSource' | 'reachHistory' | 'setHits'>>({
    scanSource() {
      const feed = feedRef.current;
      if (!feed) return null;
      return {
        model: feed.model,
        rowSize: primRef.current?.scanRowSize() ?? null,
        settings: live.current.settings,
        coveredFrom: feed.coveredFrom(),
        history: feed.history(),
      };
    },
    reachHistory(time) {
      const feed = feedRef.current;
      feed?.setRangeStart(time * 1000);
      const history = feed?.history();
      if (history?.status === 'partial' && !history.full) feed?.retryHistory();
    },
    setHits(hits) {
      let byTime: Map<number, ClusterHit[]> | null = null;
      if (hits) {
        byTime = new Map();
        for (const hit of hits) byTime.get(hit.time)?.push(hit) ?? byTime.set(hit.time, [hit]);
      }
      hitsRef.current = byTime;
      primRef.current?.update();
    },
  }).current;

  const legend = useMemo((): Footprinting['legend'] => {
    if (!active) return null;
    if (!supported) return { note: NO_ORDER_FLOW };
    if (status?.key !== key) return { note: null };
    const { note, elapsed, detail, retry, history } = status;
    return {
      note,
      ...(retry && { wait: { elapsed: elapsed ?? 0, detail, retry, switchToCandle: () => setChartType('candle') } }),
      ...(history && { history: describeHistory(history, catalogEntry(market.providerId)?.name ?? market.providerId, timeZone, () => feedRef.current?.retryHistory()) }),
    };
  }, [active, supported, status, key, setChartType, market.providerId, timeZone]);

  const colors = footprintColors(footprintThemeColors(), settings);

  return { legend, inspected: settings.inspector ? inspected : null, colors, autoTicks, liquidationsSupported, stripRoom, ...search };
}
