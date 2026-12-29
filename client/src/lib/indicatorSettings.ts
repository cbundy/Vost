/**
 * The pure rules behind an indicator's settings: which intervals it shows on, the saved per-kind defaults, whether it
 * is drawn on a chart and what Reset brings back. Everything read from storage goes through the sanitisers here, which
 * also turn the old hidden timeframe kinds (`hideOn`) into the intervals to show on (`showOn`); they take the saved
 * custom intervals for that.
 */
import { INDICATOR_META, resolvedParams, startingParams, type IndicatorDefault, type IndicatorKind, type IndicatorSpec } from './indicatorCompute';
import type { PineCalculation, PineInputValue } from './pine/types';
import { sanitizeIndicatorStyle, type IndicatorStyle } from './plotStyle';
import { TIMEFRAME_KINDS, timeframeKind } from './drawingStyle';
import { GRID_ROWS, QUICK_GRID } from './intervalPicker';
import { canonicalInterval, intervalSeconds, type Interval } from '../../../shared/market.ts';

const STANDARD_INTERVALS: Interval[] = [QUICK_GRID, ...GRID_ROWS.map((r) => r.cells)].flat().flatMap((c) => (c.kind === 'interval' ? [c.interval] : []));

const byLength = (intervals: Iterable<Interval>): Interval[] => [...new Set(intervals)].sort((a, b) => intervalSeconds(a) - intervalSeconds(b));

/**
 * The intervals the Visibility checklist offers, shortest first, each once: the picker's standard ones, the saved
 * custom ones and `extra` (the chart's interval and those already ticked).
 */
export function visibilityIntervals(custom: readonly Interval[], extra: readonly Interval[] = []): Interval[] {
  return byLength([...STANDARD_INTERVALS, ...custom, ...extra]);
}

/** The canonical intervals in `raw`, once each, shortest first (an empty list is no interval); undefined (all intervals) when not a list. */
export function sanitizeShowOn(raw: unknown): Interval[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  return byLength(raw.filter((v): v is Interval => typeof v === 'string' && canonicalInterval(v) === v));
}

/** A saved record's intervals to show on: its `showOn`, else what its old hidden timeframe kinds leave of the checklist. */
function savedShowOn(r: { showOn?: unknown; hideOn?: unknown }, custom: readonly Interval[]): Interval[] | undefined {
  if (r.showOn !== undefined) return sanitizeShowOn(r.showOn);
  const { hideOn } = r;
  if (!Array.isArray(hideOn)) return undefined;
  const hidden: readonly (string | null)[] = TIMEFRAME_KINDS.filter((k) => hideOn.includes(k));
  if (hidden.length === 0) return undefined;
  return visibilityIntervals(custom).filter((iv) => !hidden.includes(timeframeKind(iv)));
}

/** `raw` as a spec list whose `showOn` and `style` fields are clean (a bad one is removed). Anything else is kept as it is. */
export function sanitizeIndicatorSpecs<T>(raw: T[], custom: readonly Interval[]): T[] {
  return raw.map((s) => {
    if (typeof s !== 'object' || s === null || !('showOn' in s || 'hideOn' in s || 'style' in s)) return s;
    const { showOn, hideOn, style, ...rest } = s as Record<string, unknown>;
    const clean = savedShowOn({ showOn, hideOn }, custom);
    const cleanStyle = sanitizeIndicatorStyle(style);
    return { ...rest, ...(clean && { showOn: clean }), ...(cleanStyle && { style: cleanStyle }) } as T;
  });
}

const isKind = (k: string): k is IndicatorKind => Object.prototype.hasOwnProperty.call(INDICATOR_META, k);

