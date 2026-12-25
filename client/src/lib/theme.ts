import { useSyncExternalStore } from 'react';
import { DEFAULT_THEME_ID, type ThemeId } from '../../../shared/themes.ts';

/**
 * The Vost palette as JS values for the places CSS variables cannot reach (the chart canvases and the code
 * editor). The `classic` values mirror the `:root` tokens in `styles.css`; `theme.test.ts` fails if the two drift
 * apart.
 *
 * The active theme can change while the app runs (`setTheme`), so `theme`, `chartTheme`, `editorTheme` and the
 * candle colours read it at use time. Never keep one of their values in a module-scope constant: read it where
 * it is painted and repaint on `onThemeChange`.
 */
export type ThemeKey =
  | 'bg' | 'bg2' | 'panel' | 'panel2' | 'panel3' | 'border' | 'border2' | 'border3'
  | 'text' | 'muted' | 'muted2' | 'accent' | 'accent2' | 'green' | 'red' | 'amber';
export type ThemeColors = Record<ThemeKey, string>;
/** The chart-canvas colours derived from a palette. */
export interface ChartColors {
  background: string; text: string; grid: string; gridFaint: string; crosshair: string; crosshairFaint: string;
  crosshairLabel: string; scaleBorder: string; refLine: string; exit: string; benchmark: string; highLowLabel: string;
  /** The pane edge and its hover wash, and the text on a high-low label. */
  paneSeparator: string; paneSeparatorHover: string; highLowText: string;
}

const CLASSIC = {
  bg: '#09090b',
  bg2: '#0d0d10',
  panel: '#111114',
  panel2: '#17171b',
  panel3: '#1d1d22',
  border: '#212126',
  border2: '#2f2f36',
  border3: '#3d3d46',
  text: '#e8e8ed',
  muted: '#9b9ba6',
  muted2: '#71717c',
  accent: '#3b82f6',
  accent2: '#60a5fa',
  green: '#22c55e',
  red: '#ef4444',
  amber: '#f59e0b',
} as const;

/**
 * The OpenMarket palette. Each value is a measured token of the reference, `docs/spikes/openmarket-theme/tokens.md`
 * ("Page ground and text" table), flattened to `#rrggbb`; the accent is the one gap in the reference (see the
 * comment on it).
 */
const OPENMARKET = {
  bg: '#0f0f0f', // page ground
  bg2: '#161616', // input wash (3% white) over the ground, flattened
  panel: '#171717', // raised ground
  panel2: '#1f1f1f', // raised wash
  panel3: '#2e2e2e', // strong wash
  border: '#282828', // hairline border
  border2: '#2e2e2e', // control border
  border3: '#4a4a4a', // strong border
  text: '#dbdbdb', // body ink
  muted: '#9a9a9a', // secondary ink
  muted2: '#8a8a8a', // tertiary ink
  // The site sets its accent by script, so the sheets only hold fallbacks: the first, #e0e0e0, is monochrome like
  // the dark appearance's controls (primary button #f2f2f2 on ink #0f0f0f).
  accent: '#e0e0e0',
  accent2: '#f2f2f2',
  green: '#23d18b', // up
  red: '#d9303e', // down
  amber: '#e0af68', // warning
} as const;

/** The fonts a theme paints with on the chart canvases (CSS cannot reach them). */
export interface ThemeFont {
  /** The `font-family` value for chart text. */
  ui: string;
  /** Bundled families to load before the chart text can use them (empty when the theme uses system fonts). */
  faces: string[];
}

const CLASSIC_FONT: ThemeFont = { ui: "Inter, 'Segoe UI', system-ui, sans-serif", faces: [] };
const OPENMARKET_FONT: ThemeFont = { ui: "'Vost Inter', Inter, sans-serif", faces: ['Vost Inter'] };

export { DEFAULT_THEME_ID };

/** Every theme by id: each built-in id of `shared/themes.ts`, plus what `registerTheme` adds. */
const BUILT_IN: Record<ThemeId, ThemeColors> = { classic: CLASSIC, openmarket: OPENMARKET };
const THEMES: Record<string, ThemeColors> = { ...BUILT_IN };
const FONTS: Record<string, ThemeFont> = { [DEFAULT_THEME_ID]: CLASSIC_FONT, openmarket: OPENMARKET_FONT };

/**
 * The OpenMarket chart values, laid over the palette-derived ones. Each names its row in
 * `docs/spikes/openmarket-theme/tokens.md` ("Chart: legend, scales, crosshair", "Bottom area", "Open menu"), or
 * "gap: from the palette" where the reference sets the value by script and the theme's own palette is used.
 */
const OPENMARKET_CHART: Partial<ChartColors> = {
  background: '#121214', // chart ground
  grid: 'rgba(255,255,255,0.07)', // gridline hairline, white at 7%
  scaleBorder: 'rgba(255,255,255,0.07)', // chart edge: 1px chart-cell hairline
  paneSeparator: 'rgba(255,255,255,0.07)', // chart-cell hairline
  paneSeparatorHover: 'rgba(255,255,255,0.05)', // summary hover wash
  crosshair: '#797979', // crosshair
  crosshairLabel: '#3d3d3d', // open menu: tooltip background (the floating-label surface)
  highLowLabel: '#3d3d3d', // open menu: tooltip background
  highLowText: '#f2f2f2', // open menu: tooltip text
  // text (#9a9a9a muted), candle colours (live/danger), gridFaint, crosshairFaint, refLine, exit, benchmark:
  // gap: from the palette
};
/** Chart-colour overrides by theme id, laid over `chartColors(palette)`. */
const CHART_OVERRIDES: Record<string, Partial<ChartColors> | undefined> = { openmarket: OPENMARKET_CHART };

