import { useEffect, useRef } from 'react';
import type { IChartApi } from 'lightweight-charts';
import { downColor, upColor } from '../../lib/theme';
import { useStore } from '../../state/store';
import { CountdownPrimitive, type CountdownBar } from './countdownPrimitive';
import type { MainSeriesApi } from './mainSeries';

export interface CountdownTimerDeps {
  doc?: { readonly hidden: boolean };
  setInterval?: (fn: () => void, ms: number) => unknown;
  clearInterval?: (handle: unknown) => void;
}

/** Calls `tick` each second while the page is visible, with no timer at all when not `on`. Returns the stop function. */
export function startCountdownTimer(on: boolean, tick: () => void, deps: CountdownTimerDeps = {}): () => void {
  if (!on) return () => undefined;
  const doc = deps.doc ?? document;
  const setTick = deps.setInterval ?? ((fn, ms) => setInterval(fn, ms));
  const clearTick = deps.clearInterval ?? ((h) => clearInterval(h as ReturnType<typeof setInterval>));
  const timer = setTick(() => {
    if (!doc.hidden) tick();
  }, 1000);
  return () => clearTick(timer);
}

/** Attaches the countdown label to the main series and keeps it counting while it is switched on. Not shown in replay. */
export function useBarCountdown(
  chart: IChartApi | null,
  series: MainSeriesApi | null,
  getBar: () => CountdownBar | null,
  timeframe: string,
  replayPhase: string | null,
): void {
  const enabled = useStore((s) => s.barCountdown);
  const on = enabled && replayPhase == null;
  const live = useRef({ getBar, timeframe, on });
  live.current = { getBar, timeframe, on };
  const primRef = useRef<CountdownPrimitive | null>(null);

  useEffect(() => {
    if (!chart || !series) return;
    const prim = new CountdownPrimitive(() => live.current.getBar(), () => live.current.timeframe, () => live.current.on, upColor, downColor);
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
    if (!chart || !series) return;
    return startCountdownTimer(on, () => primRef.current?.tick());
  }, [chart, series, on]);

  useEffect(() => {
    primRef.current?.tick(true);
  }, [enabled, replayPhase, timeframe]);
}
