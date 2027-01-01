// @vitest-environment happy-dom
/** The suite's own tests: broken stand-in engines, made of lightweight-charts, which it must catch by name. */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { createChart, createSeriesMarkers, type IChartApi } from 'lightweight-charts';
import ts from 'typescript';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { entryKeys, parseApiEntries, readApiInventory } from './apiEntries';
import { absentEntries, allNative, conformanceChecks, PROBES } from './conformance';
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
async function failing(harness: ConformanceHarness, adapter = engine, rows = entries): Promise<string[]> {
  const failed: string[] = [];
  // One after the other: the checks share the emulator.
  for (const check of conformanceChecks(harness, adapter, rows)) {
    try {
      await check.run();
    } catch (error) {
      if (check.title.includes('`')) expect((error as Error).message.startsWith(`${check.title}: `)).toBe(true);
      failed.push(check.title);
    }
  }
  return failed;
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
  it('when the engine has no such method', async () => {
    const harness = breaking((chart) => void ((chart as Loose).removePane = undefined));
    expect(await failing(harness)).toEqual(['`removePane`']);
  });

  it('when provides leaves the entry out', async () => {
    const provides = allNative();
    delete provides['`fitContent`'];
    await expect(check('`fitContent`', sound, { ...engine, provides }).run()).rejects.toThrow("`fitContent`: missing from the adapter's provides");
    await expect(check('`panes`', sound, { ...engine, provides }).run()).resolves.toBeUndefined();
  });

  it('when provides names an entry API.md does not have', async () => {
    const provides = { ...allNative(), '`makeCoffee`': 'native' as const };
    await expect(check('provides names only entries of API.md', sound, { ...engine, provides }).run()).rejects.toThrow('`makeCoffee`');
    await expect(check('provides names only entries of API.md').run()).resolves.toBeUndefined();
  });

  it('when API.md has a row the suite has no probe for, however it is provided', async () => {
    const rows = [...entries, ...parseApiEntries('## Chart\n| Entry | Owner |\n|---|---|\n| `makeCoffee` | #813 |')];
    for (const provision of ['native', 'overlay', 'absent'] as const) {
      const adapter = { ...engine, provides: { ...allNative(), '`makeCoffee`': provision } };
      const title = provision === 'absent' ? '`makeCoffee` (absent)' : '`makeCoffee`';
      const added = check(title, sound, adapter, rows);
      await expect(added.run()).rejects.toThrow(`${title}: API.md has this entry, but the conformance suite has no probe for it`);
    }
  });

  it('runs an overlay entry through the overlay, which gives what the engine lacks', async () => {
    const provides = { ...allNative(), '`createPriceLine`': 'overlay' as const };
    const adapter: EngineAdapter = { ...engine, createChart: (container, options) => withoutOverlayEntries(createChart(container, options)), provides };
    await expect(check('`createPriceLine`', sound, adapter).run()).resolves.toBeUndefined();
    await expect(check('`createPriceLine`', sound, { ...adapter, provides: allNative() }).run()).rejects.toThrow('the stand-in engine has no createPriceLine');
  });

  it('hands the adapter’s ownsCustomSeries to the overlay, so a claimed series reaches the engine', async () => {
    const title = '`addCustomSeries(view, options)`';
    const provides = { ...allNative(), '`createPriceLine`': 'overlay' as const };
    const reached = vi.fn();
    const adapter: EngineAdapter = {
      ...engine,
      provides,
      createChart: (container, options) => {
        const chart = withoutOverlayEntries(createChart(container, options), { keepCustomSeries: true }) as Loose;
        const real = chart.addCustomSeries;
        chart.addCustomSeries = (...args: unknown[]) => {
          reached(...args);
          return real(...args);
        };
        return chart;
      },
    };
    // The same engine without the hook: the overlay draws the series, and the engine never hears of it.
    await expect(check(title, sound, adapter).run()).resolves.toBeUndefined();
    expect(reached).not.toHaveBeenCalled();
    const ownsCustomSeries = vi.fn(() => true);
    await expect(check(title, sound, { ...adapter, ownsCustomSeries }).run()).resolves.toBeUndefined();
    expect(ownsCustomSeries).toHaveBeenCalledTimes(1);
    expect(reached).toHaveBeenCalledTimes(1);
  });

  it('when the overlay does not deliver an overlay entry', async () => {
    // A surface that places nothing: the overlay then draws on no pane.
    const blind: SurfaceFor = (chart, container) => ({ ...surfaceFromChart(chart, container), panes: () => [] });
    const provides = { ...allNative(), '`attachPrimitive`': 'overlay' as const };
    await expect(check('`attachPrimitive`', sound, { ...engine, provides, overlaySurface: blind }).run()).rejects.toThrow('`attachPrimitive`: ');
    await expect(check('`attachPrimitive`', sound, { ...engine, provides }).run()).resolves.toBeUndefined();
  });

  it('when an overlay entry is not one the overlay gives', async () => {
    const provides = { ...allNative(), '`removePane`': 'overlay' as const };
    const harness = breaking((chart) => void ((chart as Loose).removePane = undefined));
    expect(await failing(harness, { ...engine, provides })).toEqual(['`removePane`']);
  });

  it('has a probe for each entry and none besides', () => {
    expect(new Set(Object.keys(PROBES))).toEqual(new Set(keys));
  });
});

