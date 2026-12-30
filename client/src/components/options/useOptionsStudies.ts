/** Feeds the options studies of one chart, draws the painted ones, and says why they draw nothing when they cannot. */
import { useEffect, useMemo, useRef } from 'react';
import type { IChartApi, MouseEventParams, Time } from 'lightweight-charts';
import type { OptionsCurrency } from '../../../../shared/options.ts';
import { intervalSeconds, type Interval } from '../../../../shared/market.ts';
import type { IndicatorSpec } from '../../lib/indicatorCompute';
import { optionsCurrency } from '../../lib/options';
import { optionsStudies, type OptionsStudySpec } from '../../lib/optionsStudies';
import { marketOf } from '../../state/chart';
import { useChart } from '../../state/chartContext';
import { useStore } from '../../state/store';
import type { Candle } from '../../types';
import { OptionsPrimitive, type OptionsDrawing } from './optionsPrimitive';
import { lanesNote } from './strikeLanes';
import { PAINTERS, studyNotes } from './studyPainters';
import { NOT_ENOUGH_DVOL, rankFigures } from './ivRank';
import { NO_DVOL, useDvol, useDvolYear, type DvolState } from './useDvol';
import { VOL_HISTORY_FIELD, type VolHistoryKind } from './volHistory';
import { useOptions, type OptionsState } from './useOptions';
import { AWAITING_FLOW } from './flowByStrike';
import { NO_OPTIONS_INPUTS, type OptionsInputs } from './optionsInputs';
import { useOptionsHeatmap } from './useOptionsHeatmap';
import { historyStep, useOptionsHistory, type HistoryState } from './useOptionsHistory';
import type { MainSeriesApi } from '../chart/mainSeries';

export const NO_OPTIONS_FOR_SYMBOL = 'No options data for this symbol';
export const OPTIONS_UNAVAILABLE = 'Options data unavailable';
export const NO_OPTIONS_HISTORY = 'No options history yet';

/** What a chart's studies need fetched and, when they will draw nothing, why. A chart without studies needs nothing. */
export function studyFeed(studies: number, market: { symbol: string; providerId: string }): { currency: OptionsCurrency | null; note: string | null } {
  if (studies === 0) return { currency: null, note: null };
  const currency = optionsCurrency(market.symbol, market.providerId);
  return { currency, note: currency ? null : NO_OPTIONS_FOR_SYMBOL };
}

/** The note of a failed fetch: only while there are no figures to draw. */
export const fetchNote = ({ data, error }: OptionsState): string | null => (!data && error ? OPTIONS_UNAVAILABLE : null);

/** The note of a study of the recorded history (Options Heatmap, Exposure History, the volatility lines): the fetch failed or the server recorded nothing, and there are no rows to draw. */
export function historyNote({ data, error }: HistoryState): string | null {
  if (data && data.rows.length > 0) return null;
  if (error) return OPTIONS_UNAVAILABLE;
  return data ? NO_OPTIONS_HISTORY : null;
}

/** Why IV Rank shows no figure, or null. */
export function rankNote({ data, error }: DvolState): string | null {
  if (!data) return error ? OPTIONS_UNAVAILABLE : null;
  if (rankFigures(data.rows)) return null;
  return error && data.rows.length === 0 ? OPTIONS_UNAVAILABLE : NOT_ENOUGH_DVOL;
}

/** Why a drawn DVOL has no line, or null. */
export function dvolNote(drawn: readonly IndicatorSpec[], feedNote: string | null, { data, error }: DvolState): string | null {
  if (dvolReaders(drawn) === 0) return null;
  return feedNote ?? (error && !data?.rows.length ? OPTIONS_UNAVAILABLE : null);
}

export const dvolReaders = (drawn: readonly IndicatorSpec[]): number => drawn.filter((s) => s.kind === 'dvol').length;

/** The painted studies fed by the year of DVOL: IV Rank. */
export const rankStudies = (studies: readonly OptionsStudySpec[]): OptionsStudySpec[] => studies.filter((s) => s.kind === 'iv-rank');

/** The studies by what feeds them: the heatmap is painted from the recorded history, IV Rank from a year of DVOL, the others from the snapshot. */
export function splitStudies(studies: readonly OptionsStudySpec[]): { live: OptionsStudySpec[]; heatmaps: OptionsStudySpec[] } {
  return { live: studies.filter((s) => s.kind !== 'options-heatmap' && s.kind !== 'iv-rank'), heatmaps: studies.filter((s) => s.kind === 'options-heatmap') };
}

