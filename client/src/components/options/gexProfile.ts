/** Where the bars of a strike profile (GEX Profile, Greek Exposure, Flow by Strike) go, as pure geometry: the chart only paints them. */
import type { GexRow, OptionsSummary } from '../../../../shared/options.ts';
import { compactMoney } from '../../lib/options';
import { EXPIRY_ALL } from '../../lib/optionsStudies';

/** The share of the pane's width the longest bar takes. */
export const GEX_BAR_SHARE = 0.25;
/** A bar's share of the gap between the closest two strikes on screen, and its limits in pixels. */
const BAR_FILL = 0.7;
const BAR_HEIGHT = { min: 1, max: 14 };

export interface GexBar extends StrikeBar {
  /** The row whose colour its sign picks. */
  row: 'positive' | 'negative';
  /** The top bar is the "Top node" row and has its label. */
  label: string;
}

export function gexRows(summary: OptionsSummary, expiry: number): GexRow[] {
  return expiry === EXPIRY_ALL ? summary.gexByStrike : summary.gexNearest;
}

/** The chart edge a strike profile's bars grow from. */
export type BarSide = 'left' | 'right';

export interface StrikeBar {
  strike: number;
  net: number;
  /** The strike's price on screen. */
  y: number;
  /** The bar runs from here rightwards. */
  x: number;
  width: number;
  /** The largest absolute net. */
  top: boolean;
}

/** One bar per strike with a net figure and a place on the price scale, as long as its share of the largest. */
export function strikeNetBars(rows: ReadonlyArray<{ strike: number; net: number }>, paneWidth: number, priceToY: (price: number) => number | null, side: BarSide = 'right'): StrikeBar[] {
  let top: { strike: number; net: number } | undefined;
  for (const r of rows) if (r.net !== 0 && (!top || Math.abs(r.net) > Math.abs(top.net))) top = r;
  if (!top) return [];
  const largest = Math.abs(top.net);
  return rows.flatMap((r) => {
    const y = r.net === 0 ? null : priceToY(r.strike);
    if (y === null) return [];
    const width = (Math.abs(r.net) / largest) * paneWidth * GEX_BAR_SHARE;
    return [{ strike: r.strike, net: r.net, y, x: side === 'left' ? 0 : paneWidth - width, width, top: r === top }];
  });
}

export function gexBars(rows: readonly GexRow[], paneWidth: number, priceToY: (price: number) => number | null): GexBar[] {
  return strikeNetBars(rows, paneWidth, priceToY).map((bar) => ({ ...bar, row: bar.net > 0 ? 'positive' : 'negative', label: `★ ${compactMoney(bar.net)}` }));
}

/** One height for every bar, so that neighbouring strikes do not run into each other. */
export function gexBarHeight(bars: ReadonlyArray<Pick<StrikeBar, 'y'>>): number {
  const ys = bars.map((b) => b.y).sort((a, b) => a - b);
  let gap = Infinity;
  for (let i = 1; i < ys.length; i++) gap = Math.min(gap, ys[i] - ys[i - 1]);
  return Math.min(BAR_HEIGHT.max, Math.max(BAR_HEIGHT.min, gap * BAR_FILL));
}
