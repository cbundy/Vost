import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import * as lwc from 'lightweight-charts';
import ts from 'typescript';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createWebglChart } from '../engine/webgl';
import { CHART_ENGINE_LOADERS, ChartEngineUnavailableError, chartEngine, createChart, createSeriesMarkers, engineForPath, loadChartEngine, type ChartEngine, type ChartEngineId } from './chartEngine';

const IDS: ChartEngineId[] = ['lwc', 'webgl', 'vela', 'ferrochart', 'alphacharts', 'tradecanvas', 'tapedelta'];

/** An engine that records what is asked of it. */
function fakeEngine() {
  const chart = {} as lwc.IChartApi;
  const markers = {} as lwc.ISeriesMarkersPluginApi<lwc.Time>;
  const makeChart = vi.fn(() => chart);
  const makeMarkers = vi.fn(() => markers);
  const engine: ChartEngine = { createChart: makeChart, createSeriesMarkers: makeMarkers as never };
  return { engine, chart, markers, makeChart, makeMarkers };
}

/** A page whose canvases give a WebGL context, or none. */
function stubBrowser(webgl: boolean) {
  const gl = { getExtension: () => null };
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => (webgl ? gl : null) }) });
}

/** A browser with a WebGPU adapter and a WebGL2 context, or without either. */
function stubFerroBrowser({ webgpu, webgl2 }: { webgpu: boolean; webgl2: boolean }) {
  const loseContext = vi.fn();
  const gl = { getExtension: () => ({ loseContext }) };
  vi.stubGlobal('navigator', webgpu ? { gpu: { requestAdapter: () => Promise.resolve({}) } } : { gpu: { requestAdapter: () => Promise.resolve(null) } });
  vi.stubGlobal('document', { createElement: () => ({ getContext: (type: string) => (webgl2 && type === 'webgl2' ? gl : null) }) });
  return { loseContext };
}

/** A browser whose canvases give the contexts named, and no other. */
function stubAlphaBrowser(contexts: string[]) {
  const loseContext = vi.fn();
  const gl = { getExtension: () => ({ loseContext }) };
  vi.stubGlobal('document', { createElement: () => ({ getContext: (type: string) => (contexts.includes(type) ? gl : null) }) });
  return { loseContext };
}

/** Makes a chart and a marker set through the switch and checks that `fake` made both. */
function expectMadeBy(fake: ReturnType<typeof fakeEngine>) {
  const el = {} as HTMLElement;
  const options = { autoSize: true };
  const series = {} as lwc.ISeriesApi<'Line'>;
  expect(createChart(el, options)).toBe(fake.chart);
  expect(createSeriesMarkers(series, [])).toBe(fake.markers);
  expect(fake.makeChart).toHaveBeenLastCalledWith(el, options);
  expect(fake.makeMarkers).toHaveBeenLastCalledWith(series, []);
}

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  await loadChartEngine('lwc');
});

describe('engineForPath', () => {
  it('picks the engine from the page address, with or without the trailing slash', () => {
    const pages: [string, ChartEngineId][] = [
      ['/webgl', 'webgl'],
      ['/webgl2', 'vela'],
      ['/webgl3', 'ferrochart'],
      ['/webgl4', 'alphacharts'],
      ['/webgl5', 'tradecanvas'],
      ['/webgl6', 'tapedelta'],
      ['/webgl7', 'lwc'],
    ];
    expect(engineForPath('/')).toBe('lwc');
    for (const [page, id] of pages) expect([page, engineForPath(page), engineForPath(`${page}/`)]).toEqual([page, id, id]);
  });
  it('gives any other address lightweight-charts', () => {
    for (const p of ['/webgl8', '/WebGL3', '/webgl3/x', '/webgl3//', '/strategy-maker', '']) expect([p, engineForPath(p)]).toEqual([p, 'lwc']);
  });
});

