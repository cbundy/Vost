/**
 * The chart store: everything one chart owns (market data, indicators and their Pine runs, replay, backtest,
 * optimizer, live stream, symbol search). `createChartStore` makes an independent store, so a chart can be
 * created more than once and the copies never share candles, runs, streams, tokens or timers. The chart's only
 * link to app state is the `ChartEnv` it is given.
 *
 * Heavy computations run in a dedicated Web Worker (see ./worker).
 */
import { createStore, type StoreApi } from 'zustand/vanilla';
import { DEFAULT_PRICE_SCALE_MODE, type PriceScaleModeId } from '../lib/priceScaleMode';
import { DEFAULT_CHART_TYPE, type ChartTypeId } from '../lib/chartTypes';
import { DEFAULT_FOOTPRINT_SETTINGS, sanitizeFootprintSettings, type FootprintSettings } from '../lib/footprintSettings';
import { DEFAULT_TPO_SETTINGS, sanitizeTpoSettings, type TpoSettings } from '../lib/tpoSettings';
import { applyKline, mergeCandles } from '../lib/applyKline';
import { MAX_BARS, intervalSeconds, parseInterval } from '../../../shared/market.ts';
import { toPrefixed } from '../../../shared/symbolPrefixes.ts';
import { orderFlowSupport } from '../../../shared/orderFlow.ts';
import type { Candle, Dataset, Interval } from '../types';
import { uid } from '../types';
import type { BacktestResult, BacktestConfig, BacktestStage } from '../lib/backtest/types';
import { defaultBacktestConfig } from '../lib/backtest/types';
import type { OptimizeConfig, OptimizeRow, MetricKey } from '../lib/backtest/optimizer';
import { defaultOptimizeConfig } from '../lib/backtest/optimizer';
import type { MonteCarloOptions, MonteCarloResult } from '../lib/backtest/monteCarlo';
import { DEFAULT_MONTE_CARLO } from '../lib/backtest/monteCarlo';
import { exitContext, hasAnyStop, R_NEEDS_STOP, rTargetNeedsStop } from '../lib/backtest/exits';
import { getStrategy } from '../lib/backtest/strategies';
import { rolesInUse } from '../lib/backtest/pineRole';
import type { OptimizeRunContext } from '../lib/backtest/optimizerCsv';
import { spanOf, splitBars, validationProblem, type ValidationOutput } from '../lib/backtest/validation';
import { walkForwardWindows, type WalkForwardOutput } from '../lib/backtest/walkForward';
import { DEFAULT_PINE_CODE } from '../lib/pine/examples';
import type { PineInput, PineMarket } from '../lib/pine/types';
import type { IndicatorDefault, IndicatorKind, IndicatorSpec } from '../lib/indicatorCompute';
import { defaultIndicator } from '../lib/indicatorCompute';
import { tidy } from '../lib/plotStyle';
import type { MessageSeverity } from '../lib/messages';
import type { PineCalculation, PineError, PineInputValue, PineResult, PineRunOutcome } from '../lib/pine/types';
import { type Source } from '../../../shared/timeframes.ts';
import type { HistoryRequest, LiveHandle, LiveStatus } from '../lib/providers/http';
import { getProvider } from '../lib/providers';
import { HISTORY_MAX_BARS, HISTORY_PAGE_BARS, belowHistoryCap, isHistoryStart, nextPageRequest, runPageBars, type HistoryLoading } from '../lib/historyPaging';
import { ApiHttpError } from '../lib/providers/api';
import { servable } from '../lib/customTimeframes';
import { fmtTime } from '../lib/format';
import { CHART_MIN_BARS, chartRangeErrorText, cropToChartRange, describeTimeRange, sanitizeTimeRange, sliceByTimeRange, timeRangeErrorText, type TimeRange } from '../lib/timeRange';
import {
  REPLAY_MIN_VISIBLE,
  REPLAY_SPEEDS,
  replayAtEnd,
  replayIntervalMs,
  replayStartIndex,
  replayVisible,
  runIsPrefixOf,
  stepReplay as stepPosition,
} from '../lib/replay';
import { nextPineSelection } from '../lib/pineSelection';
import type { ViewMemo } from '../components/chart/tabView';
import { CancelledError, workerCall } from './worker';
import { reattachJobs, runJob, runOptimizerJob, ServerRestartedError, type JobRun, type JobSetting, type JobOptions } from './jobs';
import { AUTO_UNMEASURED } from '../lib/benchmark';
import { LARGE_DATA_BARS, afterPaint, nextTask } from '../lib/afterPaint';
import type { BroadcastOpt, SyncChange } from '../lib/layoutSync';

/** Latest Pine run of one indicator entry. `result` is kept while a newer run is in flight. */
export interface PineRunState {
  running: boolean;
  result?: PineResult;
  /** The candles `result` was computed on (its values align 1:1 with these). */
  candles?: Candle[];
  /** The `dataKey` of the data set those candles belong to: after a switch the result is not of the chart's series. */
  dataKey?: string;
  error?: PineError;
}

/** What a `loadOlder` call came to: a page merged, the history start reached, nothing asked or a stale reply, or a failure. */
export type OlderResult = 'loaded' | 'start' | 'skipped' | 'error';

/** What a `loadHistoryTo` call came to: the time is covered, the history start stopped it, nothing could be asked, or a failure. */
export type HistoryToResult = 'covered' | 'start' | 'skipped' | 'error';

export type LoadState = 'idle' | 'loading' | 'error' | 'ready';

export interface ReplayState {
  phase: 'picking' | 'active';
  source: Candle[];
  cursor: number;
  playing: boolean;
  speed: number;
  /** Set only on a picking state entered from an active replay: the cursor Cancel returns to. */
  resumeCursor?: number;
}

/** The full loaded bars: the span behind a chart range, else the bars replay began on, else what the chart shows. */
export function selectDataCandles(s: Pick<ChartState, 'candles' | 'fullCandles' | 'replay'>): Candle[] {
  return s.fullCandles ?? selectBars(s);
}

/** The bars the chart would show without a replay cut: what backtests and optimizer runs use (a chart range still crops). */
export function selectBars(s: Pick<ChartState, 'candles' | 'replay'>): Candle[] {
  return s.replay?.phase === 'active' ? s.replay.source : s.candles;
}

/**
 * The market a Pine script on this chart sees: the shown dataset's when one is shown (symbol from its name, prefix
 * from its source, timeframe from its bar length), else the picked provider, symbol and interval.
 */
export function marketOf(
  s: Pick<ChartState, 'providerId' | 'symbol' | 'timeframe' | 'activeDatasetId'>,
  datasets: readonly Dataset[],
): PineMarket {
  const ds = s.activeDatasetId ? datasets.find((d) => d.id === s.activeDatasetId) : undefined;
  if (!ds) return { providerId: s.providerId, symbol: s.symbol, interval: s.timeframe };
  const symbol = ds.name.replace(/\.[A-Za-z0-9]{1,4}$/, '').trim() || ds.description.trim() || 'DATASET';
  return {
    providerId: ds.source || 'dataset',
    symbol,
    ...(parseInterval(ds.barLabel) ? { interval: ds.barLabel } : ds.barSeconds > 0 ? { barSeconds: ds.barSeconds } : {}),
    dataset: true,
  };
}

/** What a chart starts from: the part of the saved prefs that belongs to one chart. */
export interface ChartInitial {
  providerId: string;
  symbol: string;
  timeframe: Interval;
  bars: number;
  indicators: IndicatorSpec[];
  btConfig: BacktestConfig;
  showTrades: boolean;
  btRange: TimeRange;
  priceScaleMode: PriceScaleModeId;
  chartType: ChartTypeId;
  footprintSettings: FootprintSettings;
  tpoSettings: TpoSettings;
}

export function defaultChartInitial(): ChartInitial {
  return {
    providerId: 'binance',
    symbol: 'BTCUSDT',
    timeframe: '1h',
    bars: 5000,
    indicators: [
      { ...defaultIndicator('volume'), id: 'ind_volume_default' },
      { ...defaultIndicator('sma'), params: { length: 20 }, id: 'ind_sma20_default', color: '#f59e0b' },
    ],
    btConfig: defaultBacktestConfig(),
    showTrades: true,
    btRange: { from: null, to: null },
    priceScaleMode: DEFAULT_PRICE_SCALE_MODE,
    chartType: DEFAULT_CHART_TYPE,
    footprintSettings: { ...DEFAULT_FOOTPRINT_SETTINGS },
    tpoSettings: { ...DEFAULT_TPO_SETTINGS },
  };
}

