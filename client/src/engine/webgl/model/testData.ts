/** Fixed bars for the model's tests. */
export const T0 = Date.UTC(2026, 0, 5) / 1000;
export const HOUR = 3600;

export const bar = (i: number, close = 100 + i) => ({ time: T0 + i * HOUR, open: close - 1, high: close + 2, low: close - 3, close });
export const bars = (n: number) => Array.from({ length: n }, (_, i) => bar(i));
export const points = (values: number[], step = HOUR) => values.map((value, i) => ({ time: T0 + i * step, value }));
