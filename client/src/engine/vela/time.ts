/**
 * Bar times both ways: lightweight-charts' `Time` (UTC seconds, a `yyyy-mm-dd` business day, or the business day as an
 * object) and the epoch milliseconds Vela keys its bars by. Nothing else in the adapter converts a time.
 */
import type { Time, UTCTimestamp } from 'lightweight-charts';

/** How a chart's data writes its times, so that a time the data does not hold is answered the same way. */
export type TimeForm = 'seconds' | 'string' | 'businessDay';

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

export function timeForm(time: Time): TimeForm {
  if (typeof time === 'number') return 'seconds';
  return typeof time === 'string' ? 'string' : 'businessDay';
}

/** Epoch milliseconds of a time; a business day is its midnight UTC. Throws on what is not a time. */
export function toMs(time: Time): number {
  if (typeof time === 'number' && Number.isFinite(time)) return time * 1000;
  if (typeof time === 'string') {
    const parts = DAY.exec(time);
    if (parts) {
      const ms = Date.UTC(+parts[1], +parts[2] - 1, +parts[3]);
      // `Date.UTC` rolls an impossible day over into the next month.
      if (new Date(ms).toISOString().startsWith(time)) return ms;
    }
  } else if (typeof time === 'object' && time !== null) {
    const ms = Date.UTC(time.year, time.month - 1, time.day);
    if (Number.isFinite(ms)) return ms;
  }
  throw new Error(`invalid time: ${JSON.stringify(time)}`);
}

export function fromMs(ms: number, form: TimeForm): Time {
  if (form === 'seconds') return (ms / 1000) as UTCTimestamp;
  const date = new Date(ms);
  if (form === 'string') return date.toISOString().slice(0, 10);
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() };
}
