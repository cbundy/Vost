/** The sub-second maths of the Tape view's microstructure mode. */
import type { PrintGeometry } from './tapePrints';

const STEPS_MS = [10, 20, 50, 100, 250, 500];
/** The least room between two sub-second lines. */
const MIN_TICK_GAP = 60;
/**
 * The widest a second can be zoomed to while the mode is on: the finest step then has its full gap. The chart's own
 * limit, half its width, would keep the low sensitivities and the finer steps out of reach on narrower screens.
 */
export const MICRO_MAX_BAR_SPACING = (MIN_TICK_GAP * 1000) / STEPS_MS[0];

/**
 * The times (ms) in [fromMs, toMs] to mark at `spacing` pixels a second: every multiple of the smallest step that leaves
 * room between lines, except the whole seconds.
 */
export function subSecondTicks(fromMs: number, toMs: number, spacing: number): number[] {
  const step = STEPS_MS.find((ms) => (ms / 1000) * spacing >= MIN_TICK_GAP);
  const out: number[] = [];
  if (step === undefined) return out;
  for (let t = Math.ceil(fromMs / step) * step; t <= toMs; t += step) if (t % 1000 !== 0) out.push(t);
  return out;
}

/** The time (ms) at `x`: the inverse of where `tapePrints` places a trade. */
export function timeAtX(x: number, geometry: Pick<PrintGeometry, 'firstSecond' | 'x0' | 'spacing'>): number {
  return (geometry.firstSecond + 0.5 + (x - geometry.x0) / geometry.spacing) * 1000;
}
