/** Draws the Options Heatmap studies of one chart from the recorded history. */
import { useEffect, useMemo, useRef } from 'react';
import type { IChartApi } from 'lightweight-charts';
import type { OptionsStudySpec } from '../../lib/optionsStudies';
import type { Candle } from '../../types';
import type { MainSeriesApi } from '../chart/mainSeries';
import { OptionsHeatmapPrimitive, type OptionsHeatmapDrawing } from './optionsHeatmapPrimitive';
import { historyStep, type HistoryState } from './useOptionsHistory';

/** `studies` are the heatmap studies shown, `history` what the fetch of the recorded rows answered. */
export function useOptionsHeatmap(
  chart: IChartApi | null,
  series: MainSeriesApi | null,
  studies: readonly OptionsStudySpec[],
  history: HistoryState,
  candles: readonly Candle[],
  barSeconds: number,
): void {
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
}
