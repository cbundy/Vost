import { describe, expect, it } from 'vitest';
import { themeDocsHtml } from './docsTheme.ts';

const PAGE = '<!doctype html>\n<html lang="en">\n<head></head>\n<body><p>&lt;html lang="en"&gt;</p></body>\n</html>\n';
const themed = (mode: string, look = 'openmarket'): string => PAGE.replace('<html lang="en">', `<html lang="en" data-theme="openmarket" data-mode="${mode}" data-look="${look}">`);

describe('themeDocsHtml', () => {
  it.each(['dark', 'gray', 'light', 'cream'])('writes the OpenMarket look and a stored %s mode on <html>, and nothing else', (mode) => {
    expect(themeDocsHtml(PAGE, { mode, symbol: 'DEMO' })).toBe(themed(mode));
  });

  it.each(['openmarket', 'flat'])('writes a stored %s look beside the mode', (look) => {
    expect(themeDocsHtml(PAGE, { look, mode: 'cream' })).toBe(themed('cream', look));
  });

  it.each([
    ['nothing stored', undefined],
    ['an unknown look', { look: 'sepia' }],
    ['markup as the look', { look: '"><script>alert(1)</script>' }],
    ['a look stored as `theme`', { theme: 'flat' }],
    ['null', null],
    ['a string instead of prefs', 'cream'],
    ['prefs without a mode', { symbol: 'DEMO' }],
    ['a stored Classic', { theme: 'classic' }],
    ['a stored OpenMarket', { theme: 'openmarket' }],
    ['an unknown mode', { mode: 'sepia' }],
    ['markup as the mode', { mode: '"><script>alert(1)</script>' }],
    ['a mode that is not a string', { mode: ['cream'] }],
  ])('writes Dark for %s', (_label, prefs) => {
    expect(themeDocsHtml(PAGE, prefs)).toBe(themed('dark'));
  });
});