/** Each study's own note, by id: a failed or empty feed is noted on the studies it feeds alone. */
export function ownNotes(studies: readonly OptionsStudySpec[], snapshot: OptionsState, history: HistoryState, timeZone: string, year: DvolState = NO_DVOL): Record<string, string> {
  const { live, heatmaps } = splitStudies(studies);
  const notes = studyNotes(live, snapshot.data);
  for (const spec of live) {
    if (spec.kind === 'strike-lanes') notes[spec.id] = snapshot.data ? lanesNote(snapshot.data.flow, timeZone) : AWAITING_FLOW;
    else if (spec.kind === 'flow-by-strike' && !snapshot.data) notes[spec.id] = AWAITING_FLOW;
  }
  for (const [fed, note] of [[live, fetchNote(snapshot)], [heatmaps, historyNote(history)]] as const) {
    if (note) for (const spec of fed) notes[spec.id] = note;
  }
  const rank = rankNote(year);
  if (rank) for (const spec of rankStudies(studies)) notes[spec.id] = rank;
  return notes;
}

/** How many of the drawn indicators read the snapshot: the painted studies it feeds, and Net Flow. */
export const snapshotReaders = (drawn: readonly IndicatorSpec[]): number =>
  splitStudies(optionsStudies(drawn)).live.length + drawn.filter((s) => s.kind === 'net-flow').length;

/** Whether an indicator is a study that draws lines from the recorded history. */
const drawsHistoryLines = ({ kind }: IndicatorSpec): boolean => kind === 'exposure-history' || kind in VOL_HISTORY_FIELD;

/** How many of the drawn indicators read the recorded history: with any, one fetch serves them all. */
export const historyReaders = (drawn: readonly IndicatorSpec[]): number =>
  drawn.filter((s) => s.kind === 'options-heatmap' || drawsHistoryLines(s)).length;

/** Why a drawn Exposure History has no lines, or null. */
export function exposureNote(drawn: readonly IndicatorSpec[], feedNote: string | null, history: HistoryState): string | null {
  if (!drawn.some((s) => s.kind === 'exposure-history')) return null;
  return feedNote ?? historyNote(history);
}

/** Why a drawn volatility history study has no line, or null: also when no recorded row carries its figure. */
export function volHistoryNote(kind: VolHistoryKind, drawn: readonly IndicatorSpec[], feedNote: string | null, history: HistoryState): string | null {
  if (!drawn.some((s) => s.kind === kind)) return null;
  const rows = history.data?.rows;
  return feedNote ?? historyNote(history) ?? (rows && !rows.some((row) => row[VOL_HISTORY_FIELD[kind]] != null) ? NO_OPTIONS_HISTORY : null);
}

/** Why a drawn Net Flow has no line, or null. */
export function netFlowNote(drawn: readonly IndicatorSpec[], feedNote: string | null, snapshot: OptionsState): string | null {
  if (!drawn.some((s) => s.kind === 'net-flow')) return null;
  return feedNote ?? fetchNote(snapshot) ?? (snapshot.data && snapshot.data.flow.minutes.length > 0 ? null : AWAITING_FLOW);
}

/**
 * Tells `onPoint` where the crosshair is in the price pane, and null when it leaves it, each time that changes.
 * Returns the unsubscribe.
 */
export function followPointer(chart: Pick<IChartApi, 'subscribeCrosshairMove' | 'unsubscribeCrosshairMove'>, onPoint: (point: OptionsDrawing['pointer']) => void): () => void {
  let held: OptionsDrawing['pointer'] = null;
  const onMove = ({ point, paneIndex }: MouseEventParams<Time>) => {
    const next = point && (paneIndex ?? 0) === 0 ? { x: point.x, y: point.y } : null;
    if (next?.x === held?.x && next?.y === held?.y) return;
    held = next;
    onPoint(next);
  };
  chart.subscribeCrosshairMove(onMove);
  return () => chart.unsubscribeCrosshairMove(onMove);
}

/** The studies that build series, not paint: what the chart computes them from, and the notes of their panes by kind. */
export interface FedSeries {
  inputs: OptionsInputs;
  notes: Partial<Record<IndicatorSpec['kind'], string | null>>;
}

export interface StudyNotes {
  /** Why no study draws anything; it wins over a study's own. */
  shared: string | null;
  /** By study id. */
  own: Record<string, string>;
  fed: FedSeries;
}