describe('the chosen engine', () => {
  it('is lightweight-charts until one is loaded', () => {
    expect(chartEngine()).toBe('lwc');
  });
  it('is lightweight-charts for every id but webgl, vela, ferrochart, alphacharts, tradecanvas and tapedelta', async () => {
    expect(Object.keys(CHART_ENGINE_LOADERS)).toEqual(IDS);
    const own: ChartEngineId[] = ['webgl', 'vela', 'ferrochart', 'alphacharts', 'tradecanvas', 'tapedelta'];
    for (const id of IDS.filter((i) => !own.includes(i))) {
      const loaded = await CHART_ENGINE_LOADERS[id]();
      expect(loaded.createChart).toBe(lwc.createChart);
      expect(loaded.createSeriesMarkers).toBe(lwc.createSeriesMarkers);
    }
  });
  it("is our own engine for webgl, with the library's markers", async () => {
    stubBrowser(true);
    const loaded = await CHART_ENGINE_LOADERS.webgl();
    expect(loaded.createChart).toBe(createWebglChart);
    expect(loaded.createSeriesMarkers).toBe(lwc.createSeriesMarkers);
  });
  it("is Vela under the overlay for vela, with the library's markers", async () => {
    // A plain engine in its place would lack what the overlay gives, so the Vela folder's own export is watched.
    const folder = await import('../engine/vela');
    const made = fakeEngine().engine;
    const velaEngine = vi.spyOn(folder, 'velaEngine').mockReturnValue(made);
    expect(await CHART_ENGINE_LOADERS.vela()).toBe(made);
    expect(velaEngine).toHaveBeenCalledExactlyOnceWith(lwc.createSeriesMarkers);
  });
  it("is TapeDelta for tapedelta, with the library's markers", async () => {
    stubBrowser(true);
    const folder = await import('../engine/tapedelta');
    const made = fakeEngine().engine;
    const tapeDeltaEngine = vi.spyOn(folder, 'tapeDeltaEngine').mockReturnValue(made);
    expect(await CHART_ENGINE_LOADERS.tapedelta()).toBe(made);
    expect(tapeDeltaEngine).toHaveBeenCalledExactlyOnceWith(lwc.createSeriesMarkers);
  });
  it('says so when the browser gives tapedelta no WebGL2 context', async () => {
    stubBrowser(false);
    const refused = loadChartEngine('tapedelta');
    await expect(refused).rejects.toBeInstanceOf(ChartEngineUnavailableError);
    // What the screen in the app's place says.
    await expect(refused).rejects.toMatchObject({ page: '/webgl6', engine: 'TapeDelta', needs: 'WebGL2' });
    expect(chartEngine()).toBe('lwc');
  });
  it.each([
    { has: 'WebGPU', webgpu: true, webgl2: false },
    { has: 'WebGL2', webgpu: false, webgl2: true },
  ])("is FerroChart under the overlay for ferrochart in a browser with $has, with the library's markers", async (browser) => {
    const { loseContext } = stubFerroBrowser(browser);
    const folder = await import('../engine/ferrochart');
    const made = fakeEngine().engine;
    const ferroEngine = vi.spyOn(folder, 'ferroEngine').mockReturnValue(made);
    expect(await CHART_ENGINE_LOADERS.ferrochart()).toBe(made);
    expect(ferroEngine).toHaveBeenCalledExactlyOnceWith(lwc.createSeriesMarkers);
    // The context asked for to find out is given back.
    expect(loseContext).toHaveBeenCalledTimes(browser.webgpu ? 0 : 1);
  });
  it('says so when the browser gives ferrochart neither WebGPU nor WebGL2', async () => {
    stubFerroBrowser({ webgpu: false, webgl2: false });
    const refused = loadChartEngine('ferrochart');
    await expect(refused).rejects.toBeInstanceOf(ChartEngineUnavailableError);
    // What the screen in the app's place says.
    await expect(refused).rejects.toMatchObject({ page: '/webgl3', engine: 'FerroChart', needs: 'WebGPU or WebGL2' });
    expect(chartEngine()).toBe('lwc');
  });
  it.each([
    { has: 'WebGL2', contexts: ['webgl2'], lost: 1 },
    { has: 'WebGL 1 only', contexts: ['webgl'], lost: 1 },
    { has: 'a 2D canvas only', contexts: ['2d'], lost: 0 },
  ])("is alphacharts under the overlay for alphacharts in a browser with $has, with the library's markers", async ({ contexts, lost }) => {
    const { loseContext } = stubAlphaBrowser(contexts);
    const folder = await import('../engine/alphacharts');
    const made = fakeEngine().engine;
    const alphaEngine = vi.spyOn(folder, 'alphaEngine').mockReturnValue(made);
    expect(await CHART_ENGINE_LOADERS.alphacharts()).toBe(made);
    expect(alphaEngine).toHaveBeenCalledExactlyOnceWith(lwc.createSeriesMarkers);
    // A WebGL context asked for to find out is given back.
    expect(loseContext).toHaveBeenCalledTimes(lost);
  });
  it('says so when the browser gives alphacharts neither WebGL nor a 2D canvas', async () => {
    stubAlphaBrowser([]);
    const refused = loadChartEngine('alphacharts');
    await expect(refused).rejects.toBeInstanceOf(ChartEngineUnavailableError);
    // What the screen in the app's place says.
    await expect(refused).rejects.toMatchObject({ page: '/webgl4', engine: 'alphacharts', needs: 'WebGL or a 2D canvas' });
    expect(chartEngine()).toBe('lwc');
  });
  it.each([
    { has: 'a 2D canvas and WebGL2', contexts: ['2d', 'webgl2'] },
    { has: 'a 2D canvas only', contexts: ['2d'] },
  ])("is TradeCanvas under the overlay for tradecanvas in a browser with $has, with the library's markers", async ({ contexts }) => {
    stubAlphaBrowser(contexts);
    const folder = await import('../engine/tradecanvas');
    const made = fakeEngine().engine;
    const tradeEngine = vi.spyOn(folder, 'tradeEngine').mockReturnValue(made);
    expect(await CHART_ENGINE_LOADERS.tradecanvas()).toBe(made);
    expect(tradeEngine).toHaveBeenCalledExactlyOnceWith(lwc.createSeriesMarkers);
  });
  // Its WebGL renderer draws the bars and volume alone: all else needs a 2D canvas.
  it.each([
    { has: 'no canvas context', contexts: [] },
    { has: 'WebGL2 only', contexts: ['webgl2'] },
  ])('says so when the browser gives tradecanvas $has', async ({ contexts }) => {
    stubAlphaBrowser(contexts);
    const refused = loadChartEngine('tradecanvas');
    await expect(refused).rejects.toBeInstanceOf(ChartEngineUnavailableError);
    // What the screen in the app's place says.
    await expect(refused).rejects.toMatchObject({ page: '/webgl5', engine: 'TradeCanvas', needs: 'a 2D canvas' });
    expect(chartEngine()).toBe('lwc');
  });
  it('says so when the browser gives webgl no context', async () => {
    stubBrowser(false);
    const refused = loadChartEngine('webgl');
    await expect(refused).rejects.toBeInstanceOf(ChartEngineUnavailableError);
    await expect(refused).rejects.toMatchObject({ page: '/webgl', needs: 'WebGL' });
    expect(chartEngine()).toBe('lwc');
  });
  it('makes the charts and the markers once loaded', async () => {
    for (const id of IDS) {
      const fake = fakeEngine();
      vi.spyOn(CHART_ENGINE_LOADERS, id).mockResolvedValue(fake.engine);
      await loadChartEngine(id);
      expect(chartEngine()).toBe(id);
      expectMadeBy(fake);
    }
  });
  it('stays as it was when a load fails', async () => {
    const before = fakeEngine();
    vi.spyOn(CHART_ENGINE_LOADERS, 'vela').mockResolvedValue(before.engine);
    await loadChartEngine('vela');
    vi.spyOn(CHART_ENGINE_LOADERS, 'ferrochart').mockRejectedValue(new Error('chunk not found'));
    await expect(loadChartEngine('ferrochart')).rejects.toThrow('chunk not found');
    expect(chartEngine()).toBe('vela');
    expectMadeBy(before);
  });
});

