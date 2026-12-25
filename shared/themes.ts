/** The built-in theme ids, shared by the app and the server (which themes the manual from the stored choice). */
export const THEME_IDS = ['classic', 'openmarket'] as const;
export type ThemeId = (typeof THEME_IDS)[number];
export const DEFAULT_THEME_ID: ThemeId = 'classic';

export const isThemeId = (v: unknown): v is ThemeId => typeof v === 'string' && (THEME_IDS as readonly string[]).includes(v);
