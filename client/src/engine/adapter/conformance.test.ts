// @vitest-environment happy-dom
/** The suite's own tests: broken stand-in engines, made of lightweight-charts, which it must catch by name. */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { createChart, createSeriesMarkers, type IChartApi } from 'lightweight-charts';
import ts from 'typescript';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { entryKeys, parseApiEntries, readApiInventory } from './apiEntries';
import { allNative, conformanceChecks, PROBES } from './conformance';
import { surfaceFromChart } from './overlay';
import { domHarness, lightweightChartsPane, setupChartDom } from './testing/chartDom';
import { withoutOverlayEntries } from './testing/standInEngine';
import type { ConformanceHarness, EngineAdapter, SurfaceFor } from './types';

let dom: ReturnType<typeof setupChartDom>;
beforeAll(() => {
  dom = setupChartDom();
});
afterAll(() => dom.restore());

const entries = readApiInventory();
const keys = entryKeys(entries);
const engine: EngineAdapter = { createChart, createSeriesMarkers, provides: allNative() };
const sound = domHarness(() => dom, lightweightChartsPane);

/** A harness whose charts have been `broken` after they were made. */
const breaking = (broken: (chart: IChartApi) => void): ConformanceHarness => ({
  mount(options, made) {
    const mounted = sound.mount(options, made);
    broken(mounted.chart);
    return mounted;
  },
});

/** The titles of the checks that fail, each of which must say which entry it was. */
function failing(harness: ConformanceHarness, adapter = engine, rows = entries): string[] {
  return conformanceChecks(harness, adapter, rows).flatMap((check) => {
    try {
      check.run();
      return [];
    } catch (error) {
      if (check.title.includes('`')) expect((error as Error).message.startsWith(`${check.title}: `)).toBe(true);
      return [check.title];
    }
  });
}

function check(title: string, harness = sound, adapter = engine, rows = entries) {
  return conformanceChecks(harness, adapter, rows).find((c) => c.title === title)!;
}

type Loose = any;

/** Changes every object the chart hands out, the chart itself included. */
function everyObject(chart: Loose, change: (object: Loose) => void): void {
  const handsOut = (object: Loose, name: string, then: (made: Loose) => void) => {
    const real = object[name]?.bind(object);
    if (!real) return;
    object[name] = (...args: unknown[]) => {
      const made = real(...args);
      then(made);
      return made;
    };
  };
  const changed = new WeakSet<object>();
  const visit = (object: Loose) => {
    if (changed.has(object)) return;
    changed.add(object);
    for (const name of ['addSeries', 'addCustomSeries', 'createPriceLine', 'priceScale', 'timeScale']) handsOut(object, name, visit);
    handsOut(object, 'panes', (panes) => panes.forEach(visit));
    change(object);
  };
  visit(chart);
}

/** Replaces each method of `object` whose name `wanted` picks. */
function replace(object: Loose, wanted: (name: string) => boolean, make: (real: (...args: any[]) => unknown) => unknown): void {
  const names = new Set<string>();
  for (let at = object; at && at !== Object.prototype; at = Object.getPrototypeOf(at)) {
    for (const name of Object.getOwnPropertyNames(at)) names.add(name);
  }
  for (const name of names) {
    if (wanted(name) && typeof object[name] === 'function') object[name] = make(object[name].bind(object));
  }
}

const inSection = (section: string) => keys.filter((_, i) => entries[i].section === section);

