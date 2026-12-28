/**
 * The index of the first bar whose time passes `test`, or the bar count when none does. Bars are in time order and
 * `test` stays true from that bar on, so this halves instead of walking the history.
 */
export function firstBarWhere(bars: ReadonlyArray<{ time: number }>, test: (time: number) => boolean): number {
  let lo = 0;
  let hi = bars.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (test(bars[mid].time)) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}
