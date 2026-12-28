/**
 * The quick pickers the floating drawing toolbar offers for a tool: the first colour, width and line-style field the
 * tool declares. Pure: no React or chart imports.
 */
import { colorHex, isColor, type SettingField } from './drawingStyle';

/** The theme tokens of the colour popover's swatch row. */
export const SWATCHES = ['text', 'muted', 'accent', 'green', 'red', 'amber'] as const;

export type Pickers = { color?: SettingField; width?: SettingField; lineStyle?: SettingField };

export function pickerFields(settings: readonly SettingField[] | undefined): Pickers {
  const list = settings ?? [];
  const out: Pickers = {};
  const color = list.find((f) => f.kind === 'color');
  const width = list.find((f) => f.kind === 'width');
  const lineStyle = list.find((f) => f.kind === 'lineStyle');
  if (color) out.color = color;
  if (width) out.width = width;
  if (lineStyle) out.lineStyle = lineStyle;
  return out;
}

/** A drawing's style with one value set, every other key kept. */
export function withStyleValue(style: Readonly<Record<string, unknown>> | undefined, key: string, value: unknown): Record<string, unknown> {
  return { ...style, [key]: value };
}

/** The widths the width popover offers: whole numbers from the field's minimum up to its maximum. */
export function widthChoices(field: Pick<SettingField, 'min' | 'max'>): number[] {
  const min = Math.ceil(field.min ?? 1);
  const max = Math.floor(field.max ?? 10);
  const out: number[] = [];
  for (let w = min; w <= max; w++) out.push(w);
  return out;
}

/* ------------------------------ recent colours ------------------------------ */

/** The most colours the toolbar's swatch row keeps. */
export const RECENT_COLORS_MAX = 8;

const sameColor = (a: string, b: string) => (colorHex(a) ?? a) === (colorHex(b) ?? b);

/** The stored recent colours: valid, without repeats, capped. Missing, bad or empty gives the theme swatches. */
export function sanitizeRecentColors(raw: unknown): string[] {
  const out: string[] = [];
  for (const c of Array.isArray(raw) ? raw : []) {
    if (out.length >= RECENT_COLORS_MAX) break;
    if (isColor(c) && !out.some((o) => sameColor(o, c))) out.push(c);
  }
  return out.length ? out : [...SWATCHES];
}

/** The list with a colour at the front: one already there moves, and the oldest drops at the cap. */
export function addRecentColor(list: readonly string[], color: string): string[] {
  return [color, ...list.filter((c) => !sameColor(c, color))].slice(0, RECENT_COLORS_MAX);
}

/** Which swatch shows a drawing's colour: the same stored value first, else the same colour; -1 when none does. */
export function recentColorIndex(list: readonly string[], color: unknown): number {
  if (typeof color !== 'string') return -1;
  const exact = list.indexOf(color);
  return exact >= 0 ? exact : list.findIndex((c) => sameColor(c, color));
}

/** The list without the swatch showing a colour; the last one stays. */
export function removeRecentColor(list: readonly string[], color: unknown): string[] {
  const at = recentColorIndex(list, color);
  return at < 0 || list.length <= 1 ? [...list] : list.filter((_, i) => i !== at);
}

/* ---------------------------------- width ---------------------------------- */

type WidthRange = Pick<SettingField, 'min' | 'max' | 'step'>;

/** A width rounded to the field's step, then kept inside its range. */
export function clampWidth({ min = 0.5, max = 10, step = 0.5 }: WidthRange, value: number): number {
  const rounded = Number((Math.round(value / step) * step).toFixed(4));
  return Math.max(min, Math.min(rounded, max));
}

/** The next width on the step grid above (`dir` 1) or below (-1) a value, kept inside the field's range. */
export function stepWidth(field: WidthRange, value: number, dir: 1 | -1): number {
  const step = field.step ?? 0.5;
  const at = value / step;
  const next = dir > 0 ? Math.floor(at + 1e-6) + 1 : Math.ceil(at - 1e-6) - 1;
  return clampWidth(field, next * step);
}

/** What typed text commits as a width, or null when it is not a number. */
export function parseWidth(field: WidthRange, text: string): number | null {
  const n = text.trim() === '' ? NaN : Number(text);
  return Number.isFinite(n) ? clampWidth(field, n) : null;
}
