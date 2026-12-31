import { useSyncExternalStore } from 'react';
import { DEFAULT_LOOK_ID, DEFAULT_MODE_ID, DEFAULT_PALETTE_ID, isLookId, isModeId, isPaletteId, type LookId, type ModeId, type PaletteId } from '../../../shared/themes.ts';
import { CHART_PALETTES, type PaletteColors } from './chartPalettes.ts';

/**
 * The Vost palette as JS values for the places CSS variables cannot reach (the chart canvases and the code
 * editor). There are two looks (`setLook`), OpenMarket and Flat, each with four colour modes (`setMode`). The palettes
 * mirror the token blocks of `themes/openmarket.css` (dark) and `themes/modes.css` (gray, light, cream), and Flat's
 * those of `themes/flat.css`; `theme.test.ts` fails if they drift apart.
 *
 * The look, the mode and the chart palette can change while the app runs, so `theme`, `chartTheme`, `editorTheme` and the
 * candle and volume colours (of the chart palette, `setPalette`) read it at use time. Never keep one of their values in a module-scope constant: read it where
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

/** `.appearances.gray` of `docs/spikes/openmarket-theme/raw/openmarket-tokens.json`; see `themes/modes.css` for each key. */
const GRAY = {
  bg: '#1a1c21', bg2: '#23252a', panel: '#1f2126', panel2: '#1f2126', panel3: '#282a2f',
  border: '#34373d', border2: '#3a3d44', border3: '#484b52',
  text: '#d8dee9', muted: '#a0a5af', muted2: '#868b96',
  accent: '#d8dee9', accent2: '#ededed', green: '#3fcf8e', red: '#f28b8b', amber: '#e0af68',
} as const;

/** Read from the stills of `docs/spikes/openmarket-video` (not measured); see `themes/modes.css` for each still. */
const LIGHT = {
  bg: '#ffffff', bg2: '#f7f7f7', panel: '#ffffff', panel2: '#ececf0', panel3: '#eaeaea',
  border: '#e3e3e3', border2: '#e2e2e4', border3: '#8d8f8c',
  text: '#161616', muted: '#5f5f62', muted2: '#6d6f72',
  accent: '#17181c', accent2: '#000000', green: '#26a08a', red: '#f23645', amber: '#8a5a00',
} as const;

/** `.appearances.cream` of the measured tokens; see `themes/modes.css` for each key. */
const CREAM = {
  bg: '#fdf6e3', bg2: '#f3eedd', panel: '#fef8ea', panel2: '#fdf6e3', panel3: '#eee8d5',
  border: '#dbdbcc', border2: '#cfc7b2', border3: '#93a1a1',
  text: '#073642', muted: '#526870', muted2: '#5e7277',
  accent: '#073642', accent2: '#073642', green: '#146c36', red: '#b3261e', amber: '#8a5a00',
} as const;

const MODE_THEMES: Record<ModeId, ThemeColors> = { dark: OPENMARKET, gray: GRAY, light: LIGHT, cream: CREAM };

/** Flat's Dark: OpenMarket's with darker grounds; see `themes/flat.css`. Its other modes keep their own colours. */
const FLAT_DARK = { ...OPENMARKET, bg: '#050505', bg2: '#0b0b0b', panel: '#0a0a0a', panel2: '#111111', panel3: '#1c1c1c' } as const;

/** The font the chart canvases paint with (CSS cannot reach them). */
export interface ThemeFont {
  /** The `font-family` value for chart text. */
  ui: string;
  /** Bundled families to load before the chart text can use them. */
  faces: string[];
}

const OPENMARKET_FONT: ThemeFont = { ui: "'Vost Inter', Inter, sans-serif", faces: ['Vost Inter'] };

/** The chart values a mode states itself; `chartColors` derives the others from the mode's palette. */
type ModeChart = Pick<
  ChartColors,
  'background' | 'grid' | 'scaleBorder' | 'paneSeparator' | 'paneSeparatorHover' | 'crosshair' | 'crosshairLabel' | 'highLowLabel' | 'highLowText'
> &
  Partial<ChartColors>;

/**
 * The dark mode's chart values. Each names its row in
 * `docs/spikes/openmarket-theme/tokens.md` ("Chart: legend, scales, crosshair", "Bottom area", "Open menu"), or
 * "gap: from the palette" where the reference sets the value by script and the theme's own palette is used.
 */
