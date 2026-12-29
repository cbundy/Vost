/**
 * The pure rules of the Style tab's indicator-wide controls (Line, Price marker) and of what a style adds to a series'
 * options. The per-plot rules are in plotStyle. No React or chart imports.
 */
import { LINE_DRAWN, resolveRow, tidy, withOpacity, type IndicatorStyle, type PlotRow, type PlotStyle } from './plotStyle';

export type LineWidthChoice = NonNullable<PlotStyle['width']>;

/** The rows that have a thickness: line-drawn plots and hlines. */
export function lineRows(rows: readonly PlotRow[], style: IndicatorStyle | undefined): PlotRow[] {
  return rows.filter((row) => !row.paintOnly && (row.hline || LINE_DRAWN.has(resolveRow(row, style?.plots?.[row.key]).type)));
}

/** The width every line-drawn plot has, or undefined when they differ or there is none. */
export function commonWidth(rows: readonly PlotRow[], style: IndicatorStyle | undefined): number | undefined {
  const widths = new Set(lineRows(rows, style).map((row) => resolveRow(row, style?.plots?.[row.key]).width));
  return widths.size === 1 ? [...widths][0] : undefined;
}

function withPlots(style: IndicatorStyle | undefined, keys: readonly string[], patch: Partial<PlotStyle>): IndicatorStyle | undefined {
  const plots = { ...style?.plots };
  for (const key of keys) plots[key] = { ...plots[key], ...patch };
  return tidy({ ...style, plots });
}

/** `width` written into every line-drawn plot. */
export function withWidth(style: IndicatorStyle | undefined, rows: readonly PlotRow[], width: LineWidthChoice): IndicatorStyle | undefined {
  return withPlots(style, lineRows(rows, style).map((r) => r.key), { width });
}

/** The Line section's Reset: no smoothing, and no plot keeps a width of its own. */
export function resetLine(style: IndicatorStyle | undefined): IndicatorStyle | undefined {
  return withPlots({ ...style, smoothing: undefined }, Object.keys(style?.plots ?? {}), { width: undefined });
}

/** The rows that can have a price line. */
export const priceLineRows = (rows: readonly PlotRow[]): PlotRow[] => rows.filter((row) => !row.hline && !row.paintOnly);

export function allPriceLines(rows: readonly PlotRow[], style: IndicatorStyle | undefined): boolean {
  const mine = priceLineRows(rows);
  return mine.length > 0 && mine.every((row) => style?.plots?.[row.key]?.priceLine === true);
}

export function withPriceLines(style: IndicatorStyle | undefined, rows: readonly PlotRow[], on: boolean): IndicatorStyle | undefined {
  return withPlots(style, priceLineRows(rows).map((r) => r.key), { priceLine: on ? true : undefined });
}

/** The series `title` of the Name label: it sits beside the last-value label, so it needs that label. */
export function nameTitle(style: IndicatorStyle | undefined, lastValueVisible: boolean, name: string): { title?: string } {
  return style?.nameLabel && lastValueVisible ? { title: name } : {};
}

/** The series a point's colours are written for: a line, an area or Pine's baseline area. */
export type LineSeriesKind = 'line' | 'area' | 'baseline';

/**
 * The per-point colour fields that leave the segment after a point undrawn. The colours keep the plot's hue at no alpha,
 * because the price scale label takes a point's colour without its alpha.
 */
export function breakColors(kind: LineSeriesKind, color: string): Record<string, string> {
  const faded = withOpacity(color, 0);
  const clear = faded === color ? 'transparent' : faded;
  if (kind === 'line') return { color: clear };
  if (kind === 'area') return { lineColor: clear, topColor: clear, bottomColor: clear };
  return {
    topLineColor: clear,
    topFillColor1: clear,
    topFillColor2: clear,
    bottomLineColor: clear,
    bottomFillColor1: clear,
    bottomFillColor2: clear,
  };
}
