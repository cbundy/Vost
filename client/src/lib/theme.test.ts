import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { MODE_IDS } from '../../../shared/themes.ts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { THEME_CSS_VARS, chartTheme, downColor, editorTheme, getMode, getTheme, isThemeId, labelChipFill, modeColors, onThemeChange, registerTheme, rgba, setMode, setPalette, getPalette, setTheme, theme, borderDownColor, borderUpColor, volumeDownColor, volumeUpColor, wickDownColor, wickUpColor, useActiveTheme, useAppearance, appearanceKey, themeColors, themeFont, themeIds, themeVar, upColor, type ThemeColors } from './theme';
import { CHART_PALETTES } from './chartPalettes';
import { DEFAULT_PALETTE_ID, PALETTE_IDS } from '../../../shared/themes.ts';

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

  it('names the bundled legend face in --font-legend and loads weights 500 and 600 of it', () => {
    expect(declared(omBlock, '--font-legend')).toContain("'Vost Barlow Semi Condensed'");
    const weights = [...omCss.matchAll(/@font-face\s*\{[^}]*font-family:\s*'Vost Barlow Semi Condensed';[^}]*font-weight:\s*(\d+);/g)].map((m) => m[1]);
    expect(weights).toEqual(['500', '600']);
  });

  it('scopes the legend rules to the theme: Classic styles.css is unchanged by them', () => {
    const idx = omCss.indexOf('Chart legend.');
    expect(idx).toBeGreaterThan(0);
    const rules = [...omCss.slice(idx).matchAll(/^\s*(:root\[data-theme='openmarket'\][^{]*)\{/gm)];
    expect(rules.length).toBeGreaterThan(5);
    for (const sel of omCss.slice(idx).split('{').slice(0, -1).map((x) => x.split('}').pop()!.trim()).filter((x) => x && !x.startsWith('@media') && !x.startsWith('/*') && !x.includes('*/'))) {
      for (const one of sel.split(',')) expect(one.trim().startsWith(":root[data-theme='openmarket']")).toBe(true);
    }
    expect(omCss).toContain('#9a9a9a');
    expect(omCss).toContain('#dbdbdb');
    expect(omCss).toContain('#0f0f0fb3');
    expect(omCss).toMatch(/@media \(max-width: 600px\)[\s\S]*font-size: 9px/);
  });

  it('classic keeps its chart font and loads no bundled face', () => {
    expect(themeFont()).toEqual({ ui: "Inter, 'Segoe UI', system-ui, sans-serif", faces: [] });
  });

  it('declares no @font-face under the family Inter or Roboto Mono, and loads every file from @fontsource', () => {
    const faces = [...omCss.matchAll(/@font-face\s*\{([^}]*)\}/g)].map((m) => m[1]);
    expect(faces.length).toBe(10);
    for (const f of faces) {
      expect(/font-family:\s*'(Vost Inter|Vost Roboto Mono|Vost Barlow Semi Condensed)'/.test(f)).toBe(true);
      const urls = [...f.matchAll(/url\(['"]?([^'")]+)['"]?\)/g)].map((m) => m[1]);
      expect(urls.length).toBe(1);
      expect(urls[0]).toMatch(/^@fontsource\/(inter|roboto-mono|barlow-semi-condensed)\/files\/[\w-]+\.woff2$/);
    }
    expect(omCss).not.toMatch(/font-family:\s*'?(Inter|Roboto Mono)'?\s*;/);
  });

  it('classic :root has the tokens the stylesheet now reads', () => {
    for (const t of ['--on-accent', '--accent-end', '--font-ui']) expect(rootBlock).toContain(`${t}:`);
  });
});

