/** The manual follows the app's theme: its pages are static, so the server writes the stored choice on `<html>`. */
import { DEFAULT_THEME_ID, isThemeId } from '../shared/themes.ts';

/**
 * The manual page with `data-theme` for the theme of the stored `prefs.v1`. Without a known theme other than the
 * default, the page comes back as it is (its plain stylesheet is the default look).
 */
export function themeDocsHtml(html: string, prefs: unknown): string {
  const theme = typeof prefs === 'object' && prefs !== null ? (prefs as { theme?: unknown }).theme : undefined;
  if (!isThemeId(theme) || theme === DEFAULT_THEME_ID) return html;
  return html.replace('<html lang="en">', `<html lang="en" data-theme="${theme}">`);
}
