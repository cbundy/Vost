/**
 * Which drawings can show in the visible part of the time axis, so that a repaint and a hover skip the rest.
 * Times are unix seconds; an open side of a span is -Infinity or Infinity.
 */
import { logicalToTime } from '../../lib/drawingGeometry';

export type TimeSpan = { from: number; to: number };

/** The time span of something that must never be skipped. */
export const EVERYWHERE: TimeSpan = { from: -Infinity, to: Infinity };

/**
 * The visible times, widened by one visible width on each side so that labels, boxes and other pixel-sized content
 * anchored up to a pane width outside the view is still painted. Null (skip nothing) when there is no visible range.
 */
export function viewWindow(
  scale: { getVisibleLogicalRange?(): { from: number; to: number } | null },
  times: readonly number[],
): TimeSpan | null {
  const range = scale.getVisibleLogicalRange?.();
  if (!range || times.length === 0) return null;
  const width = range.to - range.from;
  return { from: logicalToTime(times, range.from - width), to: logicalToTime(times, range.to + width) };
}

/** Whether `span` reaches into `window`; everything does when there is no window. */
export function overlaps(span: TimeSpan, window: TimeSpan | null): boolean {
  return !window || (span.to >= window.from && span.from <= window.to);
}

/** From the earliest to the latest of the anchors' times. */
export function anchorSpan(anchors: readonly { time: number }[]): TimeSpan {
  let from = Infinity;
  let to = -Infinity;
  for (const { time } of anchors) {
    from = Math.min(from, time);
    to = Math.max(to, time);
  }
  return { from, to };
}

/** `span` with its earlier side (`left`) and its later side (`right`) running on without end. */
export function openSides(span: TimeSpan, left: boolean, right: boolean): TimeSpan {
  return { from: left ? -Infinity : span.from, to: right ? Infinity : span.to };
}

/**
 * The times a segment from `t1` to `t2` covers when it is continued past its first point (`past1`) or its second
 * (`past2`). Which side of the screen that is depends on the order of the points; a vertical segment opens neither.
 */
export function lineTimeSpan(t1: number, t2: number, past1: boolean, past2: boolean): TimeSpan {
  return openSides(
    anchorSpan([{ time: t1 }, { time: t2 }]),
    (past1 && t1 < t2) || (past2 && t2 < t1),
    (past1 && t1 > t2) || (past2 && t2 > t1),
  );
}
