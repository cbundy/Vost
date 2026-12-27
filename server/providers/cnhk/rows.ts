/**
 * What Eastmoney and Tencent have in common: both give text rows of
 * `[stamp, open, close, high, low, volume]` in exchange-local time, so one
 * reader turns either into candles and the two sources cannot drift apart.
 */
import type { CnHkExchange } from '../../../shared/cnhk.ts';
import { TIMEFRAME_SECONDS, type Candle, type Timeframe } from '../../../shared/market.ts';
import { bucketStart, localDay, zonedTime, type Calendar } from '../../../shared/timeframes.ts';

/** 9:30 local, the continuous-trading open of all three exchanges. */
export const OPEN_SECONDS = 9 * 3600 + 30 * 60;

export function calendarOf(exchange: CnHkExchange): Extract<Calendar, { kind: 'session' }> {
  return { kind: 'session', timeZone: exchange === 'HKEX' ? 'Asia/Hong_Kong' : 'Asia/Shanghai', openSeconds: OPEN_SECONDS };
}

export const isIntraday = (timeframe: Timeframe): boolean => TIMEFRAME_SECONDS[timeframe] < TIMEFRAME_SECONDS['1d'];

/** The days (since 1970-01-01) and seconds after midnight of `2026-12-25`, `2026-12-25 10:30` or `202612251030`. */
function parseStamp(stamp: string): { day: number; seconds: number } | null {
  const m = /^(\d{4})(\d{2})(\d{2})(?:(\d{2})(\d{2}))?$/.exec(stamp.replace(/[^\d]/g, ''));
  if (!m) return null;
  return { day: Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / 86_400_000, seconds: Number(m[4] ?? 0) * 3600 + Number(m[5] ?? 0) * 60 };
}

/** The fields of `[open, close, high, low, volume]`, or null when one is not a number. */
function numbers(fields: readonly unknown[]): number[] | null {
  const out = fields.map((f) => (typeof f === 'string' && f.trim() !== '' ? Number(f) : NaN));
  return out.length === 5 && out.every(Number.isFinite) ? out : null;
}

/**
 * Candles from ascending rows. Daily and longer rows are dated (a week or month
 * row by its last trading day) and are stamped at their bucket start on the
 * session calendar, which is where a bar built from days is stamped. Minute rows
 * are stamped with the bar's end and move to its start: the end minus the
 * interval, but never before the row ahead of it ends (Hong Kong's morning
 * closes with a half-hour bar) and never before the open (the call auction's
 * 9:30 row joins the first bar).
 */
export function candlesFrom(rows: ReadonlyArray<readonly unknown[]>, timeframe: Timeframe, exchange: CnHkExchange): Candle[] {
  const calendar = calendarOf(exchange);
  const { timeZone } = calendar;
  const step = TIMEFRAME_SECONDS[timeframe];
  const out: Candle[] = [];
  let previousEnd = -Infinity;
  for (const row of rows) {
    const stamp = typeof row[0] === 'string' ? parseStamp(row[0]) : null;
    const values = numbers(row.slice(1, 6));
    if (!stamp || !values) continue;
    const [open, close, high, low, volume] = values;
    let time: number;
    if (isIntraday(timeframe)) {
      const end = zonedTime(stamp.day, stamp.seconds, timeZone);
      const sessionOpen = zonedTime(stamp.day, OPEN_SECONDS, timeZone);
      const sameDay = previousEnd > -Infinity && localDay(previousEnd, timeZone) === stamp.day;
      time = end - step;
      if (sameDay && previousEnd < end) time = Math.max(time, previousEnd);
      if (time < sessionOpen && end >= sessionOpen) time = sessionOpen;
      previousEnd = end;
    } else {
      time = bucketStart(zonedTime(stamp.day, OPEN_SECONDS, timeZone), timeframe, calendar);
    }
    const last = out[out.length - 1];
    if (last && last.time === time) {
      last.high = Math.max(last.high, high);
      last.low = Math.min(last.low, low);
      last.close = close;
      last.volume += volume;
    } else {
      out.push({ time, open, high, low, close, volume });
    }
  }
  return out;
}

/** The exchange-local date of the last day of the bucket holding `t`, as days since 1970-01-01: the date a source must be asked up to. */
export function lastDayOfBucket(t: number, timeframe: Timeframe, exchange: CnHkExchange): number {
  const calendar = calendarOf(exchange);
  if (timeframe !== '1w' && timeframe !== '1M') return localDay(t, calendar.timeZone);
  const first = localDay(bucketStart(t, timeframe, calendar), calendar.timeZone);
  if (timeframe === '1w') return first + 6;
  const date = new Date(first * 86_400_000);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0) / 86_400_000;
}

/** `2026-12-25` for days since 1970-01-01. */
export const isoDay = (day: number): string => new Date(day * 86_400_000).toISOString().slice(0, 10);
