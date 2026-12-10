import { useSyncExternalStore } from 'react';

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

export const DEFAULT_THEME_ID = 'classic';

/** Every theme by id. */
const THEMES: Record<string, ThemeColors> = { [DEFAULT_THEME_ID]: CLASSIC };

let activeId = DEFAULT_THEME_ID;
let active: ThemeColors = CLASSIC;
const listeners = new Set<() => void>();

/** Registers (or replaces) a theme; it becomes selectable with `setTheme`. */
export function registerTheme(id: string, colors: ThemeColors): void {
  THEMES[id] = colors;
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

function chartColors(t: ThemeColors): ChartColors {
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
  };
}

/** Colours for the lightweight-charts canvases, derived from the active theme at use time. */
export const chartTheme: Readonly<ChartColors> = Object.defineProperties(
  {} as ChartColors,
  Object.fromEntries(
    Object.keys(chartColors(CLASSIC)).map((k) => [k, { get: () => chartColors(active)[k as keyof ChartColors], enumerable: true }]),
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
