/**
 * What the Objects panel's properties view shows and computes for one drawing: how a tool's style fields are grouped,
 * the anchor read-outs, the range the chart scrolls to when a drawing is located, and the Show on state. Pure: no React
 * or chart imports.
 */
import { SHOW_ON_PRESETS, TIMEFRAME_KINDS, VISIBILITY_FIELDS, kindKey, matchShowOnPreset, type SettingField, type ShowOnPreset, type TimeframeKind } from './drawingStyle';
import type { Anchor } from './drawings';
import { pickerFields, type Pickers } from './toolbarPickers';

/* ------------------------------ style fields ------------------------------ */

export type StrokeFields = Pickers & { opacity?: SettingField };

export type FieldGroups = {
  /** The line the tool strokes with; null for a tool without one. */
  stroke: StrokeFields | null;
  /** Every other Style-tab field, in the descriptor's order. */
  rest: SettingField[];
};

/** A tool's Style-tab fields, split into its stroke and the others: together they are exactly the dialog's Style tab. */
export function groupStyleFields(settings: readonly SettingField[] | undefined): FieldGroups {
  const style = (settings ?? []).filter((f) => f.tab === 'style');
  const pickers = pickerFields(style);
  const { color } = pickers;
  // A tool with no width and no line style strokes only when its colour is its main one: a background or a border is not a stroke.
  if (!pickers.width && !pickers.lineStyle && color?.key !== 'color') return { stroke: null, rest: style };
  const stroke: StrokeFields = { ...pickers };
  if (color) {
    const key = color.key === 'color' ? 'opacity' : color.key.replace(/Color$/, 'Opacity');
    const opacity = style.find((f) => f.kind === 'opacity' && f.key === key);
    if (opacity) stroke.opacity = opacity;
  }
  const used = new Set<SettingField>(Object.values(stroke));
  return { stroke, rest: style.filter((f) => !used.has(f)) };
}

/* -------------------------------- position -------------------------------- */

/** Up to this many anchors, each point is listed. */
export const LISTED_ANCHORS = 3;

export const anchorCountText = (count: number): string => (count === 1 ? '1 anchor point' : `${count} anchor points`);

/** A unix time as `YYYY-MM-DD HH:MM UTC`; empty for a time no date can hold. */
export function utcText(t: number): string {
  const d = new Date(t * 1000);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
}

/** A pane fraction as a percentage with one decimal. */
export const toPercent = (f: number): number => Math.round(f * 1000) / 10;

export type AnchorRow = { label: string; value: string };

/** The read-out of each point of a drawing with few anchors: price and UTC time, or X and Y percent on the pane. */
export function anchorRows(anchors: readonly Anchor[], paneAnchored: boolean, formatPrice: (price: number) => string): AnchorRow[] {
  if (anchors.length > LISTED_ANCHORS) return [];
  return anchors.map((a, i) => ({
    label: anchors.length > 1 ? `Point ${i + 1}` : 'Point',
    value: paneAnchored ? `X ${toPercent(a.time)}% · Y ${toPercent(a.price)}%` : `${formatPrice(a.price)} · ${utcText(a.time)}`,
  }));
}

/* --------------------------------- locate --------------------------------- */

/** Free space on each side of a drawing wider than the view, as a share of its width. */
export const LOCATE_MARGIN = 0.1;

export type LogicalSpan = { from: number; to: number };

/**
 * The visible logical range that shows a drawing whose anchors sit at these logical bar indices: centred on it at the
 * current span when it fits, else around the whole drawing with a margin; kept inside the loaded bars. Null when
 * there is nothing to scroll to.
 */
export function locateRange(view: LogicalSpan, anchors: readonly number[], bars: number): LogicalSpan | null {
  if (bars < 2 || anchors.length === 0 || !anchors.every(Number.isFinite)) return null;
  const lo = Math.min(...anchors);
  const hi = Math.max(...anchors);
  const span = view.to - view.from;
  const wanted = hi - lo <= span ? span : (hi - lo) * (1 + 2 * LOCATE_MARGIN);
  const width = Math.min(wanted, bars - 1);
  const from = Math.max(0, Math.min((lo + hi) / 2 - width / 2, bars - 1 - width));
  return { from, to: from + width };
}

/* --------------------------------- show on -------------------------------- */

export type ShowOnState = {
  /** Every timeframe kind shows the drawing. */
  all: boolean;
  chips: { kind: TimeframeKind; key: string; label: string; on: boolean }[];
  /** The presets relative to the chart's timeframe kind. */
  presets: { id: Exclude<ShowOnPreset, 'all'>; label: string; pressed: boolean; disabled: boolean }[];
};

export function showOnState(values: Record<string, unknown>, kind: TimeframeKind | null): ShowOnState {
  const chips = TIMEFRAME_KINDS.map((k, i) => ({ kind: k, key: kindKey(k), label: VISIBILITY_FIELDS[i].label, on: values[kindKey(k)] !== false }));
  const match = matchShowOnPreset(values, kind);
  const presets = SHOW_ON_PRESETS.flatMap(({ id, label }) => (id === 'all' ? [] : [{ id, label, pressed: match === id, disabled: kind === null }]));
  return { all: chips.every((c) => c.on), chips, presets };
}