/** A chart's only link to app state; tests can pass a stub. */
export interface ChartEnv {
  pushToast(kind: 'info' | 'success' | 'error', text: string): void;
  pushMessage(source: string, severity: MessageSeverity, text: string): void;
  /** IANA zone every date is shown in. */
  timeZone(): string;
  /** Whether higher timeframes are built from lower ones. */
  buildTimeframes(): boolean;
  /** How history loads: the latest page plus older pages on scroll, or everything at once. */
  historyLoading(): HistoryLoading;
  /** Whether a Pine script's live bar sees the forming higher-timeframe bar (TradingView) or only finished ones. */
  pineHigherBars(): 'forming' | 'finished';
  /** Where backtests, optimizer runs and Monte Carlo runs start: in this tab or on the server. Read when a job starts. */
  jobPlace(): JobSetting;
  /** The saved local datasets. */
  datasets(): Dataset[];
  addDataset(dataset: Dataset): void;
  removeDataset(id: string): void;
  /** The saved default a new indicator of `kind` starts from, if any. */
  indicatorDefault?(kind: IndicatorKind): IndicatorDefault | null;
  /** A persisted per-chart field changed: the app should save the prefs. */
  onPrefsChange(): void;
  /** A committed change on chart `sourceId` that the other charts of the layout may follow (see lib/layoutSync). */
  onSync(sourceId: string, change: SyncChange): void;
}

export interface ChartState {
  id: string;

  /* preferences (persisted) */
  providerId: string;
  symbol: string;
  timeframe: Interval;
  bars: number;
  indicators: IndicatorSpec[];
  showTrades: boolean;
  /** How the main pane's price scale maps prices (persisted per chart). */
  priceScaleMode: PriceScaleModeId;
  /** How the main price series is drawn (persisted per chart). */
  chartType: ChartTypeId;
  /** The Volume Footprint's settings (persisted per chart). */
  footprintSettings: FootprintSettings;
  tpoSettings: TpoSettings;
  /** Pine run state by indicator id (not persisted). */
  pineRuns: Record<string, PineRunState>;
  selectedPineId: string | null;

  /** Whether the Tape view stands in the chart's place (not persisted, not synced). */
  tape: boolean;
  /** Whether the Tape view is zoomed in far enough for microstructure mode (not persisted, not synced). */
  tapeMicro: boolean;

  /* market data */
  candles: Candle[];
  /** Changes whenever the full dataset is replaced (forces a chart rebuild). */
  dataKey: string;
  /** Chart range window (UTC seconds) applied to the loaded bars; null = none (not persisted). */
  chartRange: TimeRange | null;
  /** The full loaded bars while a chart range crops `candles`; null otherwise. */
  fullCandles: Candle[] | null;
  /** True while `fullCandles` is a span fetched from the provider for the chart range. */
  chartRangeFetched: boolean;
  dataLabel: string;
  /** True once the provider has no bars older than the first loaded one, so paging stops (reset by every new series). */
  historyStart: boolean;
  /** True while an older page is being fetched. */
  olderLoading: boolean;
  activeDatasetId: string | null;
  loadState: LoadState;
  /**
   * Bar replay (not persisted). While `active`, `candles` is `source.slice(0, cursor + 1)` and `source` holds the
   * bars shown when replay began, plus any live bars that arrived since. `picking` waits for a start bar.
   */
  replay: ReplayState | null;

  /* live streaming */
  live: boolean;
  liveStatus: LiveStatus;
  liveDetail: string;
  /** the person's live choice, apart from the stream state; never persisted */
  liveWanted: boolean;

  /* backtest */
  btConfig: BacktestConfig;
  /** Time window the backtester and optimizer run on (UTC seconds, null = open end). */
  btRange: TimeRange;
  btRunning: boolean;
  btProgress: number;
  /** Step of the running backtest, null when none runs or before the first report. */
  btStage: BacktestStage | 'history' | null;
  btResult: BacktestResult | null;
  btError: string | null;
  /** Monte Carlo settings of the Results tab. */
  mcConfig: MonteCarloOptions;
  mcRunning: boolean;
  mcError: string | null;
  /** The last Monte Carlo result and the backtest result it came from; only current while `source === btResult`. */
  mcResult: { source: BacktestResult; result: MonteCarloResult; options: MonteCarloOptions } | null;
  /** Inputs declared by the Pine script in the Backtest panel (not persisted). */
  pineInputs: PineInput[];

  /* optimizer */
  optConfig: OptimizeConfig;
  optRunning: boolean;
  optProgress: number;
  /** 'history' while a run loads the older bars its range needs; null otherwise. */
  optStage: 'history' | null;
  /** The last finished run, with the settings it ran with (kept for the export). */
  optResult: {
    rows: OptimizeRow[];
    keys: string[];
    metric: MetricKey;
    combos: number;
    errored: number;
    validation?: ValidationOutput;
    walkForward?: WalkForwardOutput;
    context: OptimizeRunContext;
  } | null;

  /** A one-shot request to show a time span on the chart (set after a run extended history); the chart applies it and clears it. */
  viewRequest: { from: number; to: number; id: string } | null;
  /** A one-shot request to pick a drawing tool (the rail entry's key); the chart's panel consumes and clears it. */
  toolRequest: { key: string; id: string } | null;
  /** The view this chart had when its layout tab was left (not persisted); its panel restores it and clears it. */
  viewMemo: ViewMemo | null;


  /* actions */
  setProvider(id: string, opts?: BroadcastOpt): void;
  /** Switches to a watchlist item's provider and symbol and loads the chart once. */
  openWatchItem(providerId: string, symbol: string, opts?: BroadcastOpt): void;
  setSymbol(symbol: string, opts?: { load?: boolean } & BroadcastOpt): void;
  setTimeframe(tf: Interval, opts?: { load?: boolean } & BroadcastOpt): void;
  /** Turns the Tape view on (only on a market with order flow) or off; the chart behind it is kept as it is. */
  setTape(on: boolean): void;
  /** The Tape view reports whether microstructure is engaged. */
  setTapeMicro(on: boolean): void;
  setBars(bars: number): void;
  loadData(): Promise<void>;
  /**
   * Loads the page of bars before the first loaded one and merges it in (same series, same `dataKey`). One page in
   * flight at a time: a call meanwhile returns that page's result. Never pages a dataset, a chart range or a replay.
   */
  loadOlder(pageBars?: number, opts?: { run?: boolean }): Promise<OlderResult>;
  /**
   * Pages older bars in until the first loaded bar is at or before `time`, or the history start, a failure or the cap
   * stops it, and says which: covered, the history start, skipped (nothing to page, the data changed, or the cap) or an error.
   */
  loadHistoryTo(time: number, opts?: { pageBars?: number; run?: boolean }): Promise<HistoryToResult>;
  clearViewRequest(): void;
  requestTool(entryKey: string): void;
  clearToolRequest(): void;
  clearData(): void;
  /**
   * The chart's layout tab is left and the chart kept: stops the live stream (`liveWanted` stays), pauses replay
   * playback and holds Pine runs back. The bars and `dataKey` are kept.
   */
  park(): void;
  /** The tab is back: reconnects a stream `park` stopped, fetches only the bars missed, and runs the held Pine work. */
  resume(): void;
  addDataset(input: { name: string; candles: Candle[]; source: string; description: string; barSeconds: number; barLabel: string }): string;
  saveCurrentDataset(name?: string): void;
  activateDataset(id: string): void;
  removeDataset(id: string): void;
  /** Adds an indicator and returns its id. */
  addIndicator(kind: IndicatorKind): string;
  removeIndicator(id: string): void;
  /** Removes several indicators in one update. */
  removeIndicators(ids: readonly string[]): void;
  /** Puts these specs on the chart in place of its own, in one update; each Pine one runs on this chart's bars. */
  replaceIndicators(specs: readonly IndicatorSpec[]): void;
  updateIndicator(id: string, patch: Partial<Pick<IndicatorSpec, 'params' | 'color' | 'visible' | 'source' | 'showOn' | 'style'>> & { inputs?: Record<string, PineInputValue>; calculation?: PineCalculation }): void;
  /** Replaces a whole indicator spec (the settings dialog's Cancel and Reset); Pine reruns when what it computes from differs. */
  restoreIndicator(id: string, spec: IndicatorSpec): void;
  /** The indicator whose settings dialog this chart shows (not saved). */
  settingsId: string | null;
  openIndicatorSettings(id: string | null): void;
  /** Pine: keeps edited editor text as a draft (no run); cleared when it equals the applied source. */
  setPineDraft(id: string, text: string): void;
  /** Pine: puts the draft on the chart as the source and runs it once. No-op without a draft. */
  applyPineDraft(id: string): void;
  /** Re-runs every Pine indicator (a setting that changes what a run sees). */
  rerunPine(): void;
  setShowTrades(v: boolean): void;
  setPriceScaleMode(mode: PriceScaleModeId, opts?: BroadcastOpt): void;
  setChartType(type: ChartTypeId): void;
  setFootprintSettings(patch: Partial<FootprintSettings>): void;
  setTpoSettings(patch: Partial<TpoSettings>): void;
  setBtConfig(patch: Partial<BacktestConfig>): void;
  setBtRange(range: TimeRange): void;
  /**
   * Shows a time window of the chart: crops the loaded bars, or fetches the span from the provider
   * when it lies outside them; an open range clears. Resolves true when applied.
   */
  setChartRange(range: TimeRange, opts?: BroadcastOpt): Promise<boolean>;
  clearChartRange(opts?: BroadcastOpt): Promise<void>;
  /** Replay: wait for a start bar, begin at a time, step, play, pause, change speed, leave. */
  startReplayPick(): void;
  cancelReplay(): void;
  /** Replay: from an active replay, go back to choosing a start bar; Cancel there resumes the replay. */
  reselectReplayStart(): void;
  startReplayAt(time: number): boolean;
  stepReplay(delta: number): void;
  playReplay(): void;
  pauseReplay(): void;
  setReplaySpeed(speed: number): void;
  exitReplay(): void;
  runBacktest(): Promise<void>;
  refreshPineInputs(): Promise<void>;
  clearBacktest(): void;
  setMcConfig(patch: Partial<MonteCarloOptions>): void;
  /** Reshuffles or resamples the current backtest's trades; a reply that lands after the backtest was replaced is dropped. */
  runMonteCarlo(): Promise<void>;
  setOptConfig(patch: Partial<OptimizeConfig>): void;
  runOptimizer(): Promise<void>;
  /** Stop a running optimizer sweep and bring back the result shown before it started. */
  cancelOptimizer(): void;
  applyOptimizeRow(row: OptimizeRow): Promise<void>;
  setLive(v: boolean): void;
}

