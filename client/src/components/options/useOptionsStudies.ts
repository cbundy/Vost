/** Feeds and draws the options studies of one chart, and says why they draw nothing when they cannot. */
import { useEffect, useMemo, useRef } from 'react';
import type { IChartApi } from 'lightweight-charts';
import type { OptionsCurrency } from '../../../../shared/options.ts';
import type { IndicatorSpec } from '../../lib/indicatorCompute';
import { optionsCurrency } from '../../lib/options';
import { optionsStudies } from '../../lib/optionsStudies';
import { marketOf } from '../../state/chart';
import { useChart } from '../../state/chartContext';
import { useStore } from '../../state/store';
import type { Candle } from '../../types';
import { OptionsPrimitive, type OptionsDrawing } from './optionsPrimitive';
import { studyNotes } from './studyPainters';
import { useOptions, type OptionsState } from './useOptions';
import type { MainSeriesApi } from '../chart/mainSeries';

export const NO_OPTIONS_FOR_SYMBOL = 'No options data for this symbol';
export const OPTIONS_UNAVAILABLE = 'Options data unavailable';

/** What a chart's studies need fetched and, when they will draw nothing, why. A chart without studies needs nothing. */
export function studyFeed(studies: number, market: { symbol: string; providerId: string }): { currency: OptionsCurrency | null; note: string | null } {
  if (studies === 0) return { currency: null, note: null };
  const currency = optionsCurrency(market.symbol, market.providerId);
  return { currency, note: currency ? null : NO_OPTIONS_FOR_SYMBOL };
}

/** The note of a failed fetch: only while there are no figures to draw. */
export const fetchNote = ({ data, error }: OptionsState): string | null => (!data && error ? OPTIONS_UNAVAILABLE : null);

export interface StudyNotes {
  /** Why no study draws anything; it wins over a study's own. */
  shared: string | null;
  /** By study id. */
  own: Record<string, string>;
}

/** Returns the notes of the legend rows. `drawn` are the indicators shown on this timeframe. */
export function useOptionsStudies(chart: IChartApi | null, series: MainSeriesApi | null, drawn: readonly IndicatorSpec[], candles: readonly Candle[]): StudyNotes {
  const providerId = useChart((s) => s.providerId);
  const symbol = useChart((s) => s.symbol);
  const timeframe = useChart((s) => s.timeframe);
  const activeDatasetId = useChart((s) => s.activeDatasetId);
  const datasets = useStore((s) => s.datasets);
  const studies = useMemo(() => optionsStudies(drawn), [drawn]);
  const { currency, note } = studyFeed(studies.length, marketOf({ providerId, symbol, timeframe, activeDatasetId }, datasets));
  const options = useOptions(currency);
  const times = useMemo(() => (studies.length > 0 ? candles.map((c) => c.time) : []), [studies.length, candles]);

  const live = useRef<OptionsDrawing>({ studies, snapshot: options.data, times });
  live.current = { studies, snapshot: options.data, times };
  const primRef = useRef<OptionsPrimitive | null>(null);

  useEffect(() => {
    if (!chart || !series) return;
    const prim = new OptionsPrimitive(() => live.current);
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

  // The colours are read at each paint, and a change of appearance repaints the chart (ChartPanel).
  useEffect(() => {
    primRef.current?.update();
  }, [studies, options.data, times]);

  const shared = note ?? (currency ? fetchNote(options) : null);
  const own = useMemo(() => studyNotes(studies, options.data), [studies, options.data]);
  return useMemo(() => ({ shared, own }), [shared, own]);
}
