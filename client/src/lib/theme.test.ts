import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { THEME_CSS_VARS, chartTheme, downColor, editorTheme, getTheme, isThemeId, onThemeChange, registerTheme, setTheme, theme, themeColors, themeFont, themeIds, themeVar, upColor, type ThemeColors } from './theme';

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

const omCss = readFileSync(fileURLToPath(new URL('../themes/openmarket.css', import.meta.url)), 'utf8');
const omBlock = /:root\[data-theme='openmarket'\]\s*\{([^}]*)\}/.exec(omCss)?.[1] ?? '';
const declared = (block: string, name: string): string | undefined => new RegExp(`${name}:\\s*([^;]+);`).exec(block)?.[1].trim();

describe('openmarket theme', () => {
  it('is registered when the module loads', () => {
    expect(isThemeId('openmarket')).toBe(true);
    expect(themeIds()).toEqual(expect.arrayContaining(['classic', 'openmarket']));
  });

  for (const [key, cssVar] of Object.entries(THEME_CSS_VARS)) {
    it(`${key} equals ${cssVar} in openmarket.css`, () => {
      expect(declared(omBlock, cssVar)?.toLowerCase()).toBe(themeColors('openmarket')![key as keyof ThemeColors].toLowerCase());
    });
  }

  it('its font strings equal the --font-ui and --mono tokens, and the chart font is the same family list', () => {
    setTheme('openmarket');
    try {
      expect(declared(omBlock, '--font-ui')).toBe(themeFont().ui);
      expect(declared(omBlock, '--mono')).toBe("'Vost Roboto Mono', 'Roboto Mono', ui-monospace, monospace");
      expect(themeFont().faces).toEqual(['Vost Inter']);
    } finally {
      setTheme('classic');
    }
  });

  it('classic keeps its chart font and loads no bundled face', () => {
    expect(themeFont()).toEqual({ ui: "Inter, 'Segoe UI', system-ui, sans-serif", faces: [] });
  });

  it('declares no @font-face under the family Inter or Roboto Mono, and loads every file from @fontsource', () => {
    const faces = [...omCss.matchAll(/@font-face\s*\{([^}]*)\}/g)].map((m) => m[1]);
    expect(faces.length).toBe(8);
    for (const f of faces) {
      expect(/font-family:\s*'(Vost Inter|Vost Roboto Mono)'/.test(f)).toBe(true);
      const urls = [...f.matchAll(/url\(['"]?([^'")]+)['"]?\)/g)].map((m) => m[1]);
      expect(urls.length).toBe(1);
      expect(urls[0]).toMatch(/^@fontsource\/(inter|roboto-mono)\/files\/[\w-]+\.woff2$/);
    }
    expect(omCss).not.toMatch(/font-family:\s*'?(Inter|Roboto Mono)'?\s*;/);
  });

  it('classic :root has the tokens the stylesheet now reads', () => {
    for (const t of ['--on-accent', '--accent-end', '--font-ui']) expect(rootBlock).toContain(`${t}:`);
  });
});

describe('openmarket controls', () => {
  const raw = JSON.parse(readFileSync(fileURLToPath(new URL('../../../docs/spikes/openmarket-theme/raw/openmarket-tokens.json', import.meta.url)), 'utf8')).appearances.dark as Record<string, string>;
  const norm = (v: string | undefined): string => (v ?? '').toLowerCase().replace(/\s+/g, ' ').replace(/\b0\./g, '.').trim();
  const measured: Record<string, string> = {
    '--floating': '--mode-floating', '--floating-border': '--mode-floating-border', '--shadow-floating': '--mode-floating-shadow', '--shadow-dialog': '--mode-dialog-shadow',
    '--scrim': '--mode-scrim', '--hover': '--mode-hover', '--active': '--mode-active', '--tooltip-bg': '--mode-tooltip-bg', '--tooltip-ink': '--mode-tooltip-ink',
    '--tooltip-title': '--mode-tooltip-title', '--input-bg': '--mode-input-bg', '--input-border': '--mode-input-border', '--input-border-hover': '--mode-input-border-hover',
    '--focus': '--mode-focus', '--primary-bg': '--mode-primary-bg', '--primary-hover': '--mode-primary-hover', '--primary-pressed': '--mode-primary-pressed',
    '--primary-ink': '--mode-primary-ink', '--check-off-border': '--mode-check-off-border', '--tab-rule': '--mode-tab-rule',
  };
  for (const [tok, key] of Object.entries(measured)) {
    it(`${tok} equals ${key} in the measured tokens`, () => {
      expect(norm(declared(omBlock, tok))).toBe(norm(raw[key]));
    });
  }

  it('declares the dialog and control sizes', () => {
    expect(declared(omBlock, '--radius-lg')).toBe('12px');
    expect(declared(omBlock, '--control-h')).toBe('34px');
    expect(declared(omBlock, '--menu-bg')).toBe('#181818');
  });

  it('scopes every rule after @font-face to the OpenMarket theme', () => {
    const body = omCss.replace(/@font-face\s*\{[^}]*\}/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
    const rules = [...body.matchAll(/([^{}]+)\{[^}]*\}/g)].map((m) => m[1].trim());
    expect(rules.length).toBeGreaterThan(20);
    for (const sel of rules) for (const one of sel.split(/,\s*(?![^(]*\))/)) expect(one.trim().startsWith(":root[data-theme='openmarket']")).toBe(true);
  });

  it('classic :root keeps the dialog radius and shadow it had', () => {
    expect(declared(rootBlock, '--radius-lg')).toBe('12px');
    expect(declared(rootBlock, '--shadow-dialog')).toBe('0 24px 64px rgba(0, 0, 0, 0.6)');
  });

  it('every shadow read from --shadow-floating in styles.css has a fallback', () => {
    const uses = [...css.matchAll(/box-shadow:\s*var\(--shadow-floating([^;]*);/g)];
    expect(uses.length).toBeGreaterThanOrEqual(15);
    for (const m of uses) expect(m[1].startsWith(',')).toBe(true);
  });
});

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

  for (const id of ['classic', 'openmarket']) {
    const t = () => themeColors(id)!;
    for (const bg of ['bg', 'panel'] as const) {
      it(`${id}: body text on ${bg} is at least 4.5:1`, () => {
        expect(contrast(t().text, t()[bg])).toBeGreaterThanOrEqual(4.5);
      });
      it(`${id}: muted labels on ${bg} are at least 3:1`, () => {
        expect(contrast(t().muted, t()[bg])).toBeGreaterThanOrEqual(3);
        expect(contrast(t().muted2, t()[bg])).toBeGreaterThanOrEqual(3);
      });
    }
    it(`${id}: the on-accent ink is readable on the accent`, () => {
      const block = id === 'classic' ? rootBlock : omBlock;
      const ink = declared(block, '--on-accent') ?? declared(rootBlock, '--on-accent')!;
      const full = ink === '#fff' ? '#ffffff' : ink;
      expect(contrast(full, t().accent)).toBeGreaterThanOrEqual(3);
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