const DARK_CHART: ModeChart = {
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
/** Gray: the measured keys of `.appearances.gray`; `gap:` washes are its `--mode-fg-rgb` at the alphas dark uses. */
const GRAY_CHART: ModeChart = {
  background: '#1a1c21', // --mode-ground (still 0812)
  grid: 'rgba(216,222,233,0.07)', // gap: --mode-fg-rgb at 7%
  gridFaint: 'rgba(216,222,233,0.03)', // gap: --mode-fg-rgb at 3%
  scaleBorder: 'rgba(216,222,233,0.07)', // gap: --mode-fg-rgb at 7%
  paneSeparator: 'rgba(216,222,233,0.07)', // gap: --mode-fg-rgb at 7%
  paneSeparatorHover: 'rgba(216,222,233,0.05)', // --legend-summary-hover-bg
  crosshair: '#868b96', // --tc-crosshair (--mode-ink-faint)
  crosshairLabel: '#282a2f', // --mode-tooltip-bg
  highLowLabel: '#282a2f', // --mode-tooltip-bg
  highLowText: '#b2b7c0', // --mode-tooltip-ink
};
/** Light: stills 0400 and 0518. */
const LIGHT_CHART: ModeChart = {
  background: '#ffffff', // still 0518: chart ground
  grid: 'rgba(22,22,22,0.07)', // gap: the ink at 7% (0518 shows no gridline)
  gridFaint: 'rgba(22,22,22,0.04)', // gap: the ink at 4%
  scaleBorder: '#e2e2e4', // still 0518: price scale rule
  paneSeparator: '#e2e2e4', // still 0518: price scale rule
  paneSeparatorHover: 'rgba(22,22,22,0.05)', // gap: the hover wash
  crosshair: '#9d9d9d', // still 0518: dashed crosshair
  crosshairLabel: '#141722', // still 0518: crosshair time label
  highLowLabel: '#141722', // still 0518: crosshair time label
  highLowText: '#ffffff', // still 0518: crosshair time label text
};
/** Cream: the measured keys of `.appearances.cream`. */
const CREAM_CHART: ModeChart = {
  background: '#fdf6e3', // --mode-ground (still 0408)
  grid: 'rgba(7,54,66,0.07)', // gap: --mode-fg-rgb at 7%
  gridFaint: 'rgba(7,54,66,0.04)', // gap: --mode-fg-rgb at 4%
  scaleBorder: 'rgba(7,54,66,0.14)', // --mode-hairline
  paneSeparator: 'rgba(7,54,66,0.14)', // --mode-hairline
  paneSeparatorHover: 'rgba(7,54,66,0.05)', // --legend-summary-hover-bg
  crosshair: '#5e7277', // gap: --tc-crosshair is unset, so --mode-ink-faint as in gray
  crosshairLabel: '#eee8d5', // --mode-tooltip-bg
  highLowLabel: '#eee8d5', // --mode-tooltip-bg
  highLowText: '#526870', // --mode-tooltip-ink
};
const MODE_CHART: Record<ModeId, ModeChart> = { dark: DARK_CHART, gray: GRAY_CHART, light: LIGHT_CHART, cream: CREAM_CHART };

/** A mode's chart values in a look. Flat's frame has no hairlines, so its price and time scales draw no edge. */
function modeChart(look: LookId, mode: ModeId): ModeChart {
  if (look !== 'flat') return MODE_CHART[mode];
  return { ...MODE_CHART[mode], ...(mode === 'dark' ? { background: '#070708' } : {}), scaleBorder: 'rgba(0,0,0,0)' };
}

let activeLook: LookId = DEFAULT_LOOK_ID;
let activeMode: ModeId = DEFAULT_MODE_ID;
let activePalette: PaletteId = DEFAULT_PALETTE_ID;
let active: ThemeColors = MODE_THEMES[DEFAULT_MODE_ID];
const listeners = new Set<() => void>();

/** Points `active` at the palette of the look and mode, then tells subscribers. */
function repaint(): void {
  active = modeColors(activeMode, activeLook);
  for (const fn of [...listeners]) fn();
}

/** The chart-canvas font. */
export function themeFont(): ThemeFont {
  return OPENMARKET_FONT;
}

/** Picks the look (an unknown id falls back to OpenMarket), sets `data-look` and tells subscribers. */
export function setLook(id: string): void {
  activeLook = isLookId(id) ? id : DEFAULT_LOOK_ID;
  if (typeof document !== 'undefined') document.documentElement.setAttribute('data-look', activeLook);
  repaint();
}

export function getLook(): LookId {
  return activeLook;
}

/** Picks the colour mode (an unknown id falls back to dark), sets `data-mode` and tells subscribers. */
export function setMode(id: string): void {
  activeMode = isModeId(id) ? id : DEFAULT_MODE_ID;
  if (typeof document !== 'undefined') document.documentElement.setAttribute('data-mode', activeMode);
  repaint();
}

export function getMode(): ModeId {
  return activeMode;
}

/** Picks the chart palette (an unknown id falls back to the default), sets `data-palette` and tells subscribers. */
export function setPalette(id: string): void {
  activePalette = isPaletteId(id) ? id : DEFAULT_PALETTE_ID;
  if (typeof document !== 'undefined') document.documentElement.setAttribute('data-palette', activePalette);
  repaint();
}

export function getPalette(): PaletteId {
  return activePalette;
}

/** The palette of a colour mode in a look. */
export function modeColors(id: ModeId, look: LookId = DEFAULT_LOOK_ID): ThemeColors {
  return look === 'flat' && id === 'dark' ? FLAT_DARK : MODE_THEMES[id];
}

/** Whether what is painted now has a light ground. */
export function isLightMode(): boolean {
  return activeMode === 'light' || activeMode === 'cream';
}

/** Calls `fn` after every look, mode or chart palette change; returns the unsubscribe. */
export function onThemeChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** The active palette; each key reads the active look and mode when used. */
export const theme: Readonly<ThemeColors> = Object.defineProperties(
  {} as ThemeColors,
  Object.fromEntries(
    (Object.keys(OPENMARKET) as ThemeKey[]).map((k) => [k, { get: () => active[k], enumerable: true }]),
  ),
);

/** `var(--token)` for a theme key: use it in inline styles and SVG so the browser follows the active mode. */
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

/** The box behind a canvas label written in theme ink: near-black on a dark ground, the ground on a light one. */
export const labelChipFill = (): string => (isLightMode() ? rgba(active.bg, 0.92) : 'rgba(23,23,27,0.92)');

/** Candle, volume, equity and trade-marker colours of the chart palette in the active mode. */
const candles = (): PaletteColors => CHART_PALETTES[activePalette][activeMode];
export const upColor = (): string => candles().up;
export const downColor = (): string => candles().down;
export const wickUpColor = (): string => candles().wickUp;
export const wickDownColor = (): string => candles().wickDown;
export const borderUpColor = (): string => candles().borderUp;
export const borderDownColor = (): string => candles().borderDown;
export const volumeUpColor = (): string => candles().volumeUp;
export const volumeDownColor = (): string => candles().volumeDown;

/** `#rrggbb` to `rgba(r,g,b,a)`. */
export function rgba(hex: string, alpha: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}

/** Two `#rrggbb` colours mixed into one: `share` (0..1) of `a`, the rest of `b`. */
export function mix(a: string, b: string, share: number): string {
  const x = parseInt(a.slice(1), 16);
  const y = parseInt(b.slice(1), 16);
  const channel = (shift: number) => Math.round(((x >> shift) & 255) * share + ((y >> shift) & 255) * (1 - share));
  return `#${((channel(16) << 16) | (channel(8) << 8) | channel(0)).toString(16).padStart(6, '0')}`;
}

function chartColors(t: ThemeColors, stated: ModeChart): ChartColors {
  return {
    text: t.muted,
    gridFaint: 'rgba(255,255,255,0.03)',
    crosshairFaint: rgba(t.muted, 0.4),
    refLine: rgba(t.muted, 0.7),
    exit: rgba(t.muted, 0.9),
    benchmark: t.text,
    ...stated,
  };
}

/** Colours for the lightweight-charts canvases, derived from the active mode at use time. */
export const chartTheme: Readonly<ChartColors> = Object.defineProperties(
  {} as ChartColors,
  Object.fromEntries(
    Object.keys(chartColors(OPENMARKET, DARK_CHART)).map((k) => [k, { get: () => chartColors(active, modeChart(activeLook, activeMode))[k as keyof ChartColors], enumerable: true }]),
  ),
);

/** Colours for the Pine code editor, from the active mode at use time. */
export function editorTheme() {
  return { background: active.bg2, gutterText: active.muted2, tooltip: active.panel2, text: active.text, dark: !isLightMode() };
}

/** Names everything a paint reads from here: it differs whenever the mode, the chart palette or the look does. */
export const appearanceKey = (): string => `${activeMode}:${activePalette}:${activeLook}`;

/** `appearanceKey` as React state: a component that paints from here re-renders when it changes. */
export function useAppearance(): string {
  return useSyncExternalStore(onThemeChange, appearanceKey, appearanceKey);
}
