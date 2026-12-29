/** The volume profile drawn beside a TPO profile, and where the point of control's price marker sits. */
import { withOpacity } from '../../lib/plotStyle';
import type { TpoProfile } from '../../lib/tpo';

/** Between the profile's longest row and the bars. */
const GAP_PX = 4;
const MAX_BAR_PX = 60;
/** Kept free between the longest bar and the next session. */
const CLEAR_PX = 8;
const MIN_BAR_PX = 4;
const POC_OPACITY = 80;
const REST_OPACITY = 50;

export interface VolumeBar {
  x: number;
  y: number;
  width: number;
  height: number;
  color: string;
}

export interface VolumeInput {
  profile: TpoProfile;
  rowSize: number;
  /** The profile's left edge and the width of its longest row, in pane pixels. */
  left: number;
  layoutWidth: number;
  /** Where the next session begins, or the pane's right edge for the newest. */
  end: number;
  /** Rows with less volume are left out; 0 shows every row that has any. */
  threshold: number;
  colors: { text: string; muted: string };
  /** A price's height on the pane. */
  y(price: number): number;
}

/** One bar per row with volume, the row that has the most of it in the text colour. Scaled to that row. */
export function volumeBars({ profile, rowSize, left, layoutWidth, end, threshold, colors, y }: VolumeInput): VolumeBar[] {
  const start = left + layoutWidth + GAP_PX;
  const longest = Math.min(MAX_BAR_PX, end - start - CLEAR_PX);
  const most = profile.volumes.reduce((max, v) => Math.max(max, v), 0);
  if (longest < MIN_BAR_PX || most <= 0) return [];
  const top = profile.volumes.indexOf(most);
  const bars: VolumeBar[] = [];
  profile.volumes.forEach((volume, i) => {
    if (volume <= 0 || volume < threshold) return;
    const at = y(profile.rows[i].price + rowSize);
    const rowPx = y(profile.rows[i].price) - at;
    bars.push({
      x: start,
      y: at,
      width: (longest * volume) / most,
      // As tall as the cells beside it.
      height: rowPx >= 3 ? rowPx - 1 : Math.max(1, rowPx),
      color: i === top ? withOpacity(colors.text, POC_OPACITY) : withOpacity(colors.muted, REST_OPACITY),
    });
  });
  return bars;
}

/** The point of control's price: the middle of its row. */
export function pocPrice(profile: TpoProfile, rowSize: number): number {
  return Number((profile.rows[profile.poc].price + rowSize / 2).toPrecision(12));
}
