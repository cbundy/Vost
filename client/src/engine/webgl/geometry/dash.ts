import { LineStyle } from 'lightweight-charts';

/** `[drawn, gap]` in device pixels for a line that wide; null for a solid line. As lightweight-charts dashes. */
export function dashPattern(style: LineStyle, width: number): [number, number] | null {
  switch (style) {
    case LineStyle.Dotted:
      return [width, width];
    case LineStyle.Dashed:
      return [2 * width, 2 * width];
    case LineStyle.LargeDashed:
      return [6 * width, 6 * width];
    case LineStyle.SparseDotted:
      return [width, 4 * width];
    default:
      return null;
  }
}
