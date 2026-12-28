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

export const isThemeId = (v: unknown): v is ThemeId => typeof v === 'string' && (THEME_IDS as readonly string[]).includes(v);