/** Returns the notes of the legend rows. `drawn` are the indicators shown on this timeframe. */
export function useOptionsStudies(chart: IChartApi | null, series: MainSeriesApi | null, drawn: readonly IndicatorSpec[], candles: readonly Candle[]): StudyNotes {
  const providerId = useChart((s) => s.providerId);
  const symbol = useChart((s) => s.symbol);
  const timeframe = useChart((s) => s.timeframe);
  const activeDatasetId = useChart((s) => s.activeDatasetId);
  const datasets = useStore((s) => s.datasets);
  const timeZone = useStore((s) => s.timeZone);
  const studies = useMemo(() => optionsStudies(drawn), [drawn]);
  const { live: liveStudies, heatmaps } = useMemo(() => splitStudies(studies), [studies]);
  const market = marketOf({ providerId, symbol, timeframe, activeDatasetId }, datasets);
  const snapshotFeed = studyFeed(snapshotReaders(drawn), market);
  const historyFeed = studyFeed(historyReaders(drawn), market);
  const ranks = useMemo(() => rankStudies(studies), [studies]);
  const dvolFeed = studyFeed(dvolReaders(drawn), market);
  const rankFeed = studyFeed(ranks.length, market);
  const year = useDvolYear(rankFeed.currency);
  const rank = useMemo(() => (year.data ? rankFigures(year.data.rows) : null), [year.data]);
  const options = useOptions(snapshotFeed.currency);
  // A dataset has bars of its own, whatever the chart's timeframe says.
  const barSeconds = market.interval ? intervalSeconds(market.interval as Interval) : (market.barSeconds ?? intervalSeconds(timeframe));
  const history = useOptionsHistory(historyFeed.currency, barSeconds, candles[0]?.time ?? null);
  const dvol = useDvol(dvolFeed.currency, barSeconds, candles[0]?.time ?? null);
  // Called before the effect below, so the heatmap lies under the other studies' fills.
  useOptionsHeatmap(chart, series, heatmaps, history, candles, barSeconds);
  const times = useMemo(() => (liveStudies.length > 0 ? candles.map((c) => c.time) : []), [liveStudies.length, candles]);

  const closes = useMemo(() => (liveStudies.length > 0 ? candles.map((c) => c.close) : []), [liveStudies.length, candles]);

  const painted = useMemo(() => [...liveStudies, ...ranks], [liveStudies, ranks]);
  const pointer = useRef<OptionsDrawing['pointer']>(null);
  const live = useRef<Omit<OptionsDrawing, 'pointer'>>({ studies: painted, snapshot: options.data, times, closes, rank });
  live.current = { studies: painted, snapshot: options.data, times, closes, rank };
  const primRef = useRef<OptionsPrimitive | null>(null);

  useEffect(() => {
    if (!chart || !series) return;
    const prim = new OptionsPrimitive(() => ({ ...live.current, pointer: pointer.current }));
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

  const readsPointer = liveStudies.some((s) => PAINTERS[s.kind].readsPointer);
  useEffect(() => {
    if (!chart || !readsPointer) return;
    const unfollow = followPointer(chart, (point) => {
      pointer.current = point;
      primRef.current?.update();
    });
    return () => {
      pointer.current = null;
      try {
        unfollow();
      } catch {
        /* the chart is already removed */
      }
    };
  }, [chart, readsPointer]);

  // The colours are read at each paint, and a change of appearance repaints the chart (ChartPanel).
  useEffect(() => {
    primRef.current?.update();
  }, [painted, options.data, times, closes, rank]);

  const shared = snapshotFeed.note ?? historyFeed.note ?? rankFeed.note;
  const own = useMemo(() => ownNotes(studies, options, history, timeZone, year), [studies, options.data, options.error, history.data, history.error, timeZone, year.data, year.error]); // eslint-disable-line react-hooks/exhaustive-deps

  const rows = drawn.some(drawsHistoryLines) ? (history.data?.rows ?? NO_OPTIONS_INPUTS.optionsRows) : NO_OPTIONS_INPUTS.optionsRows;
  const step = historyStep(barSeconds);
  const flow = drawn.some((s) => s.kind === 'net-flow') ? (options.data?.flow ?? null) : null;
  const drawsDvol = dvolReaders(drawn) > 0;
  const dvolRows = (drawsDvol && dvol.data?.rows) || NO_OPTIONS_INPUTS.dvolRows;
  const dvolStep = dvol.data?.resolution ?? NO_OPTIONS_INPUTS.dvolResolution;
  const inputs = useMemo(() => ({ optionsRows: rows, step, flow, barSeconds, dvolRows, dvolResolution: dvolStep }), [rows, step, flow, barSeconds, dvolRows, dvolStep]);
  const index = dvolNote(drawn, dvolFeed.note, dvol);
  const exposure = exposureNote(drawn, historyFeed.note, history);
  const implied = volHistoryNote('implied-volatility', drawn, historyFeed.note, history);
  const skew = volHistoryNote('risk-reversal-skew', drawn, historyFeed.note, history);
  const net = netFlowNote(drawn, snapshotFeed.note, options);
  const fed = useMemo(
    () => ({ inputs, notes: { 'exposure-history': exposure, 'implied-volatility': implied, 'risk-reversal-skew': skew, 'net-flow': net, dvol: index } }),
    [inputs, exposure, implied, skew, net, index],
  );
  return useMemo(() => ({ shared, own, fed }), [shared, own, fed]);
}
