/**
 * The Style tab's Hide weekends: an indicator's values on Saturday and Sunday bars become gaps. A lightweight-charts line
 * joins the points either side of a whitespace point, so the point before a hidden weekend is also marked `breakAfter`:
 * the chart draws the segment that leaves it in a clear colour (see `breakColors` in plotStyleOptions).
 */

/** Whether a bar time (seconds) falls on a Saturday or Sunday, UTC. */
export function isWeekend(time: number): boolean {
  const day = (Math.floor(time / 86400) + 4) % 7; // 1970-01-01 was a Thursday; 0 is Sunday
  return day === 0 || day === 6;
}

export type Gapped<P> = P & { breakAfter?: true };

/** `data` with its weekend points as whitespace, and the last value before each hidden weekend marked `breakAfter`. */
export function hideWeekendPoints<P extends { time: number; value?: number }>(data: readonly P[]): Array<Gapped<P>> {
  return gapPoints(data, (p) => isWeekend(p.time));
}

/** `data` with the points `isGap` picks as whitespace, and the last value before each gap marked `breakAfter`. */
export function gapPoints<P extends { time: number; value?: number }>(data: readonly P[], isGap: (point: P) => boolean): Array<Gapped<P>> {
  const out: Array<Gapped<P>> = [];
  let lastValue = -1;
  let hidden = false;
  for (const p of data) {
    if (isGap(p)) {
      out.push({ time: p.time } as Gapped<P>);
      hidden = true;
      continue;
    }
    if (p.value !== undefined) {
      // Only a later value makes a segment to break: the newest value keeps its own colour.
      if (hidden && lastValue >= 0) out[lastValue] = { ...out[lastValue], breakAfter: true };
      lastValue = out.length;
      hidden = false;
    }
    out.push(p);
  }
  return out;
}
