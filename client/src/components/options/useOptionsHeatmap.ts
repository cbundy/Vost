/** Feeds and draws the Options Heatmap studies of one chart from the recorded history. */
import { useEffect, useMemo, useRef } from 'react';
import type { IChartApi } from 'lightweight-charts';
import type { OptionsCurrency } from '../../../../shared/options.ts';
import type { OptionsStudySpec } from '../../lib/optionsStudies';
import type { Candle } from '../../types';
import type { MainSeriesApi } from '../chart/mainSeries';
import { OptionsHeatmapPrimitive, type OptionsHeatmapDrawing } from './optionsHeatmapPrimitive';
import { historyStep, useOptionsHistory, type HistoryState } from './useOptionsHistory';

/** `studies` are the heatmap studies shown; with none nothing is fetched. Returns what the fetch answered. */
export function useOptionsHeatmap(
  chart: IChartApi | null,
  series: MainSeriesApi | null,
  studies: readonly OptionsStudySpec[],
  currency: OptionsCurrency | null,
  candles: readonly Candle[],
  barSeconds: number,
): HistoryState {
  const history = useOptionsHistory(studies.length > 0 ? currency : null, barSeconds, candles[0]?.time ?? null);
  const times = useMemo(() => (studies.length > 0 ? candles.map((c) => c.time) : []), [studies.length, candles]);
  const drawing: OptionsHeatmapDrawing = { studies, rows: history.data?.rows ?? [], step: historyStep(barSeconds), times, barSeconds };

  const live = useRef(drawing);
  live.current = drawing;
  const primRef = useRef<OptionsHeatmapPrimitive | null>(null);

  useEffect(() => {
    if (!chart || !series) return;
    const prim = new OptionsHeatmapPrimitive(() => live.current);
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
    primRef.current?.update();
  }, [studies, history.data, times]);

  return history;
}
