import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { THEME_CSS_VARS, chartTheme, downColor, editorTheme, getTheme, isThemeId, onThemeChange, registerTheme, setTheme, theme, themeVar, upColor, type ThemeColors } from './theme';

const css = readFileSync(fileURLToPath(new URL('../styles.css', import.meta.url)), 'utf8');
const rootBlock = /:root\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';

function token(name: string): string | undefined {
  return new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})\\s*;`).exec(rootBlock)?.[1]?.toLowerCase();
}

function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe('theme.ts', () => {
  it('has a :root block to compare against', () => {
    expect(rootBlock).toContain('--bg:');
  });

  for (const [key, cssVar] of Object.entries(THEME_CSS_VARS)) {
    it(`${key} equals ${cssVar} in styles.css`, () => {
      expect(token(cssVar)).toBe(theme[key as keyof typeof theme].toLowerCase());
    });
  }

  it('keeps the old palette out of the stylesheet', () => {
    for (const old of ['0b0e14', '0f1320', '11151f', '161b28', '1e2433', '2a3348', '8b94a7', '303a52']) {
      expect(css.toLowerCase()).not.toContain(old);
    }
  });

  it('contrast helper is right (black on white is 21:1)', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 5);
  });

  for (const bg of ['bg', 'panel'] as const) {
    it(`body text on ${bg} is at least 4.5:1`, () => {
      expect(contrast(theme.text, theme[bg])).toBeGreaterThanOrEqual(4.5);
    });
    it(`muted labels on ${bg} are at least 3:1`, () => {
      expect(contrast(theme.muted, theme[bg])).toBeGreaterThanOrEqual(3);
      expect(contrast(theme.muted2, theme[bg])).toBeGreaterThanOrEqual(3);
    });
  }
});

describe('switching theme', () => {
  const fixture: ThemeColors = Object.fromEntries(Object.keys(THEME_CSS_VARS).map((k, i) => [k, `#${(i + 1).toString(16).padStart(2, '0')}0000`])) as ThemeColors;
  registerTheme('fixture', fixture);

  // The suite runs in node: a stand-in document keeps the attribute `setTheme` writes.
  const attrs = new Map<string, string>();
  beforeEach(() => {
    attrs.clear();
    vi.stubGlobal('document', { documentElement: { setAttribute: (k: string, v: string) => attrs.set(k, v), getAttribute: (k: string) => attrs.get(k) ?? null } });
  });
  afterEach(() => {
    setTheme('classic');
    vi.unstubAllGlobals();
  });

  it('starts on classic', () => {
    expect(getTheme()).toBe('classic');
    expect(isThemeId('classic')).toBe(true);
    expect(isThemeId('nope')).toBe(false);
  });

  it('changes what every live value gives, and puts the id on the page', () => {
    const classic = { theme: { ...theme }, chart: { ...chartTheme }, editor: editorTheme(), up: upColor(), down: downColor() };
    setTheme('fixture');
    expect(getTheme()).toBe('fixture');
    expect(document.documentElement.getAttribute('data-theme')).toBe('fixture');
    expect(theme.bg).toBe(fixture.bg);
    expect(chartTheme.background).toBe(fixture.bg);
    expect(chartTheme.text).toBe(fixture.muted);
    expect(editorTheme().background).toBe(fixture.bg2);
    expect(upColor()).toBe(fixture.green);
    expect(downColor()).toBe(fixture.red);
    setTheme('classic');
    expect({ theme: { ...theme }, chart: { ...chartTheme }, editor: editorTheme(), up: upColor(), down: downColor() }).toEqual(classic);
    expect(document.documentElement.getAttribute('data-theme')).toBe('classic');
  });

  it('calls each subscriber once per change until it unsubscribes', () => {
    const a = vi.fn();
    const b = vi.fn();
    const offA = onThemeChange(a);
    onThemeChange(b);
    setTheme('fixture');
    expect([a.mock.calls.length, b.mock.calls.length]).toEqual([1, 1]);
    offA();
    setTheme('classic');
    expect([a.mock.calls.length, b.mock.calls.length]).toEqual([1, 2]);
  });

  it('falls back to classic for an unknown id', () => {
    setTheme('fixture');
    setTheme('does-not-exist');
    expect(getTheme()).toBe('classic');
    expect(theme.bg).toBe('#09090b');
    expect(document.documentElement.getAttribute('data-theme')).toBe('classic');
  });

  it('gives a var() reference for a key', () => {
    expect(themeVar('accent2')).toBe('var(--accent-2)');
  });
});
