/**
 * The time scale on TapeDelta's visible range and coordinates. A range asked for before the engine is there is applied
 * once the bars are in it.
 */
import type { ITimeScaleApi, Logical, LogicalRange, Time, TimeScaleOptions } from 'lightweight-charts';
import type { ChartEngine as Engine } from 'kline-orderbook-chart';
import type { Handle } from './handle';
import type { Bars } from './mainSeries';
import { lastAtOrBefore, logicalAt, nearestIndex, timeAt } from './time';

type Span = { from: number; to: number };
/** The view to show: logical indexes, times, or everything. */
type View = ({ by: 'logical' | 'time' } & Span) | { by: 'fit' };

export interface TimeScale {
  api: ITimeScaleApi<Time>;
  /** Called when the engine is there and holds the bars. */
  ready(engine: Engine): void;
  /** Called after the bars were replaced: a view waiting for bars is shown, and one of emptied bars forgotten. */
  barsChanged(): void;
  /** The width of the plot: the canvas less the price axis. */
  plot(): { width: number; height: number };
  clear(): void;
}

export function makeTimeScale(
  handle: Handle,
  bars: Bars,
  element: HTMLElement,
  options: () => Partial<TimeScaleOptions>,
  applyOptions: (next: Partial<TimeScaleOptions>) => void,
): TimeScale {
  let pending: View | null = null;
  let last = '';
  const logicalListeners = new Set<(range: LogicalRange | null) => void>();
  const timeListeners = new Set<(range: { from: Time; to: Time } | null) => void>();

  /** The engine, once it has bars to place things by. */
  const live = () => {
    const engine = handle.engine();
    return engine && bars.times.length ? engine : null;
  };
  const logicalRange = (): LogicalRange | null => {
    const range = live()?.getVisibleRange();
    if (!range) return pending?.by === 'logical' ? ({ from: pending.from, to: pending.to } as LogicalRange) : null;
    return { from: logicalAt(bars.times, bars.interval, range.from), to: logicalAt(bars.times, bars.interval, range.to) } as LogicalRange;
  };
  /** The first and last bar on screen, as the library answers. */
  const timeRange = (): { from: Time; to: Time } | null => {
    const range = live()?.getVisibleRange();
    if (!range) return null;
    const first = lastAtOrBefore(bars.times, range.from - 1) + 1;
    const end = lastAtOrBefore(bars.times, range.to);
    return first <= end ? { from: bars.times[first] as Time, to: bars.times[end] as Time } : null;
  };
  const show = (view: View) => {
    const engine = live();
    if (!engine) {
      pending = view;
      return;
    }
    const { times, interval } = bars;
    if (view.by === 'time') engine.setVisibleRange(view.from, view.to);
    else if (view.by === 'logical') engine.setVisibleRange(timeAt(times, interval, view.from), timeAt(times, interval, view.to));
    else engine.setVisibleRange(times[0], times[times.length - 1] + (options().rightOffset ?? 0) * interval);
  };

  const showPending = () => {
    if (!pending || !live()) return;
    const view = pending;
    pending = null;
    show(view);
  };

  const plot = () => {
    const rect = handle.engine()?.getPaneState().find((pane) => pane.key === 'main')?.rect;
    return rect ? { width: rect[2], height: rect[3] } : { width: element.clientWidth, height: element.clientHeight };
  };
  const toX = (time: number): number | null => {
    const engine = live();
    return engine ? (engine.worldToScreen(engine.timeToChartX(time), 0)?.x ?? null) : null;
  };
  const toTime = (x: number): number | null => {
    const engine = live();
    return engine ? engine.chartXToTime(engine.screenToWorld(x, 0).x) : null;
  };

  const api: ITimeScaleApi<Time> = {
    getVisibleRange: timeRange,
    setVisibleRange: (range) => show({ by: 'time', from: range.from as number, to: range.to as number }),
    getVisibleLogicalRange: logicalRange,
    setVisibleLogicalRange: (range) => show({ by: 'logical', from: range.from, to: range.to }),
    fitContent: () => show({ by: 'fit' }),
    // A time with no bar has no coordinate, as in the library.
    timeToCoordinate(time) {
      const i = lastAtOrBefore(bars.times, time as number);
      return bars.times[i] === time ? (toX(time as number) as never) : null;
    },
    coordinateToTime(x) {
      const time = toTime(x);
      if (time === null) return null;
      const i = nearestIndex(bars.times, time);
      return Math.abs(bars.times[i] - time) <= bars.interval / 2 ? (bars.times[i] as Time) : null;
    },
    logicalToCoordinate: (logical) => (bars.times.length ? (toX(timeAt(bars.times, bars.interval, logical)) as never) : null),
    coordinateToLogical(x) {
      const time = toTime(x);
      return time === null ? null : (Math.round(logicalAt(bars.times, bars.interval, time)) as Logical);
    },
    timeToIndex(time, findNearest) {
      const i = nearestIndex(bars.times, time as number);
      return i >= 0 && (findNearest || bars.times[i] === time) ? (i as never) : null;
    },
    width: () => plot().width,
    height: () => Math.max(0, element.clientHeight - plot().height),
    subscribeVisibleTimeRangeChange: (handler) => void timeListeners.add(handler),
    unsubscribeVisibleTimeRangeChange: (handler) => void timeListeners.delete(handler),
    subscribeVisibleLogicalRangeChange: (handler) => void logicalListeners.add(handler),
    unsubscribeVisibleLogicalRangeChange: (handler) => void logicalListeners.delete(handler),
    applyOptions: (next) => applyOptions(next as Partial<TimeScaleOptions>),
    // The bar spacing is TapeDelta's own, which zooming changes; the overlay sizes what it draws by it.
    options: () => ({ ...options(), ...(live() && { barSpacing: live()!.getBarSpacing() }) }) as TimeScaleOptions,
    scrollPosition: () => 0,
    scrollToPosition: () => {},
    scrollToRealTime: () => {},
    resetTimeScale: () => {},
    subscribeSizeChange: () => {},
    unsubscribeSizeChange: () => {},
  };

  return {
    api,
    plot,
    ready(engine) {
      // Pan, zoom, new data and calls alike move the range; each listener is told once per move.
      engine.addVisibleRangeListener(() => {
        const logical = logicalRange();
        const key = logical ? `${logical.from} ${logical.to}` : '';
        if (key === last) return;
        last = key;
        const time = timeRange();
        for (const handler of logicalListeners) handler(logical);
        for (const handler of timeListeners) handler(time);
      });
      showPending();
    },
    barsChanged() {
      if (!bars.times.length) pending = null;
      else showPending();
    },
    clear() {
      logicalListeners.clear();
      timeListeners.clear();
    },
  };
}
