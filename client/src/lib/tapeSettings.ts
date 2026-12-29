/** The Tape view's saved settings, the same for every chart. */

export type TapeSpeed = 'slow' | 'normal' | 'fast';
export type TapeStyle = 'heat' | 'sphere' | 'flat' | 'comet' | 'sizes';

/** `spacing` is the bar spacing in pixels: how much of a second's width the chart gives it, so how fast it scrolls. */
export const TAPE_SPEEDS: ReadonlyArray<{ id: TapeSpeed; label: string; hint: string; spacing: number }> = [
  { id: 'slow', label: 'Slow', hint: 'More time on screen', spacing: 4 },
  { id: 'normal', label: 'Normal', hint: 'Matches the pace of the feed', spacing: 10 },
  { id: 'fast', label: 'Fast', hint: 'Each second spread wide', spacing: 24 },
];

export const TAPE_STYLES: ReadonlyArray<{ id: TapeStyle; label: string; hint: string }> = [
  { id: 'heat', label: 'Heat', hint: 'Brightness rises with size' },
  { id: 'sphere', label: 'Sphere', hint: 'A shaded ball' },
  { id: 'flat', label: 'Flat', hint: 'A flat disc' },
  { id: 'comet', label: 'Comet', hint: 'A tail back to the previous print' },
  { id: 'sizes', label: 'Sizes', hint: 'The size written as the print' },
];

export const MIN_PRINT_SCALE = 0.5;
export const MAX_PRINT_SCALE = 3;

export interface TapeSettings {
  speed: TapeSpeed;
  style: TapeStyle;
  /** Print size multiplier. */
  size: number;
  /** Trades smaller than this (in the base coin) are not drawn; 0 draws every one. */
  minSize: number;
  showCandles: boolean;
  labels: boolean;
  /** Lines at the best bid and ask. */
  bidAsk: boolean;
  /** The last seconds' volume, at the right edge. */
  edgeStrip: boolean;
  depthCurves: boolean;
  /** Delta and pull/stack per price. */
  slivers: boolean;
  /** Turning Tape on opens the Orderbook panel. */
  autoOpenDom: boolean;
}

export const DEFAULT_TAPE_SETTINGS: Readonly<TapeSettings> = {
  speed: 'normal',
  style: 'heat',
  size: 1,
  minSize: 0,
  showCandles: true,
  labels: true,
  bidAsk: true,
  edgeStrip: true,
  depthCurves: true,
  slivers: true,
  autoOpenDom: true,
};

const SWITCHES = ['showCandles', 'labels', 'bidAsk', 'edgeStrip', 'depthCurves', 'slivers', 'autoOpenDom'] as const;

export function sanitizeTapeSettings(value: unknown): TapeSettings {
  const stored = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>;
  const out: TapeSettings = { ...DEFAULT_TAPE_SETTINGS };
  if (TAPE_SPEEDS.some((s) => s.id === stored.speed)) out.speed = stored.speed as TapeSpeed;
  if (TAPE_STYLES.some((s) => s.id === stored.style)) out.style = stored.style as TapeStyle;
  if (Number.isFinite(stored.size)) out.size = Math.min(MAX_PRINT_SCALE, Math.max(MIN_PRINT_SCALE, stored.size as number));
  if (Number.isFinite(stored.minSize) && (stored.minSize as number) > 0) out.minSize = stored.minSize as number;
  for (const key of SWITCHES) if (typeof stored[key] === 'boolean') out[key] = stored[key];
  return out;
}