const CLIENT_SRC = path.resolve(import.meta.dirname, '..');
const SWITCH = path.join(CLIENT_SRC, 'lib', 'chartEngine.ts');
/** Plain constants every engine shares, so they may come straight from the library. */
const ENUMS = new Set(['ColorType', 'LineStyle', 'LineType', 'CrosshairMode', 'PriceScaleMode', 'MismatchDirection']);

/** What a source file takes from lightweight-charts at run time without the switch, enums aside. */
function bypasses(source: string): string[] {
  const found: string[] = [];
  const isLibrary = (n: ts.Node | undefined) => !!n && ts.isStringLiteralLike(n) && n.text === 'lightweight-charts';
  const named = (elements: ts.NodeArray<ts.ImportSpecifier | ts.ExportSpecifier>) =>
    elements.filter((e) => !e.isTypeOnly).map((e) => (e.propertyName ?? e.name).text).filter((n) => !ENUMS.has(n));
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) && isLibrary(node.moduleSpecifier)) {
      const clause = node.importClause;
      if (!clause) found.push('side-effect import');
      else if (!clause.isTypeOnly) {
        if (clause.name) found.push('default import');
        const bindings = clause.namedBindings;
        if (bindings) found.push(...(ts.isNamedImports(bindings) ? named(bindings.elements) : ['namespace import']));
      }
    } else if (ts.isExportDeclaration(node) && isLibrary(node.moduleSpecifier) && !node.isTypeOnly) {
      const clause = node.exportClause;
      found.push(...(clause && ts.isNamedExports(clause) ? named(clause.elements) : ['export *']));
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword && isLibrary(node.arguments[0])) {
      found.push('dynamic import');
    }
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile('source.tsx', source, ts.ScriptTarget.Latest, false, ts.ScriptKind.TSX));
  return found;
}

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) return sources(p);
    return /\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [p] : [];
  });
}

