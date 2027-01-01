/** The one place that converts between the app's times (UTC seconds) and TradeCanvas's (UTC milliseconds). */
import type { Time, UTCTimestamp } from 'lightweight-charts';

export function toMs(time: Time | number): number {
  if (typeof time !== 'number' || !Number.isFinite(time)) throw new Error(`time must be a UTC timestamp, got ${JSON.stringify(time)}`);
  return Math.round(time * 1000);
}

export const fromMs = (ms: number): UTCTimestamp => (ms / 1000) as UTCTimestamp;