/** The sound engine's adapter with these entries marked absent. */
const lacking = (...absent: string[]): EngineAdapter => ({
  ...engine,
  provides: { ...allNative(), ...Object.fromEntries(absent.map((key) => [key, 'absent' as const])) },
});

describe('an absent entry', () => {
  it('passes on an engine that ignores the call, under a title that says so', async () => {
    const noRemovePane = breaking((chart) => void (chart.removePane = () => {}));
    await expect(check('`removePane` (absent)', noRemovePane, lacking('`removePane`')).run()).resolves.toBeUndefined();
    const noFitContent = breaking((chart) => everyObject(chart, (object) => replace(object, (name) => name === 'fitContent', () => () => {})));
    await expect(check('`fitContent` (absent)', noFitContent, lacking('`fitContent`')).run()).resolves.toBeUndefined();
    // The same engine without the mark fails.
    expect(await failing(noRemovePane)).toEqual(['`removePane`']);
    expect(await failing(noRemovePane, lacking('`removePane`'))).toEqual([]);
  });

  it('fails when the engine throws out of the call', async () => {
    const thrown = new Error('removePane is not licensed');
    const harness = breaking((chart) => {
      chart.removePane = () => {
        throw thrown;
      };
    });
    const run = check('`removePane` (absent)', harness, lacking('`removePane`')).run();
    await expect(run).rejects.toThrow('`removePane` (absent): the app would crash on the call: removePane is not licensed');
    await expect(run).rejects.toHaveProperty('cause', thrown);
  });

  it('fails when the engine has no such method, or gives nothing where the app expects an object', async () => {
    const noMethod = breaking((chart) => void ((chart as Loose).removePane = undefined));
    expect(await failing(noMethod, lacking('`removePane`'))).toEqual(['`removePane` (absent)']);
    const noPane = breaking((chart) => void ((chart as Loose).addPane = () => undefined));
    expect(await failing(noPane, lacking('`addPane`'))).toEqual(['`addPane` (absent)']);
  });

  it('fails when the engine delivers it after all', async () => {
    await expect(check('`removePane` (absent)', sound, lacking('`removePane`')).run()).rejects.toThrow(
      "`removePane` (absent): the engine now delivers it: mark it 'native' or 'overlay'",
    );
  });

  it('fails where the overlay covers the entry, also on a subset of rows', async () => {
    const message = "`createPriceLine` (absent): the shared overlay covers this entry: mark it 'overlay'";
    const adapter: EngineAdapter = {
      ...lacking('`createPriceLine`'),
      createChart: (container, options) => withoutOverlayEntries(createChart(container, options)),
    };
    await expect(check('`createPriceLine` (absent)', sound, adapter).run()).rejects.toThrow(message);
    const subset = entries.filter((row) => row.entry === '`createPriceLine`');
    await expect(check('`createPriceLine` (absent)', sound, adapter, subset).run()).rejects.toThrow(message);
  });

  it('is listed by absentEntries, in the order of provides', () => {
    expect(absentEntries(lacking('`removePane`', '`fitContent`'))).toEqual(
      keys.filter((key) => key === '`removePane`' || key === '`fitContent`'),
    );
    expect(absentEntries({ provides: { b: 'absent', a: 'native', c: 'overlay', d: 'absent' } })).toEqual(['b', 'd']);
    expect(absentEntries({ provides: allNative() })).toEqual([]);
  });
});

describe('the probes are not satisfied by an engine that', () => {
  it('ignores the options it is given', async () => {
    const harness = breaking((chart) =>
      everyObject(chart, (object) =>
        // An empty change stays, which the suite asks a repaint with.
        replace(object, (name) => name === 'applyOptions', (real) => (options: object) => (Object.keys(options).length ? undefined : real(options))),
      ),
    );
    const notByApplyOptions = ['per-bar colours in data items', '`priceScaleId`'];
    expect(await failing(harness)).toEqual(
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

  it('never unsubscribes', async () => {
    const harness = breaking((chart) => everyObject(chart, (object) => replace(object, (name) => name.startsWith('unsubscribe'), () => () => {})));
    expect((await failing(harness)).sort()).toEqual(keys.filter((key) => key.includes('`unsubscribe')).sort());
  });

  it('never attaches a primitive', async () => {
    const harness = breaking((chart) => everyObject(chart, (object) => replace(object, (name) => name === 'attachPrimitive', () => () => {})));
    expect(await failing(harness)).toEqual(
      expect.arrayContaining([...inSection('What a primitive is given and asked for'), '`attachPrimitive`', '`detachPrimitive`', '`remove`']),
    );
  });

  it('draws no markers', async () => {
    const markers = { setMarkers() {}, markers: () => [], detach() {} };
    const adapter: EngineAdapter = { ...engine, createSeriesMarkers: (() => markers) as Loose };
    expect(await failing(sound, adapter)).toEqual(['`createSeriesMarkers`', 'markers `setMarkers`']);
  });

  it('leaves its elements behind on remove', async () => {
    const harness = breaking((chart) => void (chart.remove = () => {}));
    expect(await failing(harness)).toEqual(['`remove`']);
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