describe('client sources', () => {
  it('make charts and series only through the engine switch', () => {
    const files = sources(CLIENT_SRC).filter((f) => f !== SWITCH);
    expect(files.length).toBeGreaterThan(20);
    const bad = files.flatMap((f) => bypasses(readFileSync(f, 'utf8')).map((what) => `${path.relative(CLIENT_SRC, f)}: ${what}`));
    expect(bad).toEqual([]);
  });

  it('the check catches every way round the switch (fixtures)', () => {
    const from = "from 'lightweight-charts'";
    expect(bypasses(`import {\n  ColorType,\n  createChart as make,\n  type Time,\n  LineSeries,\n} ${from};`)).toEqual(['createChart', 'LineSeries']);
    expect(bypasses(`import * as lwc ${from};`)).toEqual(['namespace import']);
    expect(bypasses(`export { createChart, type Time } ${from};`)).toEqual(['createChart']);
    expect(bypasses(`export * ${from};`)).toEqual(['export *']);
    expect(bypasses("const lwc = await import('lightweight-charts');")).toEqual(['dynamic import']);
    expect(bypasses(`import type { IChartApi } ${from};\nimport { LineStyle, type Time } ${from};`)).toEqual([]);
  });
});

/** What the switch may import statically: any other module here would ship its engine to every page. */
const STATIC_IMPORTS = new Set(['lightweight-charts', './route']);

/** The modules a source file imports or re-exports at load time (type-only and dynamic imports aside). */
function staticImports(source: string): string[] {
  const file = ts.createSourceFile('source.ts', source, ts.ScriptTarget.Latest, false, ts.ScriptKind.TS);
  return file.statements.flatMap((node) => {
    const typeOnly = ts.isImportDeclaration(node) ? !!node.importClause?.isTypeOnly : ts.isExportDeclaration(node) && node.isTypeOnly;
    if (typeOnly || !(ts.isImportDeclaration(node) || ts.isExportDeclaration(node))) return [];
    return node.moduleSpecifier && ts.isStringLiteralLike(node.moduleSpecifier) ? [node.moduleSpecifier.text] : [];
  });
}

describe('the engine switch', () => {
  it('statically imports no chart package but lightweight-charts', () => {
    const imports = staticImports(readFileSync(SWITCH, 'utf8'));
    expect(imports).toContain('lightweight-charts');
    expect(imports.filter((m) => !STATIC_IMPORTS.has(m))).toEqual([]);
  });

  it('the check sees every static import, and no other (fixtures)', () => {
    expect(staticImports("import a from 'a';\nimport 'b';\nimport * as c from 'c';\nexport { d } from 'd';\nexport * from 'e';")).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(staticImports("import type { A } from 'a';\nexport type { B } from 'b';\nconst c = () => import('c');\nexport const d = 1;")).toEqual([]);
  });
});
