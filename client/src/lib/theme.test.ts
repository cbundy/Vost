import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { LOOK_IDS, MODE_IDS } from '../../../shared/themes.ts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { THEME_CSS_VARS, chartTheme, downColor, editorTheme, getMode, labelChipFill, modeColors, onThemeChange, rgba, setMode, setPalette, getPalette, theme, borderDownColor, borderUpColor, volumeDownColor, volumeUpColor, wickDownColor, wickUpColor, useAppearance, appearanceKey, getLook, setLook, themeFont, themeVar, upColor, type ThemeColors } from './theme';
import { CHART_PALETTES } from './chartPalettes';
import { DEFAULT_PALETTE_ID, PALETTE_IDS } from '../../../shared/themes.ts';

const css = readFileSync(fileURLToPath(new URL('../styles.css', import.meta.url)), 'utf8');
const rootBlock = /:root\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';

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

/** Read when this file loads, before any test calls a setter: what a page paints before the stored choice is applied. */
const atLoad = { theme: { ...theme }, chart: { ...chartTheme }, editor: editorTheme(), font: themeFont(), chip: labelChipFill(), mode: getMode(), key: appearanceKey() };

describe('before any call', () => {
  it('has the dark palette and the OpenMarket font', () => {
    expect(atLoad.mode).toBe('dark');
    expect(atLoad.key).toBe('dark:terracotta:openmarket');
    expect(atLoad.theme).toEqual(modeColors('dark'));
    expect(atLoad.theme.bg).toBe('#0f0f0f');
    expect(atLoad.chart.background).toBe('#121214');
    expect(atLoad.editor).toEqual({ background: '#161616', gutterText: '#8a8a8a', tooltip: '#1f1f1f', text: '#dbdbdb', dark: true });
    expect(atLoad.font).toEqual({ ui: "'Vost Inter', Inter, sans-serif", faces: ['Vost Inter'] });
    expect(atLoad.chip).toBe('rgba(23,23,27,0.92)');
  });

  it('matches the attributes client/index.html puts on <html>, so the stylesheets paint the same look', () => {
    const html = readFileSync(fileURLToPath(new URL('../../index.html', import.meta.url)), 'utf8');
    expect(html).toMatch(/<html [^>]*data-theme="openmarket" data-mode="dark" data-look="openmarket"/);
  });
});

describe('openmarket theme', () => {
  for (const [key, cssVar] of Object.entries(THEME_CSS_VARS)) {
    it(`${key} equals ${cssVar} in openmarket.css`, () => {
      expect(declared(omBlock, cssVar)?.toLowerCase()).toBe(modeColors('dark')[key as keyof ThemeColors].toLowerCase());
    });
  }

  it('its font strings equal the --font-ui and --mono tokens, and the chart font is the same family list', () => {
    expect(declared(omBlock, '--font-ui')).toBe(themeFont().ui);
    expect(declared(omBlock, '--mono')).toBe("'Vost Roboto Mono', 'Roboto Mono', ui-monospace, monospace");
    expect(themeFont().faces).toEqual(['Vost Inter']);
  });

  it('names the bundled legend face in --font-legend and loads weights 500 and 600 of it', () => {
    expect(declared(omBlock, '--font-legend')).toContain("'Vost Barlow Semi Condensed'");
    const weights = [...omCss.matchAll(/@font-face\s*\{[^}]*font-family:\s*'Vost Barlow Semi Condensed';[^}]*font-weight:\s*(\d+);/g)].map((m) => m[1]);
    expect(weights).toEqual(['500', '600']);
  });

  it('scopes the legend rules to the theme', () => {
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

  it('declares the tokens the stylesheet reads', () => {
    for (const t of ['--on-accent', '--accent-end', '--font-ui']) expect(omBlock).toContain(`${t}:`);
  });
});

describe('chart colours', () => {
  it('dark gives each measured chart value and derives the rest from its palette', () => {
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
    const body = omCss.replace(/@font-face\s*\{[^}]*\}/g, '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/@(media|supports)[^{]*\{/g, '');
    const rules = [...body.matchAll(/([^{}]+)\{[^}]*\}/g)].map((m) => m[1].trim());
    expect(rules.length).toBeGreaterThan(20);
    for (const sel of rules) for (const one of sel.split(/,\s*(?![^(]*\))/)) expect(one.trim().startsWith(":root[data-theme='openmarket']")).toBe(true);
  });

  it('draws the opened dropdown list from the menu tokens, only where the browser can theme it', () => {
    const css = omCss.replace(/\/\*[\s\S]*?\*\//g, '');
    const at = css.indexOf('@supports (appearance: base-select)');
    expect(at).toBeGreaterThan(0);
    const block = css.slice(at);
    // Outside the @supports block nothing changes a select's appearance, so other browsers keep their own.
    expect(css.slice(0, at)).not.toContain('base-select');
    const list = /::picker\(select\):popover-open\s*\{([^}]*)\}/.exec(block)?.[1] ?? '';
    expect(declared(list, 'background')).toBe('var(--menu-bg)');
    expect(declared(list, 'border')).toBe('1px solid var(--floating-border)');
    expect(declared(list, 'border-radius')).toBe('var(--radius)');
    expect(declared(list, 'box-shadow')).toBe('var(--shadow-floating)');
    expect(/option:hover\s*\{([^}]*)\}/.exec(block)?.[1]).toContain('var(--hover)');
  });

  it('draws the dropdown arrow in the muted colour of each mode (an SVG cannot read the property)', () => {
    const arrow = (css: string): string | undefined => /stroke='%23([0-9a-f]{6})'/.exec(css)?.[1];
    expect(`#${arrow(omCss)}`).toBe(declared(omBlock, '--muted'));
    for (const mode of MODE_IDS.filter((m) => m !== 'dark')) {
      const rule = new RegExp(`\\[data-mode='${mode}'\\] select[^{]*\\{([^}]*)\\}`).exec(modesCss)?.[1] ?? '';
      expect(`#${arrow(rule)}`, mode).toBe(modeColors(mode).muted);
    }
  });

  it('keeps in styles.css :root only tokens that no theme block overrides', () => {
    const own = [...rootBlock.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]);
    expect(own).toEqual(['--radius', '--radius-sm']);
    for (const name of own) expect(declared(omBlock, name), name).toBeUndefined();
  });

  it('every shadow read from --shadow-floating in styles.css has a fallback', () => {
    const uses = [...css.matchAll(/box-shadow:\s*var\(--shadow-floating([^;]*);/g)];
    expect(uses.length).toBeGreaterThanOrEqual(15);
    for (const m of uses) expect(m[1].startsWith(',')).toBe(true);
  });
});