describe('chart colours', () => {
  const attrs = new Map<string, string>();
  beforeEach(() => {
    vi.stubGlobal('document', { documentElement: { setAttribute: (k: string, v: string) => attrs.set(k, v) } });
  });
  afterEach(() => {
    setTheme('classic');
    vi.unstubAllGlobals();
  });

  it('Classic equals its values from before the chart overrides, plus the library pane defaults', () => {
    expect({ ...chartTheme }).toEqual({
      background: '#09090b',
      text: '#9b9ba6',
      grid: 'rgba(255,255,255,0.035)',
      gridFaint: 'rgba(255,255,255,0.03)',
      crosshair: 'rgba(155,155,166,0.45)',
      crosshairFaint: 'rgba(155,155,166,0.4)',
      crosshairLabel: '#2f2f36',
      scaleBorder: '#212126',
      refLine: 'rgba(155,155,166,0.7)',
      exit: 'rgba(155,155,166,0.9)',
      benchmark: '#e8e8ed',
      highLowLabel: '#1e3a8a',
      paneSeparator: '#E0E3EB',
      paneSeparatorHover: 'rgba(178, 181, 189, 0.2)',
      highLowText: '#e8e8ed',
    });
  });

  it('OpenMarket gives each measured chart value and derives the rest from its palette', () => {
    setTheme('openmarket');
    expect({ ...chartTheme }).toEqual({
      background: '#121214',
      text: '#9a9a9a',
      grid: 'rgba(255,255,255,0.07)',
      gridFaint: 'rgba(255,255,255,0.03)',
      crosshair: '#797979',
      crosshairFaint: 'rgba(154,154,154,0.4)',
      crosshairLabel: '#3d3d3d',
      scaleBorder: 'rgba(255,255,255,0.07)',
      refLine: 'rgba(154,154,154,0.7)',
      exit: 'rgba(154,154,154,0.9)',
      benchmark: '#dbdbdb',
      highLowLabel: '#3d3d3d',
      paneSeparator: 'rgba(255,255,255,0.07)',
      paneSeparatorHover: 'rgba(255,255,255,0.05)',
      highLowText: '#f2f2f2',
    });
    expect(upColor()).toBe('#d97755'); // the default palette, Terracotta
    expect(downColor()).toBe('#cecece');
  });

  it('a theme registered with chart overrides gets them; one without gets the palette-derived values', () => {
    const colors: ThemeColors = { ...themeColors('classic')!, bg: '#102030', muted: '#808080' };
    registerTheme('chart-fixture', colors, undefined, { background: '#abcdef', paneSeparator: '#123456' });
    registerTheme('plain-fixture', colors);
    setTheme('chart-fixture');
    expect(chartTheme.background).toBe('#abcdef');
    expect(chartTheme.paneSeparator).toBe('#123456');
    expect(chartTheme.text).toBe('#808080');
    setTheme('plain-fixture');
    expect(chartTheme.background).toBe('#102030');
    expect(chartTheme.paneSeparator).toBe('#E0E3EB');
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
    const body = omCss.replace(/@font-face\s*\{[^}]*\}/g, '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/@media[^{]*\{/g, '');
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
    // The candle colours are the chart palette's: a theme does not change them.
    expect([upColor(), downColor()]).toEqual([classic.up, classic.down]);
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

const modesCss = readFileSync(fileURLToPath(new URL('../themes/modes.css', import.meta.url)), 'utf8');
/** The declarations of a mode's block; dark is the plain block of openmarket.css. */
function modeBlock(mode: string): string {
  if (mode === 'dark') return omBlock;
  return new RegExp(`:root\\[data-theme='openmarket'\\]\\[data-mode='${mode}'\\]\\s*\\{([^}]*)\\}`).exec(modesCss)?.[1] ?? '';
}
const properties = (block: string): string[] => [...block.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]);

describe('colour modes', () => {
  const attrs = new Map<string, string>();
  beforeEach(() => {
    attrs.clear();
    vi.stubGlobal('document', { documentElement: { setAttribute: (k: string, v: string) => attrs.set(k, v) } });
    setTheme('openmarket');
  });
  afterEach(() => {
    setMode('dark');
    setTheme('classic');
    vi.unstubAllGlobals();
  });

  it('the property check sees a missing property', () => {
    const without = omBlock.replace(/--scrim:[^;]+;/, '');
    expect(properties(omBlock).filter((p) => !properties(without).includes(p))).toEqual(['--scrim']);
  });

  for (const mode of MODE_IDS) {
    it(`${mode}: its block defines every custom property the dark block defines`, () => {
      expect(properties(omBlock).length).toBeGreaterThan(60);
      expect(properties(omBlock).filter((p) => !properties(modeBlock(mode)).includes(p))).toEqual([]);
    });

    it(`${mode}: its JS palette equals its CSS block`, () => {
      for (const [key, cssVar] of Object.entries(THEME_CSS_VARS)) {
        expect(declared(modeBlock(mode), cssVar)?.replace(/\s*\/\*.*$/, '').toLowerCase(), cssVar).toBe(modeColors(mode)[key as keyof ThemeColors]);
      }
      setMode(mode);
      expect({ ...theme }).toEqual(modeColors(mode));
      const terracotta = mode === 'dark' || mode === 'gray' ? ['#d97755', '#cecece'] : ['#0b9982', '#f03645'];
      expect([upColor(), downColor(), editorTheme().background]).toEqual([...terracotta, modeColors(mode).bg2]);
    });

    it(`${mode}: body text and muted labels are readable`, () => {
      const t = modeColors(mode);
      for (const bg of [t.bg, t.panel]) {
        expect(contrast(t.text, bg)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(t.muted, bg)).toBeGreaterThanOrEqual(3);
        expect(contrast(t.muted2, bg)).toBeGreaterThanOrEqual(3);
      }
    });
  }

  it('Light and Cream declare a light colour scheme, the dark grounds do not', () => {
    for (const mode of ['light', 'cream']) expect(modeBlock(mode)).toMatch(/color-scheme:\s*light;/);
    for (const mode of ['dark', 'gray']) expect(modeBlock(mode)).not.toContain('color-scheme');
  });

  it('gives every light mode dark grid lines, washes and label boxes, and the dark modes pale ones', () => {
    for (const mode of MODE_IDS) {
      setMode(mode);
      const light = mode === 'light' || mode === 'cream';
      for (const value of [chartTheme.grid, chartTheme.gridFaint]) expect(value.startsWith('rgba(255,255,255'), `${mode} ${value}`).toBe(mode === 'dark');
      expect(editorTheme().dark, mode).toBe(!light);
      expect(labelChipFill(), mode).toBe(light ? rgba(modeColors(mode).bg, 0.92) : 'rgba(23,23,27,0.92)');
    }
  });

  it('setMode sets data-mode, notifies listeners and changes what useAppearance gives', () => {
    const read = (): string => renderToString(createElement(() => createElement('i', null, `${useAppearance()} ${useActiveTheme()}`)));
    expect(read()).toContain('openmarket:dark');
    const listener = vi.fn();
    const off = onThemeChange(listener);
    setMode('gray');
    off();
    expect(listener).toHaveBeenCalledTimes(1);
    expect(attrs.get('data-mode')).toBe('gray');
    expect(getMode()).toBe('gray');
    expect(getTheme()).toBe('openmarket');
    expect(read()).toContain('openmarket:gray');
    expect(read()).toMatch(/openmarket:gray:terracotta openmarket</);
  });

  it('falls back to dark for an unknown mode', () => {
    setMode('light');
    setMode('sepia');
    expect(getMode()).toBe('dark');
    expect(attrs.get('data-mode')).toBe('dark');
    expect(theme.bg).toBe('#0f0f0f');
  });

  it('every component that paints from the palette repaints on a mode change, not only on a look change', () => {
    const src = fileURLToPath(new URL('..', import.meta.url));
    const files = (readdirSync(src, { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f) && !/\.test\.|lib\/theme\.ts$/.test(f));
    const using = (hook: string): string[] => files.filter((f) => readFileSync(`${src}/${f}`, 'utf8').includes(`${hook}()`)).map((f) => f.split('/').pop()!).sort();
    // the look id only chooses a layout
    expect(using('useActiveTheme')).toEqual(['App.tsx', 'ChartRangeBar.tsx', 'TopBar.tsx']);
    expect(using('useAppearance').length).toBe(11);
  });
});

describe('chart palettes', () => {
  const attrs = new Map<string, string>();
  beforeEach(() => {
    attrs.clear();
    vi.stubGlobal('document', { documentElement: { setAttribute: (k: string, v: string) => attrs.set(k, v) } });
  });
  afterEach(() => {
    setPalette(DEFAULT_PALETTE_ID);
    setMode('dark');
    vi.unstubAllGlobals();
  });

  const live = () => ({
    up: upColor(), down: downColor(), wickUp: wickUpColor(), wickDown: wickDownColor(),
    borderUp: borderUpColor(), borderDown: borderDownColor(), volumeUp: volumeUpColor(), volumeDown: volumeDownColor(),
  });
  const HEX = /^#[0-9a-f]{6}$/;
  const RGBA = /^rgba\(\d{1,3},\d{1,3},\d{1,3},0\.\d+\)$/;

  it.each(PALETTE_IDS)('%s has all eight colours in every mode, and the getters return them', (id) => {
    setPalette(id);
    expect(getPalette()).toBe(id);
    for (const mode of MODE_IDS) {
      setMode(mode);
      const c = CHART_PALETTES[id][mode];
      expect(Object.keys(c).sort()).toEqual(['borderDown', 'borderUp', 'down', 'up', 'volumeDown', 'volumeUp', 'wickDown', 'wickUp']);
      for (const k of ['up', 'down', 'wickUp', 'wickDown', 'borderUp', 'borderDown'] as const) expect(c[k], k).toMatch(HEX);
      for (const k of ['volumeUp', 'volumeDown'] as const) expect(c[k], k).toMatch(RGBA);
      expect(live()).toEqual(c);
    }
  });

  it('no two palettes look alike', () => {
    for (const mode of MODE_IDS) expect(new Set(PALETTE_IDS.map((id) => `${CHART_PALETTES[id][mode].up}${CHART_PALETTES[id][mode].down}`)).size, mode).toBe(PALETTE_IDS.length);
  });

  it('setPalette puts the id on the page, tells subscribers and changes the appearance', () => {
    const before = appearanceKey();
    const heard = vi.fn();
    const off = onThemeChange(heard);
    setPalette('volt');
    off();
    expect(attrs.get('data-palette')).toBe('volt');
    expect(heard).toHaveBeenCalledTimes(1);
    expect(appearanceKey()).not.toBe(before);
  });

  it.each(['sepia', '', '__proto__'])('falls back to the default for the unknown id "%s"', (id) => {
    setPalette('volt');
    setPalette(id);
    expect(getPalette()).toBe('terracotta');
    expect(attrs.get('data-palette')).toBe('terracotta');
  });
});

