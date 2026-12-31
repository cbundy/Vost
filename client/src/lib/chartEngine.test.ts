import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import * as lwc from 'lightweight-charts';
import ts from 'typescript';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CHART_ENGINES, chartEngine, createChart, createSeriesMarkers, engineForPath, setChartEngine, type ChartEngineId } from './chartEngine';

const IDS: ChartEngineId[] = ['lwc', 'webgl', 'webgl2'];

afterEach(() => {
  setChartEngine('lwc');
  vi.restoreAllMocks();
});

describe('engineForPath', () => {
  it('picks the engine from the page address', () => {
    expect(['/', '/strategy-maker'].map(engineForPath)).toEqual(['lwc', 'lwc']);
    expect(['/webgl', '/webgl/'].map(engineForPath)).toEqual(['webgl', 'webgl']);
    expect(['/webgl2', '/webgl2/'].map(engineForPath)).toEqual(['webgl2', 'webgl2']);
  });
});

describe('the chosen engine', () => {
  it('is lightweight-charts until one is set', () => {
    expect(chartEngine()).toBe('lwc');
  });
  it('round-trips', () => {
    for (const id of IDS) {
      setChartEngine(id);
      expect(chartEngine()).toBe(id);
    }
  });
  it('is lightweight-charts for every id today', () => {
    for (const id of IDS) {
      expect(CHART_ENGINES[id].createChart).toBe(lwc.createChart);
      expect(CHART_ENGINES[id].createSeriesMarkers).toBe(lwc.createSeriesMarkers);
    }
  });
  it('makes the charts and the markers', () => {
    for (const id of IDS) {
      const chart = {} as lwc.IChartApi;
      const markers = {} as lwc.ISeriesMarkersPluginApi<lwc.Time>;
      const makeChart = vi.fn(() => chart);
      const makeMarkers = vi.fn(() => markers);
      vi.spyOn(CHART_ENGINES, id, 'get').mockReturnValue({ createChart: makeChart, createSeriesMarkers: makeMarkers as never });
      setChartEngine(id);
      const el = {} as HTMLElement;
      const options = { autoSize: true };
      const series = {} as lwc.ISeriesApi<'Line'>;
      expect(createChart(el, options)).toBe(chart);
      expect(createSeriesMarkers(series, [])).toBe(markers);
      expect(makeChart).toHaveBeenCalledWith(el, options);
      expect(makeMarkers).toHaveBeenCalledWith(series, []);
      vi.restoreAllMocks();
    }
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