describe('theme.ts', () => {
  it('keeps the old palette out of the stylesheet', () => {
    for (const old of ['0b0e14', '0f1320', '11151f', '161b28', '1e2433', '2a3348', '8b94a7', '303a52']) {
      expect(css.toLowerCase()).not.toContain(old);
    }
  });

  it('contrast helper is right (black on white is 21:1)', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 5);
  });

  it('the on-accent ink is readable on the accent', () => {
    expect(contrast(declared(omBlock, '--on-accent')!, modeColors('dark').accent)).toBeGreaterThanOrEqual(3);
  });

  it('gives a var() reference for a key', () => {
    expect(themeVar('accent2')).toBe('var(--accent-2)');
  });
});

describe('switching mode', () => {
  const attrs = new Map<string, string>();
  beforeEach(() => {
    attrs.clear();
    // The suite runs in node: a stand-in document keeps the attribute `setMode` writes.
    vi.stubGlobal('document', { documentElement: { setAttribute: (k: string, v: string) => attrs.set(k, v) } });
  });
  afterEach(() => {
    setMode('dark');
    vi.unstubAllGlobals();
  });

  it('changes what every live value gives, and puts the id on the page', () => {
    const live = () => ({ theme: { ...theme }, chart: { ...chartTheme }, editor: editorTheme(), up: upColor(), down: downColor() });
    const dark = live();
    setMode('cream');
    expect(attrs.get('data-mode')).toBe('cream');
    expect(theme.bg).toBe('#fdf6e3');
    expect(chartTheme.background).toBe('#fdf6e3');
    expect(chartTheme.text).toBe(modeColors('cream').muted);
    expect(editorTheme().background).toBe(modeColors('cream').bg2);
    setMode('dark');
    expect(live()).toEqual(dark);
    expect(attrs.get('data-mode')).toBe('dark');
  });

  it('calls each subscriber once per change until it unsubscribes', () => {
    const a = vi.fn();
    const b = vi.fn();
    const offA = onThemeChange(a);
    const offB = onThemeChange(b);
    setMode('gray');
    expect([a.mock.calls.length, b.mock.calls.length]).toEqual([1, 1]);
    offA();
    setMode('dark');
    expect([a.mock.calls.length, b.mock.calls.length]).toEqual([1, 2]);
    offB();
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
  });
  afterEach(() => {
    setMode('dark');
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

  it('Light and Cream declare a light colour scheme, Dark a dark one, which Gray inherits', () => {
    for (const mode of ['light', 'cream']) expect(modeBlock(mode)).toMatch(/color-scheme:\s*light;/);
    expect(modeBlock('dark')).toMatch(/color-scheme:\s*dark;/);
    expect(modeBlock('gray')).not.toContain('color-scheme');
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
    const read = (): string => renderToString(createElement(() => createElement('i', null, useAppearance())));
    expect(read()).toContain('dark:terracotta:openmarket');
    const listener = vi.fn();
    const off = onThemeChange(listener);
    setMode('gray');
    off();
    expect(listener).toHaveBeenCalledTimes(1);
    expect(attrs.get('data-mode')).toBe('gray');
    expect(getMode()).toBe('gray');
    expect(read()).toMatch(/>gray:terracotta:openmarket</);
  });

  it('falls back to dark for an unknown mode', () => {
    setMode('light');
    setMode('sepia');
    expect(getMode()).toBe('dark');
    expect(attrs.get('data-mode')).toBe('dark');
    expect(theme.bg).toBe('#0f0f0f');
  });

  it('every component that paints from the palette subscribes to the appearance', () => {
    const src = fileURLToPath(new URL('..', import.meta.url));
    const files = (readdirSync(src, { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f) && !/\.test\.|lib\/theme\.ts$/.test(f));
    const using = (hook: string): string[] => files.filter((f) => readFileSync(`${src}/${f}`, 'utf8').includes(`${hook}()`)).map((f) => f.split('/').pop()!).sort();
    expect(using('useAppearance').length).toBe(14);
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


const flatRaw = readFileSync(fileURLToPath(new URL('../themes/flat.css', import.meta.url)), 'utf8');
const flatCss = flatRaw.replace(/\/\*[\s\S]*?\*\//g, '');
/** Every rule of flat.css as its single selectors and its body. */
const flatRules = [...flatCss.replace(/@(?:supports|media)[^{]*\{/g, '').matchAll(/([^{}]+)\{([^}]*)\}/g)].map((m) => ({ selectors: m[1].trim().split(/,\s*(?![^(]*\))/).map((s) => s.trim()), body: m[2] }));
const FLAT = ":root[data-theme='openmarket'][data-look='flat']";
/** The declarations of Flat's token block of a mode. */
const flatBlock = (mode: string): string => flatRules.find((r) => r.selectors.includes(`${FLAT}[data-mode='${mode}']`) && r.body.includes('--flat-frame'))?.body ?? '';
/** What Flat paints in a mode: the mode's block with Flat's own over it. */
const flatToken = (mode: string, name: string): string | undefined => declared(flatBlock(mode), name) ?? declared(modeBlock(mode).replace(/\/\*[\s\S]*?\*\//g, ''), name);
/** A token's colour, following `var()`. */
const flatColor = (mode: string, name: string): string => {
  const value = flatToken(mode, name)!;
  const ref = /^var\((--[\w-]+)\)$/.exec(value)?.[1];
  return ref ? flatColor(mode, ref) : value;
};

describe('Flat look', () => {
  const attrs = new Map<string, string>();
  beforeEach(() => {
    attrs.clear();
    vi.stubGlobal('document', { documentElement: { setAttribute: (k: string, v: string) => attrs.set(k, v) } });
  });
  afterEach(() => {
    setLook('openmarket');
    setMode('dark');
    vi.unstubAllGlobals();
  });

  it('scopes every rule of flat.css to the Flat look, and is imported after the sheets it layers over', () => {
    expect(flatRules.length).toBeGreaterThan(15);
    for (const r of flatRules) for (const one of r.selectors) expect(one.startsWith(FLAT), one).toBe(true);
    const main = readFileSync(fileURLToPath(new URL('../main.tsx', import.meta.url)), 'utf8');
    expect(main.indexOf('themes/flat.css')).toBeGreaterThan(main.indexOf('themes/modes.css'));
  });

  /** Every declaration of `prop` in flat.css, with the rule's selectors. */
  const flatDecls = (prop: RegExp) =>
    flatRules.flatMap((r) => r.body.split(';').flatMap((d) => {
      const m = /^\s*([-\w]+)\s*:\s*([\s\S]*?)\s*$/.exec(d);
      return m && prop.test(m[1]) ? [{ at: r.selectors.join(', '), selectors: r.selectors, value: m[2] }] : [];
    }));

  it('keeps flat.css on one scale: corners, control heights and hover grounds come from the tokens', () => {
    const radii = flatDecls(/^border(-[a-z]+)*-radius$/);
    expect(radii.length).toBeGreaterThan(5);
    for (const d of radii) expect(d.value, d.at).toMatch(/^(var\(--radius(-sm|-lg)?\)|0|50%)$/);

    const heights = flatDecls(/^(min-)?height$/);
    expect(heights.length).toBeGreaterThan(10);
    const allowed = [
      'var(--control-h)',
      'var(--flat-head-h)',
      'var(--flat-row-h)',
      // a tab 2px inside a --control-h strip
      'calc(var(--control-h) - 4px)',
      // a phone's nav button (the connection light beside it)
      '38px',
      // an input that fills its box
      '100%',
    ];
    for (const d of heights) {
      // Icon boxes are not controls: every one Flat sets is 16px.
      if (d.selectors.every((one) => / svg$| > svg$/.test(one))) expect(d.value, d.at).toBe('16px');
      else expect(allowed, `${d.at}: ${d.value}`).toContain(d.value);
    }
    expect(flatDecls(/^--flat-(head|row)-h$/).map((d) => d.value)).toEqual(['28px', '32px']);

    const hovers = flatDecls(/^background(-color)?$/).filter((d) => d.selectors.some((one) => one.includes(':hover')));
    expect(hovers.length).toBeGreaterThan(2);
    for (const d of hovers) expect(d.value, d.at).toBe('var(--hover)');
    expect(flatCss).not.toMatch(/var\(--hover\s*,/);
  });

  for (const mode of MODE_IDS) {
    it(`${mode}: its JS palette equals what the sheets paint`, () => {
      for (const [key, cssVar] of Object.entries(THEME_CSS_VARS)) expect(flatColor(mode, cssVar).toLowerCase(), cssVar).toBe(modeColors(mode, 'flat')[key as keyof ThemeColors]);
      setLook('flat');
      setMode(mode);
      expect({ ...theme }).toEqual(modeColors(mode, 'flat'));
    });

    it(`${mode}: text and muted labels are readable on every ground`, () => {
      for (const ground of ['--bg', '--panel', '--flat-frame', '--flat-card', '--menu-bg']) {
        const bg = flatColor(mode, ground);
        expect(contrast(flatColor(mode, '--text'), bg), ground).toBeGreaterThanOrEqual(4.5);
        expect(contrast(flatColor(mode, '--muted'), bg), ground).toBeGreaterThanOrEqual(3);
        expect(contrast(flatColor(mode, '--muted-2'), bg), ground).toBeGreaterThanOrEqual(3);
      }
    });
  }

  it('leaves the colours of Gray, Light and Cream alone', () => {
    for (const mode of MODE_IDS.filter((m) => m !== 'dark')) {
      expect(modeColors(mode, 'flat')).toEqual(modeColors(mode));
      expect(properties(flatBlock(mode))).toEqual(['--flat-frame', '--flat-card']);
    }
  });

  it('has a darker Dark: every ground, and the chart ground the canvas paints is the sheet\'s', () => {
    for (const key of ['bg', 'bg2', 'panel', 'panel2', 'panel3'] as const) expect(luminance(modeColors('dark', 'flat')[key]), key).toBeLessThan(luminance(modeColors('dark')[key]));
    const before = chartTheme.background;
    setLook('flat');
    expect(chartTheme.background).toBe(flatColor('dark', '--chart-ground'));
    expect(luminance(chartTheme.background)).toBeLessThan(luminance(before));
  });

  it('draws no edge on the chart scales, keeps the pane separators and puts all of it back', () => {
    for (const mode of MODE_IDS) {
      setMode(mode);
      setLook('openmarket');
      const om = { ...chartTheme };
      setLook('flat');
      expect(chartTheme.scaleBorder, mode).toBe('rgba(0,0,0,0)');
      expect(chartTheme.paneSeparator, mode).toBe(om.paneSeparator);
      expect(om.paneSeparator).toBe(om.scaleBorder);
      setLook('openmarket');
      expect({ ...chartTheme }).toEqual(om);
    }
  });

  it('setLook puts the id on the page, tells subscribers and changes the appearance', () => {
    expect(getLook()).toBe('openmarket');
    expect(appearanceKey()).toBe('dark:terracotta:openmarket');
    const heard = vi.fn();
    const off = onThemeChange(heard);
    setLook('flat');
    off();
    expect(heard).toHaveBeenCalledTimes(1);
    expect(attrs.get('data-look')).toBe('flat');
    expect(getLook()).toBe('flat');
    expect(appearanceKey()).toBe('dark:terracotta:flat');
  });

  it.each(['sepia', '', '__proto__'])('falls back to OpenMarket for the unknown look "%s"', (id) => {
    setLook('flat');
    setLook(id);
    expect(getLook()).toBe(LOOK_IDS[0]);
    expect(attrs.get('data-look')).toBe('openmarket');
  });
});