/** One saved default; null when it holds nothing usable. Params are finite, inside the meta range and only the kind's own. */
function sanitizeOne(kind: IndicatorKind, raw: unknown, custom: readonly Interval[]): IndicatorDefault | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw) || kind === 'pine') return null;
  const r = raw as { params?: unknown; showOn?: unknown; hideOn?: unknown; style?: unknown };
  const params: Record<string, number> = {};
  const given = typeof r.params === 'object' && r.params !== null ? (r.params as Record<string, unknown>) : {};
  for (const p of INDICATOR_META[kind].params) {
    const v = given[p.key];
    if (typeof v !== 'number' || !Number.isFinite(v) || (p.choices && !p.choices.some((c) => c.value === v))) {
      params[p.key] = p.absent ?? p.default;
      continue;
    }
    params[p.key] = Math.min(p.max ?? Infinity, Math.max(p.min ?? -Infinity, p.type === 'float' ? v : Math.round(v)));
  }
  const style = sanitizeIndicatorStyle(r.style);
  const showOn = savedShowOn(r, custom);
  return { params, ...(showOn && { showOn }), ...(style && { style }) };
}

/** The saved per-kind defaults read from prefs: known built-in kinds only, each cleaned. */
export function sanitizeIndicatorDefaults(raw: unknown, custom: readonly Interval[]): Record<string, IndicatorDefault> {
  const out: Record<string, IndicatorDefault> = {};
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return out;
  for (const [k, v] of Object.entries(raw)) {
    if (!isKind(k)) continue;
    const d = sanitizeOne(k, v, custom);
    if (d) out[k] = d;
  }
  return out;
}

/** The default of one kind as it can be saved (cleaned); null when it cannot be one. */
export function cleanIndicatorDefault(kind: IndicatorKind, raw: unknown, custom: readonly Interval[]): IndicatorDefault | null {
  return isKind(kind) ? sanitizeOne(kind, raw, custom) : null;
}

/** A named set of an indicator's settings: params (Pine: inputs and calculation), style and visibility. */
export interface IndicatorTemplate {
  name: string;
  /** Built-in kinds; empty for a Pine script. */
  params: Record<string, number>;
  /** Pine only. */
  inputs?: Record<string, PineInputValue>;
  /** Pine only. */
  calculation?: PineCalculation;
  style?: IndicatorStyle;
  /** As on `IndicatorSpec`. */
  showOn?: Interval[];
}

/** Saved templates by `indicatorTemplateKey`. */
export type IndicatorTemplates = Record<string, IndicatorTemplate[]>;

export const TEMPLATE_NAME_MAX = 80;
const PINE_KEY = 'pine:';