export type ChartStore = StoreApi<ChartState>;

const RISK_NEEDS_STOP = 'Risk per trade needs a stop loss';

/** Risk sizing is set but no stop loss is on (Pine sizes in its own script, so it is exempt). */
function riskNeedsStop(c: BacktestConfig): boolean {
  return c.riskPct != null && c.strategyId !== 'pine' && !hasAnyStop(c);
}

/** The reason a run cannot start from its exit settings, or null. */
function exitsProblem(c: BacktestConfig): string | null {
  if (riskNeedsStop(c)) return RISK_NEEDS_STOP;
  if (c.strategyId !== 'pine' && rTargetNeedsStop(c)) return R_NEEDS_STOP;
  return null;
}

/**
 * The run request's config: the saved settings plus, for each stored TradingView indicator the run reads, its source
 * (fetched now, never saved). An indicator that is gone is left without a source and the run fails naming it.
 */
export async function withRoleSources(config: BacktestConfig): Promise<BacktestConfig> {
  if (!config.pineRoles?.length) return config;
  let used: string[];
  try {
    used = rolesInUse(config).map((r) => r.indicatorId);
  } catch {
    return config; // malformed roles fail in the run itself, with a plain message
  }
  const sources = new Map<string, string | null>();
  await Promise.all(
    [...new Set(used)].map(async (id) => {
      const res = await fetch(`/api/pine/indicators/${encodeURIComponent(id)}`);
      if (res.status === 404) return void sources.set(id, null);
      if (!res.ok) throw new Error(`Could not load the stored TradingView indicator (${res.status})`);
      const body = (await res.json()) as { source?: unknown };
      sources.set(id, typeof body.source === 'string' ? body.source : null);
    }),
  );
  return {
    ...config,
    pineRoles: config.pineRoles.map((r) => {
      const { source: _drop, ...rest } = r;
      const source = sources.get(r.indicatorId);
      return source ? { ...rest, source } : rest;
    }),
  };
}

/** A spec as it is stored: no `showOn` key for all intervals (an empty list stays: no interval) and no empty style. */
function tidySpec(spec: IndicatorSpec): IndicatorSpec {
  let out = spec;
  if ('showOn' in out && !out.showOn) {
    const { showOn: _unused, ...rest } = out;
    void _unused;
    out = rest;
  }
  if ('style' in out) {
    const style = tidy(out.style);
    if (!style) {
      const { style: _s, ...rest } = out;
      void _s;
      out = rest;
    } else if (style !== out.style) out = { ...out, style };
  }
  return out;
}

