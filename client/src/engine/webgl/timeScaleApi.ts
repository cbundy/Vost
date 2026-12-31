/** `ITimeScaleApi` over the model's time scale. Times are UTC seconds. */
import type { Coordinate, ITimeScaleApi, Logical, Time, TimePointIndex } from 'lightweight-charts';
import type { ChartContext } from './context';
import type { LogicalRange, TimeRange, TimeScaleOptions } from './model/types';
import { guarded, notImplemented } from './notImplemented';
import { copyOptions } from './options';

export function utcTime(time: Time): number {
  if (typeof time !== 'number') throw new Error(`time must be a UTC timestamp, got ${JSON.stringify(time)}`);
  return time;
}

export function createTimeScaleApi(context: ChartContext): ITimeScaleApi<Time> {
  const { model } = context;
  const scale = () => {
    context.ensureLayout();
    return model.timeScale();
  };
  const coordinate = (x: number | null) => x as Coordinate | null;
  /** A range given outright, which a scroll still going must not undo. */
  const show = (run: () => void) => {
    context.stopScrolling();
    context.change(run);
  };
  // Subscribers are handed the model's own values, which differ from the library's only in its number brands.
  type Handler<T> = (value: T) => void;

  const api: ITimeScaleApi<Time> = {
    scrollPosition: () => scale().scrollPosition(),
    scrollToRealTime: () => context.scrollToRealTime(),
    getVisibleRange: () => scale().getVisibleRange() as ReturnType<ITimeScaleApi<Time>['getVisibleRange']>,
    setVisibleRange: (range) => show(() => scale().setVisibleRange({ from: utcTime(range.from), to: utcTime(range.to) })),
    getVisibleLogicalRange: () => scale().getVisibleLogicalRange() as ReturnType<ITimeScaleApi<Time>['getVisibleLogicalRange']>,
    setVisibleLogicalRange: (range) => show(() => scale().setVisibleLogicalRange(range)),
    fitContent: () => show(() => scale().fitContent()),
    logicalToCoordinate: (logical) => coordinate(scale().logicalToCoordinate(logical)),
    coordinateToLogical: (x) => scale().coordinateToLogical(x) as Logical | null,
    timeToIndex: (time, findNearest) => scale().timeToIndex(utcTime(time), findNearest) as TimePointIndex | null,
    timeToCoordinate: (time) => coordinate(scale().timeToCoordinate(utcTime(time))),
    coordinateToTime: (x) => scale().coordinateToTime(x) as Time | null,
    width: () => scale().width(),
    height() {
      context.ensureLayout();
      return model.layout()?.timeAxisHeight ?? 0;
    },
    subscribeVisibleTimeRangeChange: (handler) => model.timeScale().subscribeVisibleTimeRangeChange(handler as Handler<TimeRange | null>),
    unsubscribeVisibleTimeRangeChange: (handler) => model.timeScale().unsubscribeVisibleTimeRangeChange(handler as Handler<TimeRange | null>),
    subscribeVisibleLogicalRangeChange: (handler) =>
      model.timeScale().subscribeVisibleLogicalRangeChange(handler as Handler<LogicalRange | null>),
    unsubscribeVisibleLogicalRangeChange: (handler) =>
      model.timeScale().unsubscribeVisibleLogicalRangeChange(handler as Handler<LogicalRange | null>),
    applyOptions: (change) => context.change(() => scale().applyOptions(change as Partial<TimeScaleOptions>)),
    options: () => copyOptions(model.timeScale().options()) as unknown as ReturnType<ITimeScaleApi<Time>['options']>,
    scrollToPosition: notImplemented('timeScale.scrollToPosition', 'not used by the app'),
    resetTimeScale: notImplemented('timeScale.resetTimeScale', 'not used by the app'),
    subscribeSizeChange: notImplemented('timeScale.subscribeSizeChange', 'not used by the app'),
    unsubscribeSizeChange: notImplemented('timeScale.unsubscribeSizeChange', 'not used by the app'),
  };
  return guarded(api, context.assertAlive);
}