/** Where an indicator's templates are kept: a built-in kind, or a Pine script by its declared title. */
export function indicatorTemplateKey(kind: IndicatorKind, pineName: string): string {
  return kind === 'pine' ? `${PINE_KEY}${pineName}` : kind;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** One template of a key, cleaned; null when it cannot be one. */
export function cleanIndicatorTemplate(key: string, raw: unknown, custom: readonly Interval[]): IndicatorTemplate | null {
  if (!isRecord(raw) || typeof raw.name !== 'string') return null;
  const name = raw.name.trim().slice(0, TEMPLATE_NAME_MAX).trim();
  if (name === '') return null;
  if (!key.startsWith(PINE_KEY)) {
    if (!isKind(key) || !isRecord(raw.params)) return null;
    const d = sanitizeOne(key, raw, custom);
    return d && { name, ...d };
  }
  if (key === PINE_KEY || (raw.inputs !== undefined && !isRecord(raw.inputs))) return null;
  const inputs = Object.fromEntries(
    Object.entries(raw.inputs ?? {}).filter(
      (e): e is [string, PineInputValue] => typeof e[1] === 'string' || typeof e[1] === 'boolean' || (typeof e[1] === 'number' && Number.isFinite(e[1])),
    ),
  );
  const given = isRecord(raw.calculation) ? raw.calculation : {};
  const calculation: PineCalculation = {
    ...(typeof given.timeframe === 'string' && { timeframe: given.timeframe }),
    ...(typeof given.gaps === 'boolean' && { gaps: given.gaps }),
  };
  const style = sanitizeIndicatorStyle(raw.style);
  const showOn = savedShowOn(raw, custom);
  return { name, params: {}, inputs, ...(Object.keys(calculation).length > 0 && { calculation }), ...(style && { style }), ...(showOn && { showOn }) };
}

/** The templates read from prefs: bad entries are dropped, and of two with one name the later stays. */
export function sanitizeIndicatorTemplates(raw: unknown, custom: readonly Interval[]): IndicatorTemplates {
  if (!isRecord(raw)) return {};
  const out: [string, IndicatorTemplate[]][] = [];
  for (const [key, list] of Object.entries(raw)) {
    if (!Array.isArray(list)) continue;
    const byName = new Map<string, IndicatorTemplate>();
    for (const entry of list) {
      const t = cleanIndicatorTemplate(key, entry, custom);
      if (t) byName.set(t.name, t);
    }
    if (byName.size > 0) out.push([key, [...byName.values()]]);
  }
  return Object.fromEntries(out);
}

/** The spec's settings as a template. */
export function templateOf(spec: IndicatorSpec, name: string): IndicatorTemplate {
  const pine = spec.kind === 'pine';
  return {
    name,
    params: pine ? {} : { ...spec.params },
    ...(pine && { inputs: { ...spec.inputs } }),
    ...(pine && spec.calculation && { calculation: { ...spec.calculation } }),
    ...(spec.style && { style: structuredClone(spec.style) }),
    ...(spec.showOn && { showOn: [...spec.showOn] }),
  };
}

/** The spec with the template's settings in place of its own: what the template does not hold is cleared. */
export function applyTemplate(spec: IndicatorSpec, t: IndicatorTemplate): IndicatorSpec {
  const { showOn: _h, calculation: _c, style: _s, ...rest } = spec;
  void _h;
  void _c;
  void _s;
  return {
    ...rest,
    ...(spec.kind === 'pine'
      ? { inputs: { ...t.inputs }, ...(t.calculation && { calculation: { ...t.calculation } }) }
      : { params: resolvedParams(spec.kind, t.params) }),
    ...(t.showOn && { showOn: [...t.showOn] }),
    ...(t.style && { style: structuredClone(t.style) }),
  };
}

/** JSON with object keys in one order, so two equal settings compare equal however they were built. */
const stable = (v: unknown): string =>
  JSON.stringify(v, (_k, x: unknown) => (isRecord(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x));

/** Whether applying the template would leave the indicator's settings as they are. */
export function matchesTemplate(spec: IndicatorSpec, t: IndicatorTemplate): boolean {
  // A param the spec lacks means what a set saved without it means, so it counts as that value.
  const full = spec.kind === 'pine' ? spec : { ...spec, params: resolvedParams(spec.kind, spec.params) };
  return stable(templateOf(applyTemplate(spec, t), '')) === stable(templateOf(full, ''));
}

/** Whether the indicator is drawn on a chart at `timeframe`: shown, and on all intervals or on a list that holds this one. */
export function indicatorDrawn(spec: Pick<IndicatorSpec, 'visible' | 'showOn'>, timeframe: string | null | undefined): boolean {
  if (!spec.visible) return false;
  return !spec.showOn || (spec.showOn as readonly (string | null | undefined)[]).includes(timeframe);
}

/**
 * The spec after Reset: params and visibility back to the saved default of its kind (else the built-in values); a
 * Pine script's inputs and calculation overrides are cleared and it is shown on all intervals.
 */
export function resetIndicator(spec: IndicatorSpec, saved: IndicatorDefault | null | undefined): IndicatorSpec {
  const { showOn: _h, calculation: _c, style: _s, ...rest } = spec;
  void _h;
  void _c;
  void _s;
  if (spec.kind === 'pine') return { ...rest, inputs: {} };
  const params = startingParams(spec.kind, saved);
  return { ...rest, params, ...(saved?.showOn && { showOn: [...saved.showOn] }), ...(saved?.style && { style: structuredClone(saved.style) }) };
}

const SHORT_NAME: Partial<Record<IndicatorKind, string>> = { sma: 'SMA', ema: 'EMA', bb: 'BB' };

/** The name the settings dialog is titled with: the short name of a built-in kind, or the Pine script's own name as the row shows it. */
export function indicatorShortName(kind: IndicatorKind, pineName: string): string {
  return kind === 'pine' ? pineName : (SHORT_NAME[kind] ?? INDICATOR_META[kind].name);
}