let activeId: string = DEFAULT_THEME_ID;
let active: ThemeColors = CLASSIC;
const listeners = new Set<() => void>();

/** Registers (or replaces) a theme; it becomes selectable with `setTheme`. */
export function registerTheme(id: string, colors: ThemeColors, font: ThemeFont = CLASSIC_FONT, chart?: Partial<ChartColors>): void {
  THEMES[id] = colors;
  FONTS[id] = font;
  CHART_OVERRIDES[id] = chart;
}

/** The chart-canvas font of the active theme. */
export function themeFont(): ThemeFont {
  return FONTS[activeId] ?? CLASSIC_FONT;
}

/** The registered palette of theme `id` (for tests and previews). */
export function themeColors(id: string): ThemeColors | undefined {
  return isThemeId(id) ? THEMES[id] : undefined;
}

/** Whether `id` names a registered theme. */
export function isThemeId(id: unknown): id is string {
  return typeof id === 'string' && Object.prototype.hasOwnProperty.call(THEMES, id);
}

/** The registered theme ids. */
export function themeIds(): string[] {
  return Object.keys(THEMES);
}

/** The id of the active theme. */
export function getTheme(): string {
  return activeId;
}

/** Makes `id` the active theme (an unknown id falls back to classic), sets `data-theme` and tells subscribers. */
export function setTheme(id: string): void {
  activeId = isThemeId(id) ? id : DEFAULT_THEME_ID;
  active = THEMES[activeId];
  if (typeof document !== 'undefined') document.documentElement.setAttribute('data-theme', activeId);
  for (const fn of [...listeners]) fn();
}

/** Calls `fn` after every theme change; returns the unsubscribe. */
export function onThemeChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** The active palette; each key reads the active theme when used. */
export const theme: Readonly<ThemeColors> = Object.defineProperties(
  {} as ThemeColors,
  Object.fromEntries(
    (Object.keys(CLASSIC) as ThemeKey[]).map((k) => [k, { get: () => active[k], enumerable: true }]),
  ),
);

/** `var(--token)` for a theme key: use it in inline styles and SVG so the browser follows the active theme. */
export function themeVar(key: ThemeKey): string {
  return `var(${THEME_CSS_VARS[key]})`;
}

/** CSS custom property behind each theme key (used by the parity test). */
export const THEME_CSS_VARS: Record<ThemeKey, string> = {
  bg: '--bg',
  bg2: '--bg-2',
  panel: '--panel',
  panel2: '--panel-2',
  panel3: '--panel-3',
  border: '--border',
  border2: '--border-2',
  border3: '--border-3',
  text: '--text',
  muted: '--muted',
  muted2: '--muted-2',
  accent: '--accent',
  accent2: '--accent-2',
  green: '--green',
  red: '--red',
  amber: '--amber',
};

/** Candle and equity colours of the active theme. */
export const upColor = (): string => active.green;
export const downColor = (): string => active.red;

/** `#rrggbb` to `rgba(r,g,b,a)`. */
export function rgba(hex: string, alpha: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}

function chartColors(t: ThemeColors, over?: Partial<ChartColors>): ChartColors {
  return {
    background: t.bg,
    text: t.muted,
    grid: 'rgba(255,255,255,0.035)',
    gridFaint: 'rgba(255,255,255,0.03)',
    crosshair: rgba(t.muted, 0.45),
    crosshairFaint: rgba(t.muted, 0.4),
    crosshairLabel: t.border2,
    scaleBorder: t.border,
    refLine: rgba(t.muted, 0.7),
    exit: rgba(t.muted, 0.9),
    benchmark: t.text,
    highLowLabel: '#1e3a8a',
    paneSeparator: '#E0E3EB', // the library defaults, which Classic always painted
    paneSeparatorHover: 'rgba(178, 181, 189, 0.2)',
    highLowText: t.text,
    ...over,
  };
}

/** Colours for the lightweight-charts canvases, derived from the active theme at use time. */
export const chartTheme: Readonly<ChartColors> = Object.defineProperties(
  {} as ChartColors,
  Object.fromEntries(
    Object.keys(chartColors(CLASSIC)).map((k) => [k, { get: () => chartColors(active, CHART_OVERRIDES[activeId])[k as keyof ChartColors], enumerable: true }]),
  ),
);

/** Colours for the Pine code editor, from the active theme at use time. */
export function editorTheme() {
  return { background: active.bg2, gutterText: active.muted2, tooltip: active.panel2, text: active.text };
}

/** The active theme id as React state: a component that paints from `theme` re-renders when it changes. */
export function useActiveTheme(): string {
  return useSyncExternalStore(onThemeChange, getTheme);
}