describe('the conformance suite fails, naming the entry', () => {
  it('when the engine has no such method', () => {
    const harness = breaking((chart) => void ((chart as Loose).removePane = undefined));
    expect(failing(harness)).toEqual(['`removePane`']);
  });

  it('when provides leaves the entry out', () => {
    const provides = allNative();
    delete provides['`fitContent`'];
    expect(() => check('`fitContent`', sound, { ...engine, provides }).run()).toThrow("`fitContent`: missing from the adapter's provides");
    expect(() => check('`panes`', sound, { ...engine, provides }).run()).not.toThrow();
  });

  it('when provides names an entry API.md does not have', () => {
    const provides = { ...allNative(), '`makeCoffee`': 'native' as const };
    expect(() => check('provides names only entries of API.md', sound, { ...engine, provides }).run()).toThrow('`makeCoffee`');
    expect(() => check('provides names only entries of API.md').run()).not.toThrow();
  });

  it('when API.md has a row the suite has no probe for, however it is provided', () => {
    const rows = [...entries, ...parseApiEntries('## Chart\n| Entry | Owner |\n|---|---|\n| `makeCoffee` | #813 |')];
    for (const provision of ['native', 'overlay'] as const) {
      const adapter = { ...engine, provides: { ...allNative(), '`makeCoffee`': provision } };
      const added = check('`makeCoffee`', sound, adapter, rows);
      expect(added.run).toThrow('`makeCoffee`: API.md has this entry, but the conformance suite has no probe for it');
    }
  });

  it('runs an overlay entry through the overlay, which gives what the engine lacks', () => {
    const provides = { ...allNative(), '`createPriceLine`': 'overlay' as const };
    const adapter: EngineAdapter = { ...engine, createChart: (container, options) => withoutOverlayEntries(createChart(container, options)), provides };
    expect(() => check('`createPriceLine`', sound, adapter).run()).not.toThrow();
    expect(() => check('`createPriceLine`', sound, { ...adapter, provides: allNative() }).run()).toThrow('the stand-in engine has no createPriceLine');
  });

  it('when the overlay does not deliver an overlay entry', () => {
    // A surface that places nothing: the overlay then draws on no pane.
    const blind: SurfaceFor = (chart, container) => ({ ...surfaceFromChart(chart, container), panes: () => [] });
    const provides = { ...allNative(), '`attachPrimitive`': 'overlay' as const };
    expect(() => check('`attachPrimitive`', sound, { ...engine, provides, overlaySurface: blind }).run()).toThrow('`attachPrimitive`: ');
    expect(() => check('`attachPrimitive`', sound, { ...engine, provides }).run()).not.toThrow();
  });

  it('when an overlay entry is not one the overlay gives', () => {
    const provides = { ...allNative(), '`removePane`': 'overlay' as const };
    const harness = breaking((chart) => void ((chart as Loose).removePane = undefined));
    expect(failing(harness, { ...engine, provides })).toEqual(['`removePane`']);
  });

  it('has a probe for each entry and none besides', () => {
    expect(new Set(Object.keys(PROBES))).toEqual(new Set(keys));
  });
});

describe('the probes are not satisfied by an engine that', () => {
  it('ignores the options it is given', () => {
    const harness = breaking((chart) =>
      everyObject(chart, (object) =>
        // An empty change stays, which the suite asks a repaint with.
        replace(object, (name) => name === 'applyOptions', (real) => (options: object) => (Object.keys(options).length ? undefined : real(options))),
      ),
    );
    const notByApplyOptions = ['per-bar colours in data items', '`priceScaleId`'];
    expect(failing(harness)).toEqual(
      expect.arrayContaining([
        ...inSection('Chart options'),
        ...inSection('Series options').filter((key) => !notByApplyOptions.includes(key)),
        'Chart: `applyOptions`',
        'Series: `applyOptions`',
        'Time scale: `applyOptions`',
        'Price scale: `applyOptions`',
        'price line `applyOptions`',
      ]),
    );
  });

  it('never unsubscribes', () => {
    const harness = breaking((chart) => everyObject(chart, (object) => replace(object, (name) => name.startsWith('unsubscribe'), () => () => {})));
    expect(failing(harness).sort()).toEqual(keys.filter((key) => key.includes('`unsubscribe')).sort());
  });

  it('never attaches a primitive', () => {
    const harness = breaking((chart) => everyObject(chart, (object) => replace(object, (name) => name === 'attachPrimitive', () => () => {})));
    expect(failing(harness)).toEqual(
      expect.arrayContaining([...inSection('What a primitive is given and asked for'), '`attachPrimitive`', '`detachPrimitive`', '`remove`']),
    );
  });

  it('draws no markers', () => {
    const markers = { setMarkers() {}, markers: () => [], detach() {} };
    const adapter: EngineAdapter = { ...engine, createSeriesMarkers: (() => markers) as Loose };
    expect(failing(sound, adapter)).toEqual(['`createSeriesMarkers`', 'markers `setMarkers`']);
  });

  it('leaves its elements behind on remove', () => {
    const harness = breaking((chart) => void (chart.remove = () => {}));
    expect(failing(harness)).toEqual(['`remove`']);
  });
});

