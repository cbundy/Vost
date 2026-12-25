import { describe, expect, it } from 'vitest';
import { themeDocsHtml } from './docsTheme.ts';

const PAGE = '<!doctype html>\n<html lang="en">\n<head></head>\n<body><p>&lt;html lang="en"&gt;</p></body>\n</html>\n';

describe('themeDocsHtml', () => {
  it('writes a stored OpenMarket choice on <html>, and nothing else', () => {
    expect(themeDocsHtml(PAGE, { theme: 'openmarket', symbol: 'DEMO' })).toBe(PAGE.replace('<html lang="en">', '<html lang="en" data-theme="openmarket">'));
  });

  it.each([
    ['nothing stored', undefined],
    ['null', null],
    ['a string instead of prefs', 'openmarket'],
    ['prefs without a theme', { symbol: 'DEMO' }],
    ['the default theme', { theme: 'classic' }],
    ['an unknown theme', { theme: 'solarized' }],
    ['markup as the theme', { theme: '"><script>alert(1)</script>' }],
    ['a theme that is not a string', { theme: ['openmarket'] }],
  ])('serves the page as it is for %s', (_label, prefs) => {
    expect(themeDocsHtml(PAGE, prefs)).toBe(PAGE);
  });
});
