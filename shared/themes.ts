/** The built-in theme ids, shared by the app and the server (which themes the manual from the stored choice). */
export const THEME_IDS = ['classic', 'openmarket'] as const;
export type ThemeId = (typeof THEME_IDS)[number];
export const DEFAULT_THEME_ID: ThemeId = 'classic';

/**
 * The colour modes laid over the OpenMarket look. `THEME_IDS` above stays only so old saved preferences still read.
 */
export const MODE_IDS = ['dark', 'gray', 'light', 'cream'] as const;
export type ModeId = (typeof MODE_IDS)[number];
export const DEFAULT_MODE_ID: ModeId = 'dark';
export const isModeId = (v: unknown): v is ModeId => typeof v === 'string' && (MODE_IDS as readonly string[]).includes(v);

/** The chart colour palettes: candle, wick, border, volume and trade-marker colours, in every mode. */
export const PALETTE_IDS = ['volt', 'terracotta', 'seoul', 'shanghai', 'classic', 'sourgum', 'carbon', 'quartz'] as const;
export type PaletteId = (typeof PALETTE_IDS)[number];
/**
 * The video's default look: selected in stills 0350 and 0420 of `docs/spikes/openmarket-video`, and the colours of
 * the earliest chart still, 0034.
 */
export const DEFAULT_PALETTE_ID: PaletteId = 'terracotta';
export const isPaletteId = (v: unknown): v is PaletteId => typeof v === 'string' && (PALETTE_IDS as readonly string[]).includes(v);

export const isThemeId = (v: unknown): v is ThemeId => typeof v === 'string' && (THEME_IDS as readonly string[]).includes(v);
