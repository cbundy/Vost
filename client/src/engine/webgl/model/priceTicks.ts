/** Price axis tick marks: round steps of the series' smallest price move, spaced by the font size. */

const EPSILON = 1e-14;
const atLeast = (a: number, b: number) => b - a <= EPSILON;

/** Whether `base` is a power of ten (or too large to tell). */
function isDecimalBase(base: number): boolean {
  if (base < 0) return false;
  if (base > 1e18) return true;
  for (let current = base; current > 1; current /= 10) if (current % 10 !== 0) return false;
  return true;
}

function fractionalDividers(base: number): number[] {
  if (isDecimalBase(base)) return [2, 2.5, 2];
  const dividers: number[] = [];
  for (let rest = base; rest !== 1; ) {
    if (rest % 2 === 0) {
      dividers.push(2);
      rest /= 2;
    } else if (rest % 5 === 0) {
      dividers.push(2, 2.5);
      rest /= 5;
    } else throw new Error(`unexpected price base ${base}`);
    if (dividers.length > 100) throw new Error(`unexpected price base ${base}`);
  }
  return dividers;
}

function span(base: number, dividers: readonly number[], range: number, maxSpan: number): number {
  const minMove = base === 0 ? 0 : 1 / base;
  let result = 10 ** Math.max(0, Math.ceil(Math.log10(range)));
  let i = 0;
  let c = dividers[0];
  while (atLeast(result, minMove) && result > minMove + EPSILON && atLeast(result, maxSpan * c) && atLeast(result, 1)) {
    result /= c;
    c = dividers[++i % dividers.length];
  }
  if (result <= minMove + EPSILON) result = minMove;
  result = Math.max(1, result);
  const fractions = fractionalDividers(base);
  if (fractions.length && Math.abs(result - 1) < EPSILON) {
    i = 0;
    c = fractions[0];
    while (atLeast(result, maxSpan * c) && result > minMove + EPSILON) {
      result /= c;
      c = fractions[++i % fractions.length];
    }
  }
  return result;
}

/** The step between marks for the values `low`..`high`, with marks no closer than `maxSpan`. */
export function priceTickSpan(base: number, high: number, low: number, maxSpan: number): number {
  if (high < low) throw new Error('high < low');
  return Math.min(
    span(base, [2, 2.5, 2], high - low, maxSpan),
    span(base, [2, 2, 2.5], high - low, maxSpan),
    span(base, [2.5, 2, 2], high - low, maxSpan),
  );
}

export interface PriceTickInput {
  /** The pane's height in pixels. */
  height: number;
  fontSize: number;
  tickMarkDensity: number;
  /** Units per 1 of the price format (100 for cents). */
  base: number;
  /** On a log scale the step is worked out again below each mark. */
  isLog: boolean;
  /** Values are what the scale's labels show: prices, percentages or indexed values. */
  valueToY(value: number): number;
  yToValue(y: number): number;
}

/** The marks from the top of the pane to the bottom. */
export function priceTickMarks(input: PriceTickInput): Array<{ value: number; y: number }> {
  const { height, base, isLog, valueToY, yToValue } = input;
  const bottom = yToValue(height - 1);
  const top = yToValue(0);
  const high = Math.max(bottom, top);
  const low = Math.min(bottom, top);
  if (high === low) return [];
  const markHeight = Math.ceil(input.fontSize * input.tickMarkDensity);
  const spanFor = (from: number) => priceTickSpan(base, from, low, ((from - low) * markHeight) / height);
  let step = spanFor(high);
  let mod = high % step;
  mod += mod < 0 ? step : 0;
  const marks: Array<{ value: number; y: number }> = [];
  let previous: number | null = null;
  for (let value = high - mod; value > low; value -= step) {
    const y = valueToY(value);
    if (previous !== null && Math.abs(y - previous) < markHeight) continue;
    if (y < 0 || y > height - 1) continue;
    marks.push({ value, y });
    previous = y;
    if (isLog) step = spanFor(value);
  }
  return marks;
}
