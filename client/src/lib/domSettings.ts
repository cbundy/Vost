/** The DOM ladder's saved choices: which columns and marks show, its colour theme, and each market's grouping. */
import { GROUPINGS, type Grouping } from './domLadder';

export type DomColumnId = 'cob' | 'svp' | 'delta' | 'ps' | 'prints';

/** The ladder's columns, left to right, with the share of the width each takes. COB is always shown. */
export const DOM_COLUMNS: ReadonlyArray<{ id: DomColumnId; label: string; weight: number }> = [
  { id: 'cob', label: 'COB', weight: 2.4 },
  { id: 'svp', label: 'SVP', weight: 1 },
  { id: 'delta', label: 'DELTA', weight: 1 },
  { id: 'ps', label: 'P/S', weight: 1 },
  { id: 'prints', label: 'PRINTS', weight: 1 },
];

export type DomThemeId = 'candles' | 'classic' | 'sunset' | 'ocean' | 'storm';

/** `colors` is [bid and buy, ask and sell]; null takes the chart's up and down candle colours. */
export const DOM_THEMES: ReadonlyArray<{ id: DomThemeId; name: string; colors: readonly [string, string] | null }> = [
  { id: 'candles', name: 'Chart candles', colors: null },
  { id: 'classic', name: 'Classic', colors: ['#16a34a', '#ef4444'] },
  { id: 'sunset', name: 'Sunset', colors: ['#f59e0b', '#ec4899'] },
  { id: 'ocean', name: 'Ocean', colors: ['#22c9de', '#4668e8'] },
  { id: 'storm', name: 'Storm', colors: ['#facc15', '#38bdf8'] },
];

export interface DomSettings {
  svp: boolean;
  delta: boolean;
  ps: boolean;
  prints: boolean;
  depthCurves: boolean;
  edgeSlivers: boolean;
  ghost: boolean;
  imbalance: boolean;
  bigBoxes: boolean;
  theme: DomThemeId;
}

export const DEFAULT_DOM_SETTINGS: Readonly<DomSettings> = {
  svp: true,
  delta: true,
  ps: true,
  prints: true,
  depthCurves: true,
  edgeSlivers: true,
  ghost: true,
  imbalance: false,
  bigBoxes: false,
  theme: 'candles',
};

export function sanitizeDomSettings(value: unknown): DomSettings {
  const stored = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>;
  const out: DomSettings = { ...DEFAULT_DOM_SETTINGS };
  for (const key of Object.keys(out) as Array<keyof DomSettings>) {
    if (key !== 'theme' && typeof stored[key] === 'boolean') out[key] = stored[key];
  }
  if (DOM_THEMES.some((t) => t.id === stored.theme)) out.theme = stored.theme as DomThemeId;
  return out;
}

/** Most markets a grouping is remembered for; the ones chosen longest ago are dropped. */
export const MAX_DOM_GROUPINGS = 200;

/** Grouping per market (`provider:symbol`), as a multiple of its tick. */
export type DomGroupings = Record<string, Grouping>;

export function sanitizeDomGroupings(value: unknown): DomGroupings {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {};
  const kept = Object.entries(value).filter(([key, g]) => key.indexOf(':') > 0 && (GROUPINGS as readonly unknown[]).includes(g));
  return Object.fromEntries(kept.slice(-MAX_DOM_GROUPINGS)) as DomGroupings;
}

/** `groupings` with one market's choice, moved to the newest end. */
export function withDomGrouping(groupings: DomGroupings, market: string, grouping: Grouping): DomGroupings {
  const { [market]: _old, ...rest } = groupings;
  return sanitizeDomGroupings({ ...rest, [market]: grouping });
}