export function createChartStore(id: string, initial: ChartInitial, env: ChartEnv): ChartStore {
  return createStore<ChartState>()((set, get) => {
  const id0 = id; // the chart's id, for actions whose own argument is named id
  /* Per-chart singletons: each chart owns its own live stream, replay timer and request tokens. */
  let liveHandle: LiveHandle | null = null;
  /** The running optimizer sweep: its cancel handle and the result shown before it started. */
  let mcToken = 0;
  /** The server job the shown backtest came from (null for a browser run), so a Monte Carlo job can be matched to it after a reload. */
  let btRun: { result: BacktestResult; id: string } | null = null;
  const shownRunId = (): string | null => (btRun && btRun.result === get().btResult ? btRun.id : null);
  /** Options every server-capable job passes: the fallback notice, once. */
  /** "on the server (Auto)": where a job ran, with "(Auto)" when Auto chose the place. */
  const ranWhere = (job: JobRun): string => `${job.place() === 'server' ? 'on the server' : 'in the browser'}${job.auto ? ' (Auto)' : ''}`;
  /** Auto had nothing to choose by, so the job ran in the browser: say so once, at the end of the finish message. */
  const autoNote = (job: JobRun): string => (job.unmeasured ? ` ${AUTO_UNMEASURED}` : '');
  const serverNotice = (source: string): JobOptions['onFallback'] => (reason) => {
    const text = `Server jobs unavailable (${reason}); running in the browser`;
    env.pushToast('info', text);
    env.pushMessage(source, 'info', text);
  };
  /** A result shown by a reattach before the chart's first bars arrived: the bars' arrival must not clear it. */
  let restoredBeforeBars = false;
  const reattachServerJobs = (): void => {
    const failText = (restarted: boolean, label: string, err: Error): string => (restarted ? err.message : `${label} failed: ${err.message}`);
    void reattachJobs({
      chartId: id0,
      current: () => ({ symbol: get().symbol, timeframe: get().timeframe, strategyId: get().btConfig.strategyId, runId: shownRunId() }),
      running(kind, pct, stage, cancel) {
        if (kind === 'run') set({ btRunning: true, btProgress: pct, btStage: stage ?? null, btError: null });
        else if (kind === 'montecarlo') set({ mcRunning: true, mcError: null });
        else {
          if (!optRun) optRun = { cancel, previous: get().optResult };
          set({ optRunning: true, optProgress: pct });
        }
      },
      done(kind, record, body) {
        if (kind === 'run') {
          const result = body.result as BacktestResult;
          btRun = { result, id: record.id };
          if (get().candles.length === 0) restoredBeforeBars = true;
          set({ btResult: result, btRunning: false, btProgress: 0, btStage: null });
        } else if (kind === 'montecarlo') {
          const source = get().btResult;
          if (!source || shownRunId() !== record.sourceRunId) return set({ mcRunning: false });
          set({ mcResult: { source, result: body.result as MonteCarloResult, options: record.options ?? get().mcConfig }, mcRunning: false });
        } else if (!record.context) {
          optRun = null;
          set({ optRunning: false, optProgress: 0 });
        } else {
          optRun = null;
          if (get().candles.length === 0) restoredBeforeBars = true;
          const b = body as unknown as NonNullable<ChartState['optResult']>;
          set({
            optResult: { rows: b.rows, keys: b.keys, metric: b.metric, combos: b.combos, errored: b.errored, validation: b.validation, walkForward: b.walkForward, context: record.context },
            optRunning: false,
            optProgress: 1,
          });
        }
      },
      failed(kind, err) {
        const restarted = err instanceof ServerRestartedError;
        if (kind === 'run') set({ btRunning: false, btProgress: 0, btStage: null, btError: restarted ? null : err.message });
        else if (kind === 'montecarlo') set({ mcRunning: false });
        else {
          optRun = null;
          set({ optRunning: false, optProgress: 0 });
        }
        env.pushToast('error', failText(restarted, kind === 'run' ? 'Backtest' : kind === 'optimize' ? 'Optimizer' : 'Monte Carlo', err));
      },
      stopped(kind) {
        if (kind === 'run') set({ btRunning: false, btProgress: 0, btStage: null });
        else if (kind === 'montecarlo') set({ mcRunning: false });
        else {
          optRun = null;
          set({ optRunning: false, optProgress: 0 });
        }
      },
      note: (text) => env.pushMessage('Backtest', 'info', text),
    });
  };
  let optRun: { cancel: () => void; previous: ChartState['optResult'] } | null = null;
  /** The replay play timer; every path that ends replay clears it. */
  let replayTimer: ReturnType<typeof setTimeout> | null = null;
  const clearReplayTimer = () => {
    if (replayTimer != null) clearTimeout(replayTimer);
    replayTimer = null;
  };
  /** Bumped by every data load and chart range fetch; only the newest result may be applied. */
  let requestToken = 0;
  /** Bumped whenever a live stream starts or stops, so a late backfill can tell it is stale. */
  let liveSession = 0;
  /** Bumped whenever the series is replaced or cropped, so an older page in flight can tell it is stale. */
  let olderSeq = 0;
  let olderInflight: Promise<OlderResult> | null = null;
  /** Set while the chart's layout tab is not on screen: no stream and no Pine runs start until `resume`. */
  let parked = false;
  /** A live stream that was on, or became due, while parked. */
  let resumeStream = false;
  /** Pine indicators whose run came due while parked. */
  const pinePending = new Set<string>();

  /** Whether a run over `range` must first load history: a live series that can page older, with From open or before the first loaded bar. */
  const runNeedsHistory = (range: TimeRange): boolean => runNeedsHistoryOf(get(), range);

  /**
   * Loads the older bars a run's range needs. `ok` is false when the load failed or the chart's data changed meanwhile;
   * `extended` says the history was paged (so the chart should move to the range). The cap or the history start stopping
   * short of From is not a failure: the run uses what exists.
   */
  const loadRunHistory = async (from: number | null): Promise<{ ok: boolean; extended: boolean }> => {
    const s0 = get();
    const same = () => {
      const n = get();
      return (
        n.dataKey === s0.dataKey &&
        n.providerId === s0.providerId &&
        n.symbol === s0.symbol &&
        n.timeframe === s0.timeframe &&
        n.activeDatasetId == null &&
        n.chartRange == null &&
        n.replay == null
      );
    };
    const r =
      from == null
        ? await get().loadHistoryTo(-Infinity, { pageBars: MAX_BARS, run: true })
        : await get().loadHistoryTo(from, { pageBars: runPageBars(s0.timeframe, from, s0.candles[0].time), run: true });
    if (!same() || r === 'error') return { ok: false, extended: false };
    return { ok: true, extended: true }; // covered, the history start, or the cap on an unchanged chart
  };

  /** Moves the chart to a run's range: From (or the first loaded bar) to To (or the last bar). */
  const requestRunView = (from: number) => {
    const c = get().candles;
    if (c.length === 0) return;
    const start = Math.max(from, c[0].time);
    const end = get().btRange.to ?? c[c.length - 1].time;
    if (end > start) set({ viewRequest: { from: start, to: end, id: uid('view_') } });
  };

  /** `source: 'built'` when the setting is on and the provider is a remote one (the demo provider ignores it). */
  const sourceOpt = (provider: { offline?: boolean }): { source?: Source } =>
    env.buildTimeframes() && !provider.offline ? { source: 'built' } : {};

  /** The chart's market for a Pine run, with the Build setting so other timeframes are asked for the same way as the chart's. */
  const pineMarket = (): PineMarket => {
    const m0 = marketOf(get(), env.datasets());
    const m: PineMarket = m0.dataset || !sourceOpt(getProvider(m0.providerId)).source ? m0 : { ...m0, source: 'built' };
    return env.pineHigherBars() === 'finished' ? { ...m, higherBars: 'finished' } : m;
  };

  /* ---- Pine runs: one at a time per indicator, results from superseded runs dropped ---- */
  const pineInflight = new Set<string>();
  const pineDirty = new Set<string>();

  const setPineRun = (id: string, patch: PineRunState | null) => {
    const next = { ...get().pineRuns };
    if (patch) next[id] = patch;
    else delete next[id];
    set({ pineRuns: next });
  };

  const sameInputs = (a: Record<string, unknown>, b: Record<string, unknown>) => {
    const ka = Object.keys(a);
    return ka.length === Object.keys(b).length && ka.every((k) => k in b && Object.is(a[k], b[k]));
  };

  const runPineIndicator = async (id: string): Promise<void> => {
    const spec = get().indicators.find((i) => i.id === id);
    if (!spec || spec.kind !== 'pine') return;
    const { candles, dataKey } = get();
    if (candles.length === 0) return;
    if (parked) {
      pineDirty.delete(id);
      pinePending.add(id);
      return;
    }
    pineInflight.add(id);
    pineDirty.delete(id);
    const { source, inputs, calculation } = { source: spec.source ?? '', inputs: spec.inputs ?? {}, calculation: spec.calculation };
    const prev = get().pineRuns[id];
    setPineRun(id, { ...prev, running: true });
    let outcome: PineRunOutcome;
    try {
      const res = await workerCall({ type: 'pine', source, candles, inputs, market: pineMarket(), ...(calculation && { calculation }) });
      outcome =
        res.type === 'pineResult' ? res.outcome : { ok: false, error: { message: 'Unexpected worker reply' } };
    } catch (err) {
      outcome = { ok: false, error: { message: err instanceof Error ? err.message : String(err) } };
    }
    pineInflight.delete(id);
    if (!get().indicators.some((i) => i.id === id)) {
      setPineRun(id, null);
      return;
    }
    if (pineDirty.has(id)) {
      // Source or inputs changed, or newer bars were requested, while this ran. A result that still holds
      // for the current bars (same source and inputs, bars a prefix of the current ones) is kept so a slow
      // run shows during a replay; the usual draw filter hides anything past the visible bars.
      const now = get().indicators.find((i) => i.id === id);
      if (
        outcome.ok &&
        now &&
        (now.source ?? '') === source &&
        sameInputs(now.inputs ?? {}, inputs) &&
        sameInputs({ ...now.calculation }, { ...calculation }) &&
        runIsPrefixOf(candles, get().candles)
      ) {
        setPineRun(id, { running: true, result: outcome, candles, dataKey });
      }
      void runPineIndicator(id);
      return;
    }
    if (outcome.ok) setPineRun(id, { running: false, result: outcome, candles, dataKey });
    else setPineRun(id, { running: false, error: outcome.error });
  };

  /** (Re)run one pine indicator, or coalesce into the run already in flight. */
  const schedulePine = (id: string) => {
    const spec = get().indicators.find((i) => i.id === id);
    if (!spec || spec.kind !== 'pine' || !spec.visible) return;
    if (pineInflight.has(id)) pineDirty.add(id);
    else void runPineIndicator(id);
  };

  const schedulePineAll = () => {
    for (const i of get().indicators) if (i.kind === 'pine') schedulePine(i.id);
  };

  const dropReplay = () => clearReplayTimer();

  const setCandles = (candles: Candle[], dataLabel: string, activeDatasetId: string | null) => {
    dropReplay();
    if (activeDatasetId != null && (get().live || liveHandle)) stopLive(); // a local dataset never streams
    const keepResults = restoredBeforeBars && get().candles.length === 0;
    restoredBeforeBars = false;
    set({
      candles,
      chartRange: null,
      fullCandles: null,
      chartRangeFetched: false,
      dataKey: uid('data_'),
      replay: null,
      dataLabel,
      activeDatasetId,
      loadState: 'ready',
      ...(keepResults ? {} : { btResult: null, btError: null, optResult: null }),
      historyStart: false,
      olderLoading: false,
    });
    olderSeq++;
    olderInflight = null;
    // Posting a long history to the Pine worker copies every bar: in a task of its own, not on top of the new bars'.
    if (candles.length >= LARGE_DATA_BARS) setTimeout(schedulePineAll, 0);
    else schedulePineAll();
  };

  const applyRange = (slice: Candle[], full: Candle[], range: TimeRange, fetched: boolean) => {
    dropReplay();
    olderSeq++;
    olderInflight = null;
    set({ olderLoading: false });
    set({
      replay: null,
      candles: slice,
      fullCandles: full,
      chartRange: { from: range.from, to: range.to },
      chartRangeFetched: fetched,
      dataKey: uid('data_'),
      btResult: null,
      btError: null,
      optResult: null,
    });
    schedulePineAll();
  };

  const restoreFull = (fullCandles: Candle[]) => {
    dropReplay();
    set({
      replay: null,
      candles: fullCandles,
      fullCandles: null,
      chartRange: null,
      dataKey: uid('data_'),
      btResult: null,
      btError: null,
      optResult: null,
    });
    schedulePineAll();
  };

  const stopLive = () => {
    liveSession++;
    liveHandle?.stop();
    liveHandle = null;
    set({ live: false, liveStatus: 'off', liveDetail: '' });
  };

  // Opens the live stream for the current symbol and timeframe (a no-op target is the caller's check).
  // `catchUp` (a parked chart coming back) keeps a replay and fetches the missed bars once connected.
  const startStream = (catchUp = false) => {
    const { providerId, symbol, timeframe } = get();
    const provider = getProvider(providerId);
    if (!provider.startLive) return;
    if (parked) {
      resumeStream = true;
      return;
    }
    if (!catchUp) get().exitReplay(); // live bars land at the end of the real chart
    if (get().chartRangeFetched) {
      // a fetched span is not the latest bars: reload them, which reconnects live
      set({ live: true, liveStatus: 'connecting', liveDetail: '' });
      void get().loadData().then(() => {
        if (get().loadState === 'error') stopLive();
      });
      return;
    }
    const { fullCandles } = get();
    if (fullCandles) restoreFull(fullCandles); // live bars land at the end of the full data
    liveSession++;
    const session = liveSession;
    liveHandle?.stop();
    set({ live: true, liveStatus: 'connecting', liveDetail: '' });

    // After an outage (the exchange feed or the connection to the server) the stream
    // resumes at the current bar: fetch what was missed once and merge it by time.
    const liveBars = () => {
      const rp = get().replay;
      return rp?.phase === 'active' ? rp.source : get().candles;
    };
    let backfilling = false;
    const backfill = async (): Promise<void> => {
      const bars = liveBars();
      const last = bars[bars.length - 1];
      if (!last || backfilling) return;
      backfilling = true;
      const dataKey = get().dataKey;
      const elapsed = Math.floor((Date.now() / 1000 - last.time) / intervalSeconds(timeframe));
      const count = Math.min(MAX_BARS, Math.max(2, elapsed + 2));
      try {
        const recent = await provider.fetchHistory({ symbol, timeframe, bars: count, ...sourceOpt(provider) });
        if (session !== liveSession || get().dataKey !== dataKey) return; // stopped or switched meanwhile
        const rp = get().replay;
        if (rp?.phase === 'active') set({ replay: { ...rp, source: mergeCandles(rp.source, recent) } });
        else {
          set({ candles: mergeCandles(get().candles, recent) });
          schedulePineAll();
        }
      } catch (err) {
        if (session !== liveSession) return;
        env.pushMessage(
          'Live',
          'warning',
          `Live data came back for ${symbol} ${timeframe}, but the bars missed meanwhile could not be loaded (${err instanceof Error ? err.message : String(err)}). The chart may have a gap; reload the data to fill it.`,
        );
      } finally {
        backfilling = false;
      }
    };

    // A drop can surface as reconnecting -> connecting -> live (the server relay opens a fresh upstream
    // entry, so its first status is 'connecting'), so remember any disruption, not just the status before live.
    let wasLive = false;
    let disrupted = catchUp;
    liveHandle = provider.startLive({
      symbol,
      timeframe,
      ...sourceOpt(provider),
      onLog: (severity, text) => env.pushMessage('Live', severity, text),
      onStatus: (status, detail) => {
        set({ liveStatus: status, liveDetail: detail ?? '', live: status !== 'off' });
        if (status === 'reconnecting' || status === 'error' || (status === 'connecting' && wasLive)) disrupted = true;
        if (status === 'live') {
          if (disrupted) void backfill();
          disrupted = false;
          wasLive = true;
        }
      },
      onKline: (candle, closed) => {
        const rp = get().replay;
        if (rp?.phase === 'active') {
          // the chart stays where replay is; the live bar waits in the source
          const next = applyKline(rp.source, candle);
          if (next !== rp.source) set({ replay: { ...rp, source: next } });
        } else {
          const prev = get().candles;
          const next = applyKline(prev, candle);
          if (next !== prev) {
            set({ candles: next });
            schedulePineAll();
          }
        }
        if (closed && get().showTrades && get().btResult) {
          /* keep backtest results untouched; user re-runs manually */
        }
      },
    });
  };

  /** Tape stays on only where the new market has order flow. */
  const tapeOn = (providerId: string) => ({ tape: get().tape && orderFlowSupport(providerId) });

  const state: ChartState = {
    id,
    ...initial,
    pineRuns: {},
    settingsId: null,
    selectedPineId: null,
    tape: false,
    tapeMicro: false,
    candles: [],
    dataKey: '',
    chartRange: null,
    fullCandles: null,
    chartRangeFetched: false,
    dataLabel: '',
    historyStart: false,
    olderLoading: false,
    activeDatasetId: null,
    loadState: 'idle',
    replay: null,
    live: false,
    liveStatus: 'off',
    liveDetail: '',
    liveWanted: true,
    pineInputs: [],
    btRunning: false,
    btProgress: 0,
    btStage: null,
    btResult: null,
    btError: null,
    mcConfig: { ...DEFAULT_MONTE_CARLO },
    mcRunning: false,
    mcError: null,
    mcResult: null,
    optConfig: defaultOptimizeConfig(initial.btConfig),
    optRunning: false,
    optProgress: 0,
    optStage: null,
    optResult: null,
    viewRequest: null,
    toolRequest: null,
    viewMemo: null,

    setProvider(id, opts) {
      const provider = getProvider(id);
      stopLive();
      set({
        providerId: id,
        symbol: provider.defaultSymbol,
        timeframe: provider.defaultTimeframe,
        ...tapeOn(id),
      });
      env.onPrefsChange();
      void get().loadData();
      if (opts?.broadcast !== false) env.onSync(id0, { kind: 'symbol', providerId: id, symbol: provider.defaultSymbol });
    },

    openWatchItem(providerId, symbol, opts) {
      stopLive();
      set({ providerId, symbol, ...tapeOn(providerId) });
      env.onPrefsChange();
      void get().loadData();
      if (opts?.broadcast !== false) env.onSync(id0, { kind: 'symbol', providerId, symbol });
    },

    setSymbol(symbol, opts) {
      set({ symbol });
      env.onPrefsChange();
      if (opts?.load) {
        void get().loadData();
        if (opts.broadcast !== false) env.onSync(id0, { kind: 'symbol', providerId: get().providerId, symbol });
      }
    },

    setTimeframe(tf, opts) {
      stopLive();
      set({ timeframe: tf, tape: false });
      env.onPrefsChange();
      if (opts?.load !== false) {
        void get().loadData();
        if (opts?.broadcast !== false) env.onSync(id0, { kind: 'interval', timeframe: tf });
      }
    },
    setTape(on) {
      set({ tape: on && orderFlowSupport(marketOf(get(), env.datasets()).providerId) });
    },
    setTapeMicro(on) {
      set({ tapeMicro: on });
    },
    setBars(bars) {
      set({ bars });
      env.onPrefsChange();
    },

    async loadData() {
      const { providerId, symbol, timeframe, bars: savedBars } = get();
      const bars = env.historyLoading() === 'scroll' ? HISTORY_PAGE_BARS : savedBars;
      const provider = getProvider(providerId);
      const tf = servable(provider, timeframe) ? timeframe : provider.defaultTimeframe;
      const token = ++requestToken;
      get().exitReplay();
      set({ loadState: 'loading', timeframe: tf });
      try {
        // Bars made in the page arrive without a network wait: for a long history, let the loading state paint first,
        // and show the bars in a task after the one that made them.
        const inPage = provider.offline && bars >= LARGE_DATA_BARS;
        if (inPage) await afterPaint();
        if (token !== requestToken) return;
        const candles = await provider.fetchHistory({ symbol, timeframe: tf, bars, ...sourceOpt(provider) });
        if (inPage) await nextTask();
        if (token !== requestToken) return; // a newer load or range fetch owns the data now
        if (candles.length < 2) throw new Error(`Not enough data returned for ${symbol}.`);
        setCandles(candles, `${provider.name} · ${toPrefixed(providerId, symbol)} · ${tf}`, null);
        const s = get();
        if (s.liveWanted && provider.startLive) startStream(); // (re)connect for the new symbol/tf
        else if (s.live || liveHandle) stopLive();
      } catch (err) {
        if (token !== requestToken) return;
        set({ loadState: 'error' });
        env.pushToast('error', `Could not load data: ${err instanceof Error ? err.message : String(err)}`);
      }
    },

    loadOlder(pageBars, opts) {
      if (olderInflight) return olderInflight;
      const s = get();
      if (
        (env.historyLoading() !== 'scroll' && !opts?.run) ||
        s.historyStart ||
        s.activeDatasetId != null ||
        s.chartRange != null ||
        s.replay != null ||
        s.candles.length === 0 ||
        !belowHistoryCap(s.candles.length)
      ) {
        return Promise.resolve('skipped');
      }
      const { providerId, symbol, timeframe, dataKey } = s;
      const provider = getProvider(providerId);
      const token = requestToken;
      const seq = ++olderSeq;
      const stale = () => {
        const now = get();
        return (
          seq !== olderSeq ||
          token !== requestToken ||
          now.dataKey !== dataKey ||
          now.providerId !== providerId ||
          now.symbol !== symbol ||
          now.timeframe !== timeframe ||
          now.activeDatasetId != null ||
          now.chartRange != null ||
          now.replay != null
        );
      };
      set({ olderLoading: true });
      const run = async (): Promise<OlderResult> => {
        try {
          const older = await provider.fetchHistory({ symbol, timeframe, ...nextPageRequest(s.candles[0].time, pageBars), ...sourceOpt(provider) });
          if (stale()) return 'skipped';
          const current = get().candles;
          if (isHistoryStart(older, current[0].time)) {
            set({ historyStart: true });
            return 'start';
          }
          set({ candles: mergeCandles(current, older) }); // merged at reply time: live ticks and backfill kept
          schedulePineAll();
          return 'loaded';
        } catch (err) {
          if (stale()) return 'skipped';
          if (err instanceof ApiHttpError && err.status === 404) {
            set({ historyStart: true });
            return 'start';
          }
          env.pushMessage(
            provider.name,
            'warning',
            `Older bars for ${symbol} ${timeframe} could not be loaded (${err instanceof Error ? err.message : String(err)}).${opts?.run ? '' : ' Scroll back again to retry.'}`,
          );
          return 'error';
        } finally {
          if (seq === olderSeq) {
            olderInflight = null;
            set({ olderLoading: false });
          }
        }
      };
      olderInflight = run();
      return olderInflight;
    },

    async loadHistoryTo(time, opts) {
      for (;;) {
        const { candles } = get();
        if (candles.length === 0) return 'skipped';
        if (candles[0].time <= time) return 'covered';
        const r = await get().loadOlder(opts?.pageBars, { run: opts?.run });
        if (r !== 'loaded') return r;
      }
    },

    clearViewRequest() {
      set({ viewRequest: null });
    },

    requestTool(entryKey) {
      set({ toolRequest: { key: entryKey, id: uid('tool_') } });
    },

    clearToolRequest() {
      set({ toolRequest: null });
    },

    park() {
      get().pauseReplay();
      parked = true;
      resumeStream = liveHandle != null || get().live;
      if (resumeStream) stopLive();
    },

    resume() {
      parked = false;
      if (resumeStream && get().liveWanted) startStream(true);
      resumeStream = false;
      const due = [...pinePending];
      pinePending.clear();
      for (const pineId of due) schedulePine(pineId);
    },

    clearData() {
      requestToken++; // a load still in flight must not fill, or stream on, a chart that is gone
      stopLive();
      dropReplay();
      set({
        replay: null,
        candles: [],
        chartRange: null,
        fullCandles: null,
        chartRangeFetched: false,
        dataKey: uid('data_'),
        dataLabel: '',
        historyStart: false,
        olderLoading: false,
        activeDatasetId: null,
        loadState: 'idle',
        btResult: null,
        btError: null,
        optResult: null,
        optStage: null,
        viewRequest: null,
      });
    },

    addDataset(input) {
      const dataset: Dataset = {
        id: uid('ds_'),
        createdAt: Date.now(),
        ...input,
      };
      env.addDataset(dataset);
      set({ activeDatasetId: dataset.id, ...tapeOn(dataset.source || 'dataset') });
      setCandles(dataset.candles, `Local · ${dataset.name}`, dataset.id);
      return dataset.id;
    },

    saveCurrentDataset(name) {
      const { dataLabel, activeDatasetId, providerId } = get();
      const candles = selectDataCandles(get());
      if (candles.length === 0) {
        env.pushToast('info', 'Nothing to save — load some data first.');
        return;
      }
      if (activeDatasetId && env.datasets().some((d) => d.id === activeDatasetId)) {
        env.pushToast('info', 'This dataset is already in your library.');
        return;
      }
      get().addDataset({
        name: name ?? `${dataLabel || 'Dataset'} · ${fmtTime(Date.now() / 1000, { dateOnly: true, timeZone: env.timeZone() })}`,
        candles,
        source: providerId,
        description: dataLabel,
        barSeconds: 0,
        barLabel: '',
      });
      env.pushToast('success', 'Saved to your local library — available offline.');
    },

    activateDataset(id) {
      const ds = env.datasets().find((d) => d.id === id);
      if (!ds) return;
      stopLive();
      set(tapeOn(ds.source || 'dataset'));
      setCandles(ds.candles, `Local · ${ds.name}`, ds.id);
      env.pushToast('info', `Loaded "${ds.name}" (${ds.candles.length} bars) — charting works fully offline.`);
    },

    removeDataset(id) {
      env.removeDataset(id);
      if (get().activeDatasetId === id) set({ activeDatasetId: null });
    },

    addIndicator(kind) {
      const indicators = [...get().indicators, defaultIndicator(kind, env.indicatorDefault?.(kind))];
      set({ indicators });
      env.onPrefsChange();
      const id = indicators[indicators.length - 1].id;
      if (kind === 'pine') schedulePine(id);
      return id;
    },

    removeIndicator(id) {
      get().removeIndicators([id]);
    },

    removeIndicators(ids) {
      let indicators = get().indicators;
      let selectedPineId = get().selectedPineId;
      const pineRuns = { ...get().pineRuns };
      for (const id of ids) {
        selectedPineId = nextPineSelection(indicators, selectedPineId, id);
        indicators = indicators.filter((i) => i.id !== id);
        delete pineRuns[id];
      }
      set({ indicators, selectedPineId, pineRuns });
      env.onPrefsChange();
    },

    replaceIndicators(specs) {
      const indicators = specs.map(tidySpec);
      const kept = new Set(indicators.map((i) => i.id));
      const { selectedPineId, settingsId, pineRuns } = get();
      set({
        indicators,
        selectedPineId: selectedPineId && kept.has(selectedPineId) ? selectedPineId : null,
        settingsId: settingsId && kept.has(settingsId) ? settingsId : null,
        pineRuns: Object.fromEntries(Object.entries(pineRuns).filter(([id]) => kept.has(id))),
      });
      env.onPrefsChange();
      schedulePineAll();
    },

    updateIndicator(id, patch) {
      set({
        indicators: get().indicators.map((i) =>
          i.id === id
            ? tidySpec({
                ...i,
                ...patch,
                params: { ...i.params, ...(patch.params ?? {}) },
                ...(i.kind === 'pine' && { inputs: { ...(i.inputs ?? {}), ...(patch.inputs ?? {}) } }),
                ...(i.kind === 'pine' && (i.calculation || patch.calculation) && { calculation: { ...i.calculation, ...patch.calculation } }),
              })
            : i,
        ),
      });
      env.onPrefsChange();
      if (patch.source !== undefined || patch.inputs !== undefined || patch.calculation !== undefined || patch.visible === true) schedulePine(id);
    },

    restoreIndicator(id, spec) {
      const before = get().indicators.find((i) => i.id === id);
      if (!before) return;
      const next = tidySpec({ ...spec, id });
      set({ indicators: get().indicators.map((i) => (i.id === id ? next : i)) });
      env.onPrefsChange();
      const same = (a: object | undefined, b: object | undefined) => JSON.stringify(a ?? {}) === JSON.stringify(b ?? {});
      if (next.kind === 'pine' && (next.source !== before.source || !same(next.inputs, before.inputs) || !same(next.calculation, before.calculation) || next.visible !== before.visible)) schedulePine(id);
    },

    openIndicatorSettings(id) {
      set({ settingsId: id });
    },

    setPineDraft(id, text) {
      set({
        indicators: get().indicators.map((i) => {
          if (i.id !== id || i.kind !== 'pine') return i;
          const { draft: _drop, ...rest } = i;
          return text === (i.source ?? '') ? rest : { ...rest, draft: text };
        }),
      });
      env.onPrefsChange();
    },

    applyPineDraft(id) {
      const cur = get().indicators.find((i) => i.id === id);
      if (!cur || cur.kind !== 'pine' || cur.draft === undefined) return;
      const draft = cur.draft;
      set({
        indicators: get().indicators.map((i) => {
          if (i.id !== id) return i;
          const { draft: _drop, ...rest } = i;
          return { ...rest, source: draft };
        }),
      });
      env.onPrefsChange();
      schedulePine(id);
    },

    rerunPine() {
      schedulePineAll();
    },

    setShowTrades(v) {
      set({ showTrades: v });
      env.onPrefsChange();
    },

    setPriceScaleMode(mode, opts) {
      set({ priceScaleMode: mode });
      env.onPrefsChange();
      if (opts?.broadcast !== false) env.onSync(id0, { kind: 'priceScale', mode });
    },

    setChartType(type) {
      set({ chartType: type });
      env.onPrefsChange();
    },

    setTpoSettings(patch) {
      set({ tpoSettings: sanitizeTpoSettings({ ...get().tpoSettings, ...patch }) });
      env.onPrefsChange();
    },

    setFootprintSettings(patch) {
      set({ footprintSettings: sanitizeFootprintSettings({ ...get().footprintSettings, ...patch }) });
      env.onPrefsChange();
    },

    setBtConfig(patch) {
      const btConfig = { ...get().btConfig, ...patch };
      set({ btConfig });
      env.onPrefsChange();
    },

    setBtRange(range) {
      set({ btRange: sanitizeTimeRange(range) });
      env.onPrefsChange();
    },

    async setChartRange(range, opts) {
      const state = get();
      const full = selectDataCandles(state);
      const open = range.from == null && range.to == null;
      const announce = (change: SyncChange) => {
        if (opts?.broadcast !== false) env.onSync(id0, change);
      };
      if (open) {
        await get().clearChartRange({ broadcast: false });
        announce({ kind: 'range', range: null });
        return true;
      }
      // The toast comes after the announce: layout sync dedupes it against the receivers' identical text.
      let paused = false;
      const pauseLive = () => {
        if (!get().live) return;
        stopLive();
        paused = true;
      };
      const pausedToast = () => {
        if (paused) env.pushToast('info', 'Live is paused while the chart is cropped. Clear the range to go live again.');
      };
      const crop = cropToChartRange(full, range);
      if (crop.ok) {
        pauseLive();
        applyRange(crop.slice, full, range, state.chartRangeFetched);
        announce({ kind: 'range', range });
        pausedToast();
        return true;
      }
      if (crop.error !== 'outside' || state.activeDatasetId != null) {
        env.pushToast('error', chartRangeErrorText(crop.error));
        return false;
      }

      // outside the provider's loaded bars: fetch that span
      const { providerId, symbol, timeframe } = state;
      const bars = env.historyLoading() === 'scroll' ? MAX_BARS : state.bars;
      const provider = getProvider(providerId);
      const token = ++requestToken;
      const req: HistoryRequest = { symbol, timeframe, bars, ...sourceOpt(provider) };
      if (range.from != null) req.from = range.from;
      if (range.to != null) req.to = range.to;
      set({ loadState: 'loading' });
      try {
        const fetched = await provider.fetchHistory(req);
        const now = get();
        if (token !== requestToken || now.providerId !== providerId || now.symbol !== symbol || now.activeDatasetId != null || now.timeframe !== timeframe) {
          return false; // stale: the user moved on, a newer request owns the state
        }
        const slice = sliceByTimeRange(fetched, range);
        if (slice.length < CHART_MIN_BARS) {
          set({ loadState: 'ready' });
          env.pushToast('error', chartRangeErrorText('too-few-bars'));
          return false;
        }
        pauseLive();
        applyRange(slice, fetched, range, true);
        set({ loadState: 'ready' });
        if (range.from != null && slice[0].time - range.from > intervalSeconds(timeframe)) {
          const date = fmtTime(slice[0].time, { timeZone: env.timeZone() });
          const text = `${provider.name} has data for this range only from ${date}`;
          env.pushMessage(provider.name, 'warning', text);
          env.pushToast('info', text);
        }
        announce({ kind: 'range', range });
        pausedToast();
        return true;
      } catch (err) {
        if (token !== requestToken) return false;
        set({ loadState: 'ready' });
        env.pushToast('error', `Could not load range: ${err instanceof Error ? err.message : String(err)}`);
        return false;
      }
    },

    async clearChartRange(opts) {
      const { fullCandles, chartRangeFetched } = get();
      if (opts?.broadcast !== false) env.onSync(id0, { kind: 'range', range: null });
      if (!fullCandles) return;
      if (chartRangeFetched || (get().liveWanted && getProvider(get().providerId).startLive)) {
        await get().loadData(); // back to the latest bars (and live); setCandles resets the range state
        return;
      }
      restoreFull(fullCandles);
    },

    startReplayPick() {
      if (get().candles.length < REPLAY_MIN_VISIBLE + 1) {
        env.pushToast('error', 'Load some data before starting a replay.');
        return;
      }
      if (get().replay) return;
      set({ replay: { phase: 'picking', source: [], cursor: 0, playing: false, speed: REPLAY_SPEEDS[0] } });
    },

    cancelReplay() {
      const rp = get().replay;
      if (rp?.phase !== 'picking') return;
      if (rp.resumeCursor == null) {
        set({ replay: null });
        return;
      }
      const source = get().candles;
      const cursor = stepPosition({ source, cursor: rp.resumeCursor }, 0);
      set({ replay: { phase: 'active', source, cursor, playing: false, speed: rp.speed }, candles: replayVisible(source, cursor) });
      schedulePineAll();
    },

    reselectReplayStart() {
      const rp = get().replay;
      if (rp?.phase !== 'active') return;
      clearReplayTimer();
      set({
        replay: { phase: 'picking', source: [], cursor: 0, playing: false, speed: rp.speed, resumeCursor: rp.cursor },
        candles: rp.source,
      });
      schedulePineAll();
    },

    startReplayAt(time) {
      const rp = get().replay;
      if (rp?.phase !== 'picking') return false;
      const source = get().candles;
      const cursor = replayStartIndex(source, time);
      if (cursor == null) {
        env.pushToast('error', 'That time is outside the loaded bars, or too close to the end to replay.');
        return false;
      }
      set({ replay: { phase: 'active', source, cursor, playing: false, speed: rp.speed }, candles: replayVisible(source, cursor) });
      schedulePineAll();
      return true;
    },

    stepReplay(delta) {
      const rp = get().replay;
      if (rp?.phase !== 'active') return;
      get().pauseReplay();
      const cursor = stepPosition(rp, delta);
      if (cursor === rp.cursor) return;
      set({ replay: { ...get().replay!, cursor }, candles: replayVisible(rp.source, cursor) });
      schedulePineAll();
    },

    playReplay() {
      const rp = get().replay;
      if (rp?.phase !== 'active' || rp.playing || replayAtEnd(rp)) return;
      clearReplayTimer();
      set({ replay: { ...rp, playing: true } });
      const tick = () => {
        replayTimer = null;
        const cur = get().replay;
        if (cur?.phase !== 'active' || !cur.playing) return;
        const cursor = stepPosition(cur, 1);
        const next = { ...cur, cursor, playing: !replayAtEnd({ source: cur.source, cursor }) };
        set({ replay: next, candles: replayVisible(cur.source, cursor) });
        schedulePineAll();
        if (next.playing) replayTimer = setTimeout(tick, replayIntervalMs(get().replay!.speed));
      };
      replayTimer = setTimeout(tick, replayIntervalMs(rp.speed));
    },

    pauseReplay() {
      clearReplayTimer();
      const rp = get().replay;
      if (rp?.playing) set({ replay: { ...rp, playing: false } });
    },

    setReplaySpeed(speed) {
      const rp = get().replay;
      if (!rp || !(REPLAY_SPEEDS as readonly number[]).includes(speed)) return;
      set({ replay: { ...rp, speed } });
    },

    exitReplay() {
      const rp = get().replay;
      clearReplayTimer();
      if (!rp) return;
      if (rp.phase === 'picking') {
        set({ replay: null });
        return;
      }
      set({ replay: null, candles: rp.source });
      schedulePineAll();
    },

    async runBacktest() {
      if (get().btStage === 'history') return; // a run is already loading history
      const { btConfig, btRange } = get();
      if (selectBars(get()).length < 3) {
        env.pushToast('error', 'Load some data before running a backtest.');
        return;
      }
      const exitsError = exitsProblem(btConfig);
      if (exitsError) {
        env.pushToast('error', exitsError);
        return;
      }
      let loadedHistory = false;
      if (runNeedsHistory(btRange)) {
        set({ btRunning: true, btProgress: 0, btStage: 'history', btError: null });
        const h = await loadRunHistory(btRange.from);
        if (!h.ok) {
          set({ btRunning: false, btProgress: 0, btStage: null });
          env.pushToast(
            'error',
            btRange.from == null
              ? 'Backtest could not load the full history'
              : `Backtest could not load history from ${fmtTime(btRange.from, { timeZone: env.timeZone() })}`,
          );
          return;
        }
        loadedHistory = true;
        if (btRange.from != null) requestRunView(btRange.from);
      }
      const { slice: candles, error } = describeTimeRange(selectBars(get()), btRange);
      if (error) {
        if (loadedHistory) set({ btRunning: false, btStage: null });
        env.pushToast('error', timeRangeErrorText(error));
        return;
      }
      set({ btRunning: true, btProgress: 0, btStage: null, btError: null });
      try {
        const t0 = performance.now();
        let jobId: string | null = null;
        const config = { ...(btConfig.pineRoles?.length ? await withRoleSources(btConfig) : btConfig), market: pineMarket() };
        const job = runJob(
          env.jobPlace(),
          id0,
          { type: 'run', candles, config },
          (pct, stage) => set({ btProgress: pct, btStage: stage ?? null }),
          {
            record: { symbol: get().symbol, timeframe: get().timeframe, strategyId: btConfig.strategyId },
            onStarted: (j) => void (jobId = j.id),
            onFallback: serverNotice('Backtest'),
          },
        );
        const msg = await job.promise;
        if (msg.type !== 'result') throw new Error('Unexpected worker reply');
        const ms = Math.round(performance.now() - t0);
        const atLimit = btRange.from == null && atHistoryLimitOf(get());
        btRun = job.place() === 'server' && jobId ? { result: msg.result, id: jobId } : null;
        set({ btResult: msg.result, btRunning: false, btProgress: 0, btStage: null });
        env.pushToast(
          'success',
          `Backtest finished ${ranWhere(job)} in ${ms} ms — ${msg.result.trades.length} trade(s), ${atLimit ? candles.length.toLocaleString('en-US') : candles.length} bars${atLimit ? ` (the ${HISTORY_MAX_BARS.toLocaleString('en-US')}-bar history limit)` : ''}.${autoNote(job)}`,
        );
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        const restarted = err instanceof ServerRestartedError;
        set({ btRunning: false, btProgress: 0, btStage: null, btError: restarted ? null : message });
        env.pushToast('error', restarted ? message : `Backtest failed: ${message}`);
      }
    },

    async refreshPineInputs() {
      const { btConfig } = get();
      const candles = selectBars(get());
      if (btConfig.strategyId !== 'pine' || candles.length === 0) {
        if (get().pineInputs.length > 0) set({ pineInputs: [] });
        return;
      }
      try {
        // Input declarations do not depend on the data; a short slice keeps this cheap.
        const msg = await workerCall({
          type: 'pine',
          source: btConfig.pineCode ?? DEFAULT_PINE_CODE,
          candles: candles.slice(0, 60),
          market: pineMarket(),
        });
        if (msg.type !== 'pineResult') throw new Error('Unexpected worker reply');
        set({ pineInputs: msg.outcome.ok ? msg.outcome.inputs : [] });
      } catch {
        set({ pineInputs: [] });
      }
    },

    clearBacktest() {
      set({ btResult: null, btError: null });
    },

    setMcConfig(patch) {
      set({ mcConfig: { ...get().mcConfig, ...patch } });
    },

    async runMonteCarlo() {
      const source = get().btResult;
      if (!source) return;
      const options = { ...get().mcConfig };
      const token = ++mcToken;
      set({ mcRunning: true, mcError: null });
      try {
        const t0 = performance.now();
        const sourceRunId = shownRunId();
        const job = runJob(
          env.jobPlace(),
          id0,
          { type: 'montecarlo', trades: source.trades, initialCapital: source.metrics.initialCapital, options },
          undefined,
          {
            record: { symbol: get().symbol, timeframe: get().timeframe, strategyId: source.config.strategyId, options, ...(sourceRunId && { sourceRunId }) },
            onFallback: serverNotice('Backtest'),
          },
        );
        const msg = await job.promise;
        if (msg.type !== 'monteCarloResult') throw new Error('Unexpected worker reply');
        if (token !== mcToken) return;
        // The backtest was replaced while this ran: the result belongs to a run that is gone.
        if (get().btResult !== source) {
          set({ mcRunning: false });
          return;
        }
        set({ mcResult: { source, result: msg.result, options }, mcRunning: false });
        if (job.place() === 'server' || job.auto || job.unmeasured) {
          env.pushToast('success', `Monte Carlo finished ${ranWhere(job)} in ${Math.round(performance.now() - t0)} ms.${autoNote(job)}`);
        }
      } catch (err) {
        if (token !== mcToken) return;
        set({ mcRunning: false, mcError: err instanceof Error ? err.message : String(err) });
      }
    },

    setOptConfig(patch) {
      set({ optConfig: { ...get().optConfig, ...patch } });
    },

    async runOptimizer() {
      if (get().optStage === 'history') return; // a run is already loading history
      const { btConfig, optConfig, btRange } = get();
      if (selectBars(get()).length < 3) {
        env.pushToast('error', 'Load some data before optimizing.');
        return;
      }
      const exitsError = exitsProblem(btConfig);
      if (exitsError) {
        env.pushToast('error', exitsError);
        return;
      }
      const previous = optRun ? optRun.previous : get().optResult;
      let loading: NonNullable<typeof optRun> | null = null;
      if (runNeedsHistory(btRange)) {
        optRun?.cancel();
        const pending = { cancel: () => {}, previous };
        loading = pending;
        optRun = pending;
        set({ optRunning: true, optProgress: 0, optStage: 'history', optResult: null });
        const h = await loadRunHistory(btRange.from);
        if (optRun !== pending) return; // cancelled while loading: Cancel already restored the state
        if (!h.ok) {
          optRun = null;
          set({ optRunning: false, optStage: null, optResult: previous });
          env.pushToast(
            'error',
            btRange.from == null
              ? 'Optimizer could not load the full history'
              : `Optimizer could not load history from ${fmtTime(btRange.from, { timeZone: env.timeZone() })}`,
          );
          return;
        }
        set({ optStage: null });
        if (btRange.from != null) requestRunView(btRange.from);
      }
      const abandon = () => {
        if (!loading) return;
        optRun = null;
        set({ optRunning: false, optStage: null, optResult: previous });
      };
      const { slice: candles, error } = describeTimeRange(selectBars(get()), btRange);
      if (error) {
        abandon();
        env.pushToast('error', timeRangeErrorText(error));
        return;
      }
      const problem = validationProblem(optConfig.validation, candles.length);
      if (problem) {
        abandon();
        env.pushToast('error', problem);
        return;
      }
      const swept = new Set(optConfig.sweeps.map((sw) => sw.key));
      const context: OptimizeRunContext = {
        strategyId: btConfig.strategyId,
        strategyName: getStrategy(btConfig.strategyId).name,
        params: Object.fromEntries(Object.entries(btConfig.params).filter(([k]) => !swept.has(k) && !k.startsWith('__'))),
        ...(btConfig.pineInputs && Object.keys(btConfig.pineInputs).length > 0 && { pineInputs: { ...btConfig.pineInputs } }),
        symbol: get().symbol,
        timeframe: get().timeframe,
        dataLabel: get().dataLabel,
        rangeFrom: candles[0]?.time ?? null,
        rangeTo: candles[candles.length - 1]?.time ?? null,
        bars: candles.length,
        initialCapital: btConfig.initialCapital,
        positionSizePct: btConfig.positionSizePct,
        ...(btConfig.riskPct != null && { riskPct: btConfig.riskPct }),
        feeBps: btConfig.feeBps,
        slippageBps: btConfig.slippageBps,
        stopLossPct: btConfig.stopLossPct,
        takeProfitPct: btConfig.takeProfitPct,
        ...exitContext(btConfig),
        allowShort: btConfig.allowShort,
        sweeps: optConfig.sweeps.map((sw) => ({ ...sw })),
      };
      const v = optConfig.validation;
      if (v && v.method === 'robustness') {
        context.validation = { method: 'robustness', radius: v.radius, rankByScore: v.rankByScore };
      } else if (v && v.method === 'split') {
        const parts = splitBars(candles, v.inSamplePct);
        context.validation = { method: 'split', inSamplePct: v.inSamplePct, topN: v.topN, inSample: spanOf(parts.inSample), heldOut: spanOf(parts.heldOut) };
      }
      if (v && v.method === 'monte-carlo') {
        context.validation = { method: 'monte-carlo', topN: v.topN, iterations: v.iterations, mcMethod: v.mcMethod, seed: v.seed };
      }
      if (v && v.method === 'walk-forward') {
        const spans = walkForwardWindows(candles.length, v).map((w) => ({
          inSample: spanOf(candles.slice(w.inSample.from, w.inSample.to)),
          heldOut: spanOf(candles.slice(w.heldOut.from, w.heldOut.to)),
        }));
        context.walkForward = { method: 'walk-forward', windows: v.windows, inSamplePct: v.inSamplePct, anchored: v.anchored, spans };
      }
      let sent = btConfig;
      if (btConfig.pineRoles?.length) {
        // Only a run with indicator roles waits here, so every other run starts in the same tick as before.
        try {
          sent = await withRoleSources(btConfig);
        } catch (err) {
          abandon();
          env.pushToast('error', `Optimizer failed: ${err instanceof Error ? err.message : String(err)}`);
          return;
        }
      }
      const config = { ...sent, market: pineMarket() };
      optRun?.cancel();
      set({ optRunning: true, optProgress: 0, optResult: null });
      const t0 = performance.now();
      const call = runOptimizerJob(
        env.jobPlace(),
        id0,
        { type: 'optimize', candles, config, optimize: optConfig },
        (pct) => {
          if (optRun === run) set({ optProgress: pct });
        },
        { record: { symbol: get().symbol, timeframe: get().timeframe, strategyId: btConfig.strategyId, context }, onFallback: serverNotice('Backtest') },
      );
      const run = { cancel: call.cancel, previous };
      optRun = run;
      try {
        const msg = await call.promise;
        if (optRun !== run) return;
        optRun = null;
        if (msg.type !== 'optimizeResult') throw new Error('Unexpected worker reply');
        set({
          optResult: { rows: msg.rows, keys: msg.keys, metric: msg.metric, combos: msg.combos, errored: msg.errored, validation: msg.validation, walkForward: msg.walkForward, context },
          optRunning: false,
          optProgress: 1,
        });
        if (call.place() === 'server' || call.auto || call.unmeasured) {
          env.pushToast('success', `Optimizer finished ${ranWhere(call)} in ${Math.round(performance.now() - t0)} ms — ${msg.combos} parameter combination(s).${autoNote(call)}`);
        }
        if (msg.errored > 0) {
          env.pushToast('error', `${msg.errored} of ${msg.combos} parameter combinations failed (see custom code).`);
        }
      } catch (err) {
        if (optRun !== run || err instanceof CancelledError) return;
        optRun = null;
        set({ optRunning: false, optResult: previous });
        env.pushToast('error', err instanceof ServerRestartedError ? err.message : `Optimizer failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    },

    cancelOptimizer() {
      const run = optRun;
      if (!run) return;
      optRun = null;
      run.cancel();
      set({ optRunning: false, optProgress: 0, optStage: null, optResult: run.previous });
      env.pushToast('info', 'Optimizer cancelled');
    },

    async applyOptimizeRow(row) {
      get().setBtConfig({ params: { ...get().btConfig.params, ...row.params } });
      await get().runBacktest();
    },

    setLive(v) {
      const provider = getProvider(get().providerId);
      set({ liveWanted: v });
      if (!v) {
        stopLive();
        return;
      }
      if (!provider.startLive) {
        env.pushToast('info', `Live streaming is not available for ${provider.name} data.`);
        return;
      }
      startStream();
    },
  };
  // A server job this chart left running (or finished) when the tab closed shows up again.
  queueMicrotask(reattachServerJobs);
  return state;
  });
}

/** Whether older pages may still come for this chart: scroll mode, a live series (no dataset, chart range or replay) and no history start yet. */
export function canPageOlder(s: ChartState, mode: HistoryLoading): boolean {
  return mode === 'scroll' && !s.historyStart && s.activeDatasetId == null && s.chartRange == null && s.replay == null && s.candles.length > 0;
}

/** Whether the history cap stopped the paging: a live series (no dataset, chart range or replay) at the bar cap. */
export function atHistoryLimitOf(s: ChartState): boolean {
  return s.activeDatasetId == null && s.chartRange == null && s.replay == null && !belowHistoryCap(s.candles.length);
}

/** Whether a run over `range` must first load history: a live series that can page older and is below the cap, with From open or before the first loaded bar. */
export function runNeedsHistoryOf(s: ChartState, range: TimeRange): boolean {
  if (range.from != null && range.to != null && range.from > range.to) return false;
  if (s.historyStart || s.activeDatasetId != null || s.chartRange != null || s.replay != null || s.candles.length === 0) return false;
  if (!belowHistoryCap(s.candles.length)) return false;
  return range.from == null || range.from < s.candles[0].time;
}
