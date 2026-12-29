/** What is drawn of a profile's levels beside its cells: the lines, their labels and the initial balance and single print marks. */
import { lineDash } from '../../lib/drawingStyle';
import { withOpacity } from '../../lib/plotStyle';
import type { TpoProfile } from '../../lib/tpo';
import type { TpoLevel, TpoSettings } from '../../lib/tpoSettings';
import { pocPrice } from './tpoVolume';

const LINE_OPACITY = 80;
/** Price labels are at least this far apart. */
const LABEL_GAP_PX = 12;
const LABEL_CLEAR_PX = 6;
const MARK_PX = 2;

export interface LevelLine {
  y: number;
  from: number;
  to: number;
  color: string;
  width: number;
  dash: number[];
}

export interface LevelLabel {
  text: string;
  x: number;
  y: number;
  color: string;
}

export interface LevelMark {
  x: number;
  y: number;
  width: number;
  height: number;
  color: string;
}

export interface LevelInput {
  profile: TpoProfile;
  rowSize: number;
  /** The profile's left edge, a cell's width and the width of its longest row, in pane pixels. */
  left: number;
  cellWidth: number;
  layoutWidth: number;
  /** Where the session's last block ends; only `session` lines read it. */
  sessionEndX: number;
  paneWidth: number;
  settings: Readonly<TpoSettings>;
  colors: { text: string; muted: string };
  /** A price's height on the pane. */
  y(price: number): number;
  format(price: number): string;
  /** There is room for labels beside the profile. */
  labelled: boolean;
  /** Device pixels to a CSS pixel. */
  pixelRatio: number;
}

export function levelDrawing(input: LevelInput): { lines: LevelLine[]; labels: LevelLabel[]; marks: LevelMark[] } {
  const { profile, rowSize, left, cellWidth, settings, colors, y } = input;
  const price = (value: number) => Number(value.toPrecision(12));
  const prices: Record<TpoLevel, number> = {
    poc: pocPrice(profile, rowSize),
    vah: price(profile.rows[profile.vaHigh].price + rowSize),
    val: profile.rows[profile.vaLow].price,
  };

  const lines: LevelLine[] = [];
  const extend = settings.extendLines;
  if (extend !== 'none') {
    const end = extend === 'right' ? input.paneWidth : extend === 'session' ? input.sessionEndX : left + input.layoutWidth;
    const dash = lineDash(settings.levelLineStyle);
    /** A line `thickness` CSS pixels wide on whole pixels; 0 is one device pixel. */
    const line = (value: number, from: number, color: string, thickness: number) => {
      const at = y(value);
      const ratio = input.pixelRatio;
      lines.push({
        y: thickness === 0 ? (Math.floor(at * ratio) + 0.5) / ratio : Math.round(at) + (thickness % 2) / 2,
        from,
        to: Math.max(from, end),
        color,
        width: thickness === 0 ? 1 / ratio : thickness,
        dash,
      });
    };
    for (const level of ['poc', 'vah', 'val'] as const) {
      if (!settings[`${level}On`]) continue;
      // The POC's line would cross its own row's letters: it runs on from the row.
      const from = level === 'poc' ? left + profile.rows[profile.poc].blocks.length * cellWidth : left;
      line(prices[level], from, settings[`${level}Color`] ?? withOpacity(colors.text, LINE_OPACITY), settings[`${level}Thickness`]);
    }
    if (settings.midpoint) line((profile.low + profile.high) / 2, left, colors.muted, 1);
  }

  const labels: LevelLabel[] = [];
  if (input.labelled) {
    const shown = (level: TpoLevel) => settings[`${level}On`] && settings[`${level}Label`];
    const at = { poc: y(prices.poc), vah: y(prices.vah), val: y(prices.val) };
    // Kept clear of the POC's label, or of each other without it, where the rows are close.
    if (shown('poc')) {
      at.vah = Math.min(at.vah, at.poc - LABEL_GAP_PX);
      at.val = Math.max(at.val, at.poc + LABEL_GAP_PX);
    } else if (shown('vah') && shown('val') && at.val - at.vah < LABEL_GAP_PX) {
      const middle = (at.vah + at.val) / 2;
      at.vah = middle - LABEL_GAP_PX / 2;
      at.val = middle + LABEL_GAP_PX / 2;
    }
    for (const level of ['poc', 'vah', 'val'] as const) {
      if (!shown(level)) continue;
      const color = settings[`${level}Color`] ?? (level === 'poc' ? colors.text : colors.muted);
      labels.push({ text: `${level.toUpperCase()} ${input.format(prices[level])}`, x: left - LABEL_CLEAR_PX, y: at[level], color });
    }
  }

  const marks: LevelMark[] = [];
  if (settings.initialBalance) {
    const top = y(profile.initialBalance.high);
    marks.push({ x: left - MARK_PX - 1, y: top, width: MARK_PX, height: Math.max(1, y(profile.initialBalance.low) - top), color: colors.text });
  }
  if (settings.singlePrints) {
    for (const i of profile.singlePrints) {
      const top = y(profile.rows[i].price + rowSize);
      const rowPx = y(profile.rows[i].price) - top;
      // As tall as the cell, just past its column.
      marks.push({ x: left + cellWidth, y: top, width: MARK_PX, height: rowPx >= 3 ? rowPx - 1 : Math.max(1, rowPx), color: colors.muted });
    }
  }
  return { lines, labels, marks };
}
