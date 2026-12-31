/** The manual follows the app's look and colour mode: its pages are static, so the server writes the stored choice on `<html>`. */
import { DEFAULT_LOOK_ID, DEFAULT_MODE_ID, isLookId, isModeId } from '../shared/themes.ts';

/**
 * The manual page with the look and the mode of the stored `prefs.v1` (OpenMarket and Dark when there is none or it is
 * unknown).
 */
export function themeDocsHtml(html: string, prefs: unknown): string {
  const stored = typeof prefs === 'object' && prefs !== null ? (prefs as { look?: unknown; mode?: unknown }) : {};
  const look = isLookId(stored.look) ? stored.look : DEFAULT_LOOK_ID;
  const mode = isModeId(stored.mode) ? stored.mode : DEFAULT_MODE_ID;
  return html.replace('<html lang="en">', `<html lang="en" data-theme="openmarket" data-mode="${mode}" data-look="${look}">`);
}
