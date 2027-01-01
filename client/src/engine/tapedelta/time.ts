/**
 * Between lightweight-charts' logical index (bar `i` of the series, fractional between bars) and TapeDelta's horizontal
 * axis, which is Unix seconds. Between two bars the index runs in proportion to the time, so a gap in the data keeps its
 * width; before the first and after the last bar one index is one bar interval.
 */

/** The seconds from bar to bar: the shortest step in the data, which a gap or a short month cannot stretch. */
export function barInterval(times: readonly number[]): number {
  let shortest = Infinity;
  for (let i = 1; i < times.length; i++) {
    const step = times[i] - times[i - 1];
    if (step > 0 && step < shortest) shortest = step;
  }
  return shortest === Infinity ? 86_400 : shortest;
}

/** The index of the last time at or before `time`; -1 before the first. */
export function lastAtOrBefore(times: readonly number[], time: number): number {
  let lo = 0;
  let hi = times.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (times[mid] <= time) lo = mid + 1;
    else hi = mid - 1;
  }
  return hi;
}

/** The index of the time closest to `time`; -1 without times. */
export function nearestIndex(times: readonly number[], time: number): number {
  const i = lastAtOrBefore(times, time);
  if (i < 0) return times.length ? 0 : -1;
  return i + 1 < times.length && times[i + 1] - time < time - times[i] ? i + 1 : i;
}

export function timeAt(times: readonly number[], interval: number, logical: number): number {
  const last = times.length - 1;
  if (logical <= 0) return times[0] + logical * interval;
  if (logical >= last) return times[last] + (logical - last) * interval;
  const i = Math.floor(logical);
  return times[i] + (logical - i) * (times[i + 1] - times[i]);
}

export function logicalAt(times: readonly number[], interval: number, time: number): number {
  const last = times.length - 1;
  if (time <= times[0]) return (time - times[0]) / interval;
  if (time >= times[last]) return last + (time - times[last]) / interval;
  const i = lastAtOrBefore(times, time);
  return i + (time - times[i]) / (times[i + 1] - times[i]);
}
