import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  BUILT_IN_ENTRIES,
  NEW_PINE_ENTRY,
  sanitizeIndicatorFavorites,
  searchEntries,
  storedEntry,
  tabEntries,
} from './indicatorCatalog';
import { INDICATOR_META } from './indicatorCompute';
import type { StoredIndicator } from './pine/storedIndicators';

const stored: StoredIndicator = {
  scriptId: 'PUB;abc',
  name: 'Supertrend',
  author: 'alice',
  licence: '// MPL 2.0 licence\n// (c) alice',
  fetchedAt: Date.UTC(2026, 10, 3, 12),
  pineVersion: 5,
};

const ids = (list: Array<{ id: string }>) => list.map((e) => e.id);

describe('indicator catalogue', () => {
  it('has one built-in entry per kind the browser adds, with a category, a picture and a date', () => {
    const kinds = ['sma', 'ema', 'bb', 'vwap', 'volume', 'rsi', 'macd', 'order-book-heatmap'];
    expect(BUILT_IN_ENTRIES.map((e) => e.kind)).toEqual(kinds);
    for (const e of BUILT_IN_ENTRIES) {
      expect(['Trend', 'Volume', 'Momentum', 'Order flow']).toContain(e.category);
      expect(e.name).toBe(INDICATOR_META[e.kind].name);
      expect(e.description).toBe(INDICATOR_META[e.kind].description);
      expect(e.maker).toBe('Vost');
      expect(e.added).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(Number.isNaN(Date.parse(e.added))).toBe(false);
      expect(e.preview).toBe(`/indicator-previews/${e.kind}.png`);
      expect(existsSync(fileURLToPath(new URL(`../../public${e.preview}`, import.meta.url))), e.preview).toBe(true);
    }
  });

  it('gives each category the brief names', () => {
    expect(Object.fromEntries(BUILT_IN_ENTRIES.map((e) => [e.kind, e.category]))).toEqual({
      sma: 'Trend',
      ema: 'Trend',
      bb: 'Trend',
      vwap: 'Volume',
      volume: 'Volume',
      rsi: 'Momentum',
      macd: 'Momentum',
      'order-book-heatmap': 'Order flow',
    });
  });

  it('leaves out the options studies, which the Options panel adds', () => {
    const kinds = tabEntries('popular', [], []).map((e) => e.kind);
    expect(kinds).not.toContain('gex-profile');
    expect(kinds).not.toContain('expected-move');
    expect(kinds).not.toContain('greek-exposure');
    expect(kinds).not.toContain('options-heatmap');
    expect(kinds).not.toContain('exposure-history');
    expect(kinds).not.toContain('implied-volatility');
    expect(kinds).not.toContain('risk-reversal-skew');
    expect(kinds).not.toContain('flow-by-strike');
    expect(kinds).not.toContain('net-flow');
    expect(kinds).not.toContain('options-dashboard');
    expect(kinds).not.toContain('odds-cloud');
    expect(kinds).not.toContain('strike-breakdown');
    expect(kinds).not.toContain('strike-matrix');
    expect(kinds).not.toContain('strike-lanes');
    expect(kinds).not.toContain('iv-term-structure');
    expect(kinds).not.toContain('iv-smile');
    expect(kinds).not.toContain('dvol');
    expect(kinds).not.toContain('iv-rank');
    expect(kinds).not.toContain('volatility-surface');
    expect(kinds).not.toContain('spot-exposures');
  });

  it('searches name, category and description, ignoring case; an empty query keeps all', () => {
    expect(ids(searchEntries(BUILT_IN_ENTRIES, 'RsI'))).toEqual(['rsi']);
    expect(ids(searchEntries(BUILT_IN_ENTRIES, 'momentum'))).toEqual(['rsi', 'macd']);
    expect(ids(searchEntries(BUILT_IN_ENTRIES, 'standard deviations'))).toEqual(['bb']);
    expect(ids(searchEntries(BUILT_IN_ENTRIES, '  '))).toEqual(ids([...BUILT_IN_ENTRIES]));
    expect(searchEntries(BUILT_IN_ENTRIES, 'zzz')).toEqual([]);
  });

  it('lists New newest first', () => {
    const added = tabEntries('new', [], []).map((e) => e.added);
    expect(added).toEqual([...added].sort().reverse());
    expect(tabEntries('new', [], [])[0].id).toBe('order-book-heatmap');
    expect(added).toHaveLength(BUILT_IN_ENTRIES.length);
  });

  it('lists a new Pine script and the server indicators under Mine', () => {
    expect(ids(tabEntries('mine', [], []))).toEqual(['pine:new']);
    const mine = tabEntries('mine', [stored], []);
    expect(ids(mine)).toEqual(['pine:new', 'tv:PUB;abc']);
    expect(mine[1]).toMatchObject({ kind: 'pine', name: 'Supertrend', maker: 'alice', added: '2026-11-03', scriptId: 'PUB;abc' });
    expect(mine[1].description).toContain('MPL 2.0 licence');
    expect(storedEntry({ ...stored, licence: null }).description).toContain('No licence text');
    expect(NEW_PINE_ENTRY.kind).toBe('pine');
  });

  it('keeps only starred entries under Favorites', () => {
    expect(tabEntries('favorites', [stored], [])).toEqual([]);
    expect(ids(tabEntries('favorites', [stored], ['tv:PUB;abc', 'rsi']))).toEqual(['rsi', 'tv:PUB;abc']);
    // A starred indicator the server no longer keeps is not listed.
    expect(ids(tabEntries('favorites', [], ['tv:PUB;abc', 'pine:new']))).toEqual(['pine:new']);
  });

  it('drops unknown ids, duplicates and non-strings from saved favorites', () => {
    expect(sanitizeIndicatorFavorites(['rsi', 'nope', 'rsi', 7, null, 'gex-profile', 'pine', 'tv:PUB;abc', 'tv:', 'pine:new'])).toEqual(['rsi', 'tv:PUB;abc', 'pine:new']);
    expect(sanitizeIndicatorFavorites(undefined)).toEqual([]);
    expect(sanitizeIndicatorFavorites('rsi')).toEqual([]);
  });
});
