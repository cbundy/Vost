import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { afterEachCleanup, chartOf, seedRaw, storedRaw, stored, stubStorage, track } from './stateTestKit';
import { layoutSnapshot } from './store';

afterEach(afterEachCleanup);

const base = { providerId: 'demo', symbol: 'DEMO', timeframe: '1d', bars: 500 };

async function fresh() {
  vi.resetModules();
  vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));
  const { useStore } = await import('./store');
  track(useStore);
  useStore.getState().init();
  return useStore;
}

describe('layout templates in the app store', () => {
  beforeEach(() => {
    stubStorage();
    seedRaw('prefs.v1', JSON.stringify(base));
  });

  it('init with no templates document writes none, and a bad document loads as empty and is left alone', async () => {
    const first = await fresh();
    first.getState().flushPersist();
    expect(first.getState().layoutTemplates).toEqual([]);
    expect(storedRaw('layoutTemplates.v1')).toBeNull();

    seedRaw('layoutTemplates.v1', '{oops');
    const app = await fresh();
    app.getState().flushPersist();
    expect(app.getState().layoutTemplates).toEqual([]);
    expect(storedRaw('layoutTemplates.v1')).toBe('{oops');
  });

  it('saveAsTemplate stores the current layout without touching the saved layouts; an empty name stores nothing', async () => {
    const app = await fresh();
    app.getState().setArrangement('stacks-1-2');
    app.getState().flushPersist();
    const savedBefore = storedRaw('savedLayouts.v1');

    expect(app.getState().saveAsTemplate('  ')).toBe(false);
    expect(storedRaw('layoutTemplates.v1')).toBeNull();
    expect(app.getState().saveAsTemplate('Pair')).toBe(true);

    const doc = stored('layoutTemplates.v1');
    expect(doc.version).toBe(1);
    expect(doc.templates).toMatchObject([{ name: 'Pair', favorite: false }]);
    expect(doc.templates[0].layout).toEqual(layoutSnapshot(app.getState()));
    // a layout record and nothing else: no drawings
    expect(Object.keys(doc.templates[0].layout).sort()).toEqual(['activeChartId', 'arrangementId', 'charts', 'sizes', 'sync', 'version']);
    expect(storedRaw('savedLayouts.v1')).toBe(savedBefore);
  });

  it('useTemplate opens the template as a new current layout named after it, leaving the others as they were', async () => {
    const app = await fresh();
    app.getState().setArrangement('stacks-1-2');
    chartOf(app).getState().setTimeframe('1h');
    app.getState().saveAsTemplate('Pair');
    const template = app.getState().layoutTemplates[0];

    app.getState().createLayout('Other');
    app.getState().flushPersist();
    const others = stored('savedLayouts.v1').layouts;

    expect(app.getState().useTemplate('nope')).toBe(false);
    expect(app.getState().useTemplate(template.id)).toBe(true);

    const saved = stored('savedLayouts.v1');
    expect(saved.layouts).toHaveLength(others.length + 1);
    expect(saved.layouts.slice(0, -1)).toEqual(others);
    const made = saved.layouts.at(-1);
    expect(made.name).toBe('Pair');
    expect(saved.currentId).toBe(made.id);
    expect(made.layout).toEqual(template.layout);
    expect(layoutSnapshot(app.getState())).toEqual(template.layout);
    expect(app.getState().layoutDirty).toBe(false);
  });

  it('useTemplate writes a pending autosave into the layout being left', async () => {
    const app = await fresh();
    app.getState().saveAsTemplate('Day');
    const leftId = app.getState().savedLayouts.currentId;
    chartOf(app).getState().setTimeframe('4h');

    app.getState().useTemplate(app.getState().layoutTemplates[0].id);

    const left = stored('savedLayouts.v1').layouts.find((l: { id: string }) => l.id === leftId);
    expect(left.layout.charts[0].timeframe).toBe('4h');
    expect(chartOf(app).getState().timeframe).toBe('1d');
  });

  it('rename, favorite and delete are stored, and a reload brings the templates back', async () => {
    const app = await fresh();
    app.getState().saveAsTemplate('One');
    app.getState().saveAsTemplate('Two');
    const [one, two] = app.getState().layoutTemplates;
    app.getState().renameTemplate(one.id, 'First');
    app.getState().setTemplateFavorite(one.id, true);
    app.getState().deleteTemplate(two.id);

    const again = await fresh();
    expect(again.getState().layoutTemplates).toMatchObject([{ id: one.id, name: 'First', favorite: true }]);
  });

  it('indicators of a stored template are read as the charts read them', async () => {
    const first = await fresh();
    first.getState().saveAsTemplate('Old');
    const doc = stored('layoutTemplates.v1');
    doc.templates[0].layout.charts[0].indicators = [{ id: 'a', kind: 'ema', params: { length: 20 }, color: '#111111', visible: true, hideOn: ['minutes'] }];
    seedRaw('layoutTemplates.v1', JSON.stringify(doc));

    const app = await fresh();
    const read = app.getState().layoutTemplates[0].layout.charts[0].indicators[0] as { showOn?: string[]; hideOn?: string[] };
    expect(read.hideOn).toBeUndefined();
    expect(read.showOn).toContain('1d');
    app.getState().useTemplate(app.getState().layoutTemplates[0].id);
    expect(app.getState().layoutDirty).toBe(false);
  });
});

describe('layout templates changed elsewhere', () => {
  it('are read again', async () => {
    stubStorage();
    seedRaw('prefs.v1', JSON.stringify(base));
    vi.resetModules();
    vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));
    const storage = await import('../lib/storage');
    const listeners = new Map<string, (ev: { data: string }) => void>();
    class FakeEvents {
      readyState = 1;
      addEventListener(type: string, fn: (ev: { data: string }) => void) {
        listeners.set(type, fn);
      }
      close() {}
    }
    let remote: unknown = null;
    storage.setEventSourceForTest(FakeEvents as unknown as typeof EventSource);
    storage.setStorageTransportForTest(async (url, init) => {
      if (init.method !== 'GET') return { status: 204, json: async () => null };
      if (url.endsWith('/layoutTemplates.v1')) return remote ? { status: 200, json: async () => remote } : { status: 404, json: async () => null };
      if (url === '/api/settings') return { status: 200, json: async () => ({ values: { 'prefs.v1': base } }) };
      return { status: 404, json: async () => null };
    });
    await storage.hydrate();
    const { useStore } = await import('./store');
    track(useStore);
    useStore.getState().init();
    await vi.waitFor(() => expect(listeners.has('changed')).toBe(true));
    expect(useStore.getState().layoutTemplates).toEqual([]);

    remote = { version: 1, templates: [{ id: 't', name: 'Elsewhere', createdAt: 1, favorite: false, layout: layoutSnapshot(useStore.getState()) }] };
    listeners.get('changed')!({ data: JSON.stringify({ name: 'layoutTemplates.v1', writer: 'another-tab' }) });
    await vi.waitFor(() => expect(useStore.getState().layoutTemplates.map((t) => t.name)).toEqual(['Elsewhere']));
  });
});
