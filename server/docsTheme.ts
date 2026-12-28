/** The manual follows the app's colour mode: its pages are static, so the server writes the stored choice on `<html>`. */
import { DEFAULT_MODE_ID, isModeId } from '../shared/themes.ts';

/**
 * The manual page with the OpenMarket look and the mode of the stored `prefs.v1` (dark when there is none or it is
 * unknown).
 */
export function themeDocsHtml(html: string, prefs: unknown): string {
  const stored = typeof prefs === 'object' && prefs !== null ? (prefs as { mode?: unknown }).mode : undefined;
  const mode = isModeId(stored) ? stored : DEFAULT_MODE_ID;
  return html.replace('<html lang="en">', `<html lang="en" data-theme="openmarket" data-mode="${mode}">`);
}
