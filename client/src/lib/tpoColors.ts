/** The colour schemes of the Time Price Opportunity and the rules that pick a cell's colour from one. */
import type { TpoColorMode } from './tpoSettings';

/** A scheme: four colours, from a session's first blocks to its last (or from the point of control outwards). */
export type SchemeColors = readonly [string, string, string, string];

export interface ColorScheme {
  value: string;
  /** The accessible name; the list shows swatches only. */
  label: string;
  colors: SchemeColors;
}

/** Listed two to a row. The default (the second) is the orange and gold the profiles had before schemes. */
const SCHEME_COLORS: readonly SchemeColors[] = [
  ['#c0103c', '#d81450', '#7ab51d', '#b8e62a'],
  ['#c65d10', '#c2660f', '#ab8011', '#d0a215'],
  ['#c62828', '#e53935', '#00897b', '#00bfa5'],
  ['#a84448', '#d05050', '#00796b', '#26a69a'],
  ['#a8444c', '#d05058', '#388e3c', '#4cb060'],
  ['#b03a3a', '#d84343', '#0277bd', '#039be5'],
  ['#ad1457', '#e91e63', '#00838f', '#00acc1'],
  ['#a14a3c', '#cc5a48', '#3f8f88', '#55b8ae'],
  ['#8d6e2f', '#c09048', '#9e3f4c', '#c8505e'],
  ['#b8900a', '#e8b000', '#0097a7', '#00c8e0'],
  ['#333333', '#555555', '#999999', '#d0d0d0'],
  ['#777777', '#aaaaaa', '#9c4a38', '#d06a50'],
  ['#1e63b0', '#2a86e0', '#a03040', '#d84050'],
  ['#2a7a5a', '#36a878', '#a83a50', '#d84c68'],
  ['#a8445c', '#e0546c', '#2e8b57', '#3cc07a'],
  ['#ad1470', '#e5147f', '#008ea0', '#00c0d8'],
  ['#3f3f46', '#63636e', '#a8a8b0', '#dcdce0'],
  ['#8a5560', '#b46a78', '#7a9a60', '#9cc078'],
  ['#4a0a28', '#b0104c', '#ff7518', '#ffd060'],
  ['#08306b', '#1070b8', '#30b8e8', '#90f0ff'],
  ['#12469c', '#2e8b40', '#b0f030', '#ff60b0'],
  ['#151515', '#3a3a3a', '#909090', '#e0e0e0'],
  ['#ff7043', '#ffca55', '#18d0a0', '#1890c0'],
  ['#ff6258', '#ffc040', '#20c8d8', '#a080f0'],
];

export const COLOR_SCHEMES: readonly ColorScheme[] = SCHEME_COLORS.map((colors, i) => ({ value: `scheme-${i + 1}`, label: `Scheme ${i + 1}`, colors }));
export const DEFAULT_SCHEME = 'scheme-2';

/** The colours in force: the user's own when switched on, else the scheme's. */
export function paletteOf(s: { colorScheme: string; customColorsOn: boolean; customColors: SchemeColors | null }): SchemeColors {
  if (s.customColorsOn && s.customColors) return s.customColors;
  return (COLOR_SCHEMES.find((c) => c.value === s.colorScheme) ?? COLOR_SCHEMES.find((c) => c.value === DEFAULT_SCHEME)!).colors;
}

/** A block's place in its profile: blocks since the session's open, or since the profile's where sessions are cut. */
export function blockPosition(index: number, profileLength: number): number {
  return profileLength > 0 ? index - Math.floor(index / profileLength) * profileLength : index;
}

/**
 * The block positions a session spans, over all the profiles: the first one and how many. Taken from every profile, so
 * that a session still running is coloured like the finished ones rather than recoloured with each new block.
 */
export function sessionSpan(sessions: ReadonlyArray<{ blocks: ReadonlyArray<{ index: number }> }>, profileLength: number): { first: number; count: number } {
  let low = Infinity;
  let high = -Infinity;
  for (const s of sessions) {
    for (const b of s.blocks) {
      const at = blockPosition(b.index, profileLength);
      low = Math.min(low, at);
      high = Math.max(high, at);
    }
  }
  return low <= high ? { first: low, count: high - low + 1 } : { first: 0, count: 1 };
}

export interface CellColorInput {
  mode: TpoColorMode;
  colors: SchemeColors;
  /** The block's place in the session, 0 for the first. */
  block: number;
  /** The blocks a session spans. */
  sessionBlocks: number;
  /** The cell's row, the point of control's, and how many rows the profile has. */
  row: number;
  poc: number;
  rowCount: number;
  sessionIndex: number;
  /** Rotates the scheme by one colour from a session to the next. */
  perSession: boolean;
}

export function cellColor({ mode, colors, block, sessionBlocks, row, poc, rowCount, sessionIndex, perSession }: CellColorInput): string {
  const last = colors.length - 1;
  let step: number;
  if (mode === 'gradient') {
    // Each side of the point of control runs the whole scheme to its own edge.
    const edge = row > poc ? rowCount - 1 - poc : poc;
    step = edge > 0 ? Math.round((Math.abs(row - poc) / edge) * last) : 0;
  } else step = Math.floor((block * colors.length) / Math.max(1, sessionBlocks));
  step = Math.min(last, Math.max(0, step));
  return colors[(step + (perSession ? sessionIndex : 0)) % colors.length];
}

const DARK_INK = '#14141a';
const LIGHT_INK = '#f5f5f5';
/** Fills darker than this take light letters. */
const DARK_FILL = 90;

/** The colour of a letter on a filled cell: dark, or light where the fill is too dark for that. */
export function letterInk(fill: string): string {
  const m = /^#([0-9a-f]{6})$/i.exec(fill);
  if (!m) return DARK_INK;
  const n = parseInt(m[1], 16);
  return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) < DARK_FILL ? LIGHT_INK : DARK_INK;
}