describe('parseApiEntries', () => {
  const markdown = [
    '| Owner | Piece of work |',
    '|---|---|',
    '| #811 | The model |',
    '## Chart',
    '| Entry | Owner | Note |',
    '|---|---|---|',
    '| `options` | #813 | |',
    '| `panes` | #811 | |',
    '## Series',
    'Prose between.',
    '| Entry | Owner |',
    '|---|---|',
    '| `options` | #811 |',
  ].join('\n');

  it('gives every row of the entry tables with its section and owner', () => {
    expect(parseApiEntries(markdown)).toEqual([
      { section: 'Chart', entry: '`options`', owner: '#813' },
      { section: 'Chart', entry: '`panes`', owner: '#811' },
      { section: 'Series', entry: '`options`', owner: '#811' },
    ]);
  });

  it('keys an entry by its text, and by its section too where the text is shared', () => {
    expect(entryKeys(parseApiEntries(markdown))).toEqual(['Chart: `options`', '`panes`', 'Series: `options`']);
    expect(new Set(keys).size).toBe(keys.length);
  });
});

const ADAPTER = import.meta.dirname;
const WEBGL = path.join(ADAPTER, '..', 'webgl');

/** The modules of our own engine that a source file imports, statically, dynamically or for a type. */
function webglImports(source: string, file: string): string[] {
  const found: string[] = [];
  const note = (specifier: ts.Node | undefined) => {
    if (!specifier || !ts.isStringLiteralLike(specifier) || !specifier.text.startsWith('.')) return;
    const target = path.resolve(path.dirname(file), specifier.text);
    if (target === WEBGL || target.startsWith(WEBGL + path.sep)) found.push(specifier.text);
  };
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) note(node.moduleSpecifier);
    else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) note(node.arguments[0]);
    else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) note(node.argument.literal);
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(file, source, ts.ScriptTarget.Latest, false, ts.ScriptKind.TS));
  return found;
}

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) return sources(p);
    return name.endsWith('.ts') ? [p] : [];
  });
}

describe('the adapter folder', () => {
  it('imports nothing of our own engine', () => {
    const files = sources(ADAPTER);
    expect(files.map((f) => path.basename(f))).toEqual(expect.arrayContaining(['conformance.ts', 'chartDom.ts', 'types.ts']));
    expect(files.flatMap((f) => webglImports(readFileSync(f, 'utf8'), f).map((what) => `${path.relative(ADAPTER, f)}: ${what}`))).toEqual([]);
  });

  it('the check sees static and dynamic imports (fixtures)', () => {
    const file = path.join(ADAPTER, 'fixture.ts');
    const source = [
      "import { createWebglChart } from '../webgl';",
      "import type { Host } from '../webgl/dom';",
      "export * from '../webgl/chart';",
      "const engine = () => import('../webgl/index');",
      "let host: import('../webgl/dom').Host;",
      "import { createChart } from '../../lib/chartEngine';",
      "const text = \"import('../webgl')\";",
    ].join('\n');
    expect(webglImports(source, file)).toEqual(['../webgl', '../webgl/dom', '../webgl/chart', '../webgl/index', '../webgl/dom']);
    expect(webglImports("import '../../webgl';", path.join(ADAPTER, 'testing', 'fixture.ts'))).toEqual(['../../webgl']);
  });
});
