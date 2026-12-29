import { describe, expect, it } from 'vitest';
import {
  addTemplate,
  deleteTemplate,
  parseLayoutTemplates,
  renameTemplate,
  searchTemplates,
  setFavorite,
  type LayoutTemplate,
} from './layoutTemplates';
import { LAYOUT_VERSION, type LayoutRecord } from './layouts';
import { MAX_LAYOUT_NAME } from './savedLayouts';

const layout: LayoutRecord = {
  version: LAYOUT_VERSION,
  arrangementId: 'single',
  activeChartId: 'chart-1',
  charts: [{ id: 'chart-1', providerId: 'demo', symbol: 'DEMO', timeframe: '1d', bars: 500, indicators: [], btConfig: {}, showTrades: true }],
  sizes: { cols: [1], rows: [1] },
  sync: { symbol: false, interval: false, crosshair: true, time: false, dateRange: false },
};
const tpl = (id: string, name: string): LayoutTemplate => ({ id, name, createdAt: 1, favorite: false, layout });

describe('layout template transforms', () => {
  it('adds a template with a trimmed, capped name and refuses an empty one', () => {
    const none: LayoutTemplate[] = [];
    expect(addTemplate(none, '   ', layout)).toBe(none);
    const [t] = addTemplate(none, `  ${'x'.repeat(MAX_LAYOUT_NAME + 5)}  `, layout, 42);
    expect(t).toMatchObject({ name: 'x'.repeat(MAX_LAYOUT_NAME), createdAt: 42, favorite: false, layout });
    expect(t.id).toBeTruthy();
    expect(addTemplate([t], 'Two', layout).map((x) => x.name)).toEqual([t.name, 'Two']);
  });

  it('renames, favorites and deletes one template, and leaves the list alone for an unknown id or empty name', () => {
    const list = [tpl('a', 'Alpha'), tpl('b', 'Beta')];
    expect(renameTemplate(list, 'a', ' New ').map((t) => t.name)).toEqual(['New', 'Beta']);
    expect(renameTemplate(list, 'a', '  ')).toBe(list);
    expect(renameTemplate(list, 'z', 'New')).toBe(list);
    const fav = setFavorite(list, 'b', true);
    expect(fav.map((t) => t.favorite)).toEqual([false, true]);
    expect(setFavorite(fav, 'b', false).map((t) => t.favorite)).toEqual([false, false]);
    expect(setFavorite(list, 'z', true)).toBe(list);
    expect(deleteTemplate(list, 'a').map((t) => t.id)).toEqual(['b']);
    expect(deleteTemplate(list, 'z')).toBe(list);
  });

  it('searches names in any case', () => {
    const list = [tpl('a', 'Alpha'), tpl('b', 'Beta')];
    expect(searchTemplates(list, ' LPH ').map((t) => t.id)).toEqual(['a']);
    expect(searchTemplates(list, '')).toBe(list);
    expect(searchTemplates(list, 'zzz')).toEqual([]);
  });
});

describe('parsing the stored templates', () => {
  it('gives an empty list for another version or shape', () => {
    for (const raw of [null, 'x', 3, [], {}, { version: 2, templates: [tpl('a', 'A')] }, { version: 1, templates: {} }]) {
      expect(parseLayoutTemplates(raw)).toEqual([]);
    }
  });

  it('drops bad entries, cleans names and takes favorite only when it is true', () => {
    const list = parseLayoutTemplates({
      version: 1,
      templates: [
        null,
        { ...tpl('', 'No id') },
        { ...tpl('a', '  Alpha  '), favorite: 'yes', createdAt: 'then' },
        { ...tpl('a', 'Duplicate') },
        { ...tpl('b', '   ') },
        { ...tpl('c', 'Bad layout'), layout: { ...layout, charts: [] } },
        { ...tpl('d', 'Delta'), favorite: true },
      ],
    });
    expect(list).toEqual([
      { id: 'a', name: 'Alpha', createdAt: 0, favorite: false, layout },
      { id: 'd', name: 'Delta', createdAt: 1, favorite: true, layout },
    ]);
  });
});
