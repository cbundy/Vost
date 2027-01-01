/**
 * `ITimeScaleApi` over Vela's viewport. Vela puts the middle of the newest bar `rightOffset` bars from the right edge;
 * lightweight-charts counts from the right side of its slot, so the two offsets, and the ends of the visible range,
 * are half a bar apart.
 */
import type { Coordinate, ITimeScaleApi, Logical, Time, TimePointIndex } from 'lightweight-charts';
import { merge } from '../webgl/model/types';
import { guarded } from '../webgl/notImplemented';
import { copyOptions } from '../webgl/options';
import type { Market } from './market';
import { notImplemented } from './notImplemented';
import type { TimeScaleState } from './options';
import type { RendererInternals } from './renderer';

/** A fraction of a bar that is rounding, not movement. */
const SAME = 1e-6;

interface Range<T> {
  from: T;
  to: T;
}

export interface TimeScaleContext {
  renderer(): RendererInternals;
  market(): Market | null;
  options(): TimeScaleState;
  assertAlive(): void;
  /** Takes a change of the options to Vela. */
  apply(): void;
}

export function createTimeScale(context: TimeScaleContext) {
  const logicalHandlers = new Set<(range: Range<number> | null) => void>();
  const timeHandlers = new Set<(range: Range<Time> | null) => void>();
  let reported: { logical: Range<number> | null; time: Range<Time> | null } = { logical: null, time: null };

  const coords = () => context.renderer().coords;
  const bars = () => context.market()?.length ?? 0;

  function logicalRange(): Range<number> | null {
    if (!bars()) return null;
    const { from, to } = coords().visibleLogicalRange();
    return { from: from + 0.5, to: to - 0.5 };
  }

  /** The first and last bars inside the visible range. */
  function timeRange(): Range<Time> | null {
    const range = logicalRange();
    if (!range) return null;
    const first = Math.max(0, Math.ceil(range.from - SAME));
    const last = Math.min(bars() - 1, Math.floor(range.to + SAME));
    if (first > last) return null;
    return { from: context.market()!.timeAt(first)!, to: context.market()!.timeAt(last)! };
  }

  /** Puts the view at `spacing` pixels a bar with `offset` bars right of the newest, as lightweight-charts counts. */
  function view(spacing: number, offset: number): void {
    const max = context.options().maxBarSpacing ?? 0;
    context.renderer().applyViewport({ barSpacing: max > 0 ? Math.min(spacing, max) : spacing, rightOffset: offset + 0.5 });
  }

  function show(from: number, to: number): void {
    if (bars()) view(coords().width / (to - from + 1), to - (bars() - 1));
  }

  const spacing = () => coords().getViewport().barSpacing;
  const offset = () => coords().getViewport().rightOffset - 0.5;
  /** The view a chart has when it is first given data. */
  const reset = () => view(context.options().barSpacing ?? 6, context.options().rightOffset ?? 0);

  /** Tells the range subscribers where the view now is, if it moved since they last heard. */
  function report(): void {
    const logical = logicalRange();
    const before = reported.logical;
    const time = timeRange();
    const timeMoved = time?.from !== reported.time?.from || time?.to !== reported.time?.to;
    const moved =
      logical === null || before === null
        ? logical !== before
        : Math.abs(logical.from - before.from) > SAME || Math.abs(logical.to - before.to) > SAME;
    reported = { logical, time };
    if (timeMoved) for (const handler of [...timeHandlers]) handler(time);
    if (moved) for (const handler of [...logicalHandlers]) handler(logical);
  }

  const indexOf = (time: Time, findNearest?: boolean) => context.market()?.indexOf(time, findNearest) ?? null;
  const x = (index: number) => (bars() ? (coords().logicalToX(index) as Coordinate) : null);
  /** The bar whose slot holds `at`, whether or not there is a bar there. */
  const indexAt = (at: number) => Math.round(coords().xToLogical(at));

  type Api = ITimeScaleApi<Time>;
  const api: Api = {
    getVisibleLogicalRange: () => logicalRange() as ReturnType<Api['getVisibleLogicalRange']>,
    setVisibleLogicalRange: ({ from, to }) => show(from, to),
    getVisibleRange: () => timeRange() as ReturnType<Api['getVisibleRange']>,
    setVisibleRange({ from, to }) {
      const first = indexOf(from, true);
      const last = indexOf(to, true);
      if (first !== null && last !== null) show(first, last);
    },
    fitContent() {
      const right = context.options().rightOffset ?? 0;
      show(0, bars() - 1 + right);
    },
    scrollPosition: () => offset(),
    scrollToRealTime: () => view(spacing(), context.options().rightOffset ?? 0),
    logicalToCoordinate: (logical) => x(logical),
    coordinateToLogical: (at) => (bars() ? (indexAt(at) as Logical) : null),
    timeToIndex: (time, findNearest) => indexOf(time, findNearest) as TimePointIndex | null,
    timeToCoordinate(time) {
      const index = indexOf(time);
      return index === null ? null : x(index);
    },
    coordinateToTime: (at) => context.market()?.timeAt(indexAt(at)) ?? null,
    width: () => coords().width,
    height: () => context.renderer().wrapper.clientHeight - coords().height,
    subscribeVisibleTimeRangeChange: (handler) => void timeHandlers.add(handler as never),
    unsubscribeVisibleTimeRangeChange: (handler) => void timeHandlers.delete(handler as never),
    subscribeVisibleLogicalRangeChange: (handler) => void logicalHandlers.add(handler as never),
    unsubscribeVisibleLogicalRangeChange: (handler) => void logicalHandlers.delete(handler as never),
    applyOptions(change) {
      merge(context.options(), change as Partial<TimeScaleState>);
      context.apply();
      if (!bars()) return;
      const { barSpacing, rightOffset, maxBarSpacing } = change as Partial<TimeScaleState>;
      if (barSpacing !== undefined || rightOffset !== undefined || maxBarSpacing !== undefined) {
        view(barSpacing ?? spacing(), rightOffset ?? offset());
      }
    },
    options: () =>
      copyOptions({ ...context.options(), ...(bars() ? { barSpacing: spacing() } : {}) }) as unknown as ReturnType<Api['options']>,
    scrollToPosition: notImplemented('timeScale.scrollToPosition'),
    resetTimeScale: notImplemented('timeScale.resetTimeScale'),
    subscribeSizeChange: notImplemented('timeScale.subscribeSizeChange'),
    unsubscribeSizeChange: notImplemented('timeScale.unsubscribeSizeChange'),
  };
  return { api: guarded(api, context.assertAlive), report, reset };
}
