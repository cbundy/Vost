import { describe, expect, it } from 'vitest';
import {
  FRAME_BUDGET_MS, PERF_INTERACTIONS, PERF_PROFILES, PERF_THROTTLES, SLOW_FRAME_MS, bucketOfSource, bucketProfile, countOver, max, median,
  parsePerfFilter, parsePerfPath, parsePerfProfiling, percentile, toTsv,
} from './perf.ts';
import type { CpuProfile } from './perf.ts';

describe('percentiles', () => {
  it('takes the middle of an odd count and the mean of the middle two of an even count', () => {
    expect(median([30, 10, 20])).toBe(20);
    expect(median([40, 10, 30, 20])).toBe(25);
  });
  it('answers a single value at every percentile', () => {
    expect([percentile([7], 0), median([7]), percentile([7], 95), max([7])]).toEqual([7, 7, 7, 7]);
  });
  it('interpolates p95 and answers null for no values', () => {
    expect(percentile(Array.from({ length: 21 }, (_, i) => 20 - i), 95)).toBe(19);
    expect([median([]), max([])]).toEqual([null, null]);
  });
});

describe('frame budget counts', () => {
  it('counts only frames over 16.7 ms and over 50 ms', () => {
    const frames = [16.6, 16.7, 16.8, 49.9, 50, 50.1];
    expect(countOver(frames, FRAME_BUDGET_MS)).toBe(4);
    expect(countOver(frames, SLOW_FRAME_MS)).toBe(1);
  });
});

describe('toTsv', () => {
  it('keeps the column and row order, rounds numbers and marks missing values', () => {
    const tsv = toTsv(['name', 'ms', 'count'], [{ count: 2, name: 'b', ms: 16.666 }, { name: 'a', ms: null }]);
    expect(tsv).toBe('name\tms\tcount\nb\t16.7\t2\na\t-\t-\n');
  });
});

describe('profile bucketing', () => {
  it('sorts source paths into the four buckets', () => {
    expect(bucketOfSource('node_modules/lightweight-charts/dist/lightweight-charts.production.mjs')).toBe('lightweight-charts');
    expect(bucketOfSource('node_modules/fancy-canvas/index.mjs')).toBe('lightweight-charts');
    expect(bucketOfSource('client/src/components/chart/useDrawings.ts')).toBe('chart code');
    expect(bucketOfSource('client/src/components/ChartPanel.tsx')).toBe('chart code');
    expect(bucketOfSource('client/src/components/pineDrawingsPrimitive.ts')).toBe('chart code');
    expect(bucketOfSource('client/src/components/pineLabelPaint.ts')).toBe('chart code');
    expect(bucketOfSource('client/src/lib/drawingGeometry.ts')).toBe('chart code');
    expect(bucketOfSource('client/src/lib/geometry/fib.ts')).toBe('chart code');
    expect(bucketOfSource('client/src/lib/pine/drawingGeometry.ts')).toBe('chart code');
    expect(bucketOfSource('client/src/lib/pine/interpreter.ts')).toBe('other');
    expect(bucketOfSource('node_modules/react-dom/cjs/react-dom-client.production.js')).toBe('react');
    expect(bucketOfSource('node_modules/scheduler/cjs/scheduler.production.js')).toBe('react');
    expect(bucketOfSource('client/src/components/PineEditor.tsx')).toBe('other');
    expect(bucketOfSource(null)).toBe('other');
  });

  const frame = (functionName: string, url = 'http://x/assets/a.js', lineNumber = 0) => ({ functionName, url, lineNumber, columnNumber: 0 });
  const profile: CpuProfile = {
    nodes: [
      { id: 1, callFrame: frame('(root)', ''), children: [2, 4, 5, 6] },
      { id: 2, callFrame: frame('paint', 'http://x/assets/a.js', 1), children: [3] },
      { id: 3, callFrame: frame('fillRect', '') },
      { id: 4, callFrame: frame('unmapped', 'http://x/assets/b.js', 2) },
      { id: 5, callFrame: frame('(idle)', '') },
      { id: 6, callFrame: frame('(garbage collector)', '') },
    ],
    samples: [2, 3, 4, 5, 6],
    timeDeltas: [1000, 2000, 4000, 8000, 16000],
  };

  it('sums self time by bucket, charging a native call to its caller and an unmapped node to other', () => {
    const got = bucketProfile(profile, (f) => (f.lineNumber === 1 ? { path: 'client/src/components/chart/a.ts', name: 'paint', line: 3 } : null));
    expect(got.buckets).toEqual({ 'lightweight-charts': 0, 'chart code': 3, react: 0, other: 20 });
    expect(got.idle).toBe(8);
    expect(got.functions.map((f) => f.label)).toEqual([
      '(garbage collector)',
      'unmapped',
      'fillRect (native) in paint client/src/components/chart/a.ts:3',
      'paint client/src/components/chart/a.ts:3',
    ]);
  });
});

describe('parsePerfFilter', () => {
  const all = { profiles: [...PERF_PROFILES], throttles: [...PERF_THROTTLES], interactions: [...PERF_INTERACTIONS] };
  it('selects everything with no value or only empty parts', () => {
    for (const value of [undefined, '', ':', '::']) expect(parsePerfFilter(value)).toEqual(all);
  });
  it('limits each part alone', () => {
    expect(parsePerfFilter('heavy')).toEqual({ ...all, profiles: ['heavy'] });
    expect(parsePerfFilter(':4')).toEqual({ ...all, throttles: [4] });
    expect(parsePerfFilter('::zoom,pan')).toEqual({ ...all, interactions: ['pan', 'zoom'] });
    expect(parsePerfFilter('heavy:1:pan,zoom')).toEqual({ profiles: ['heavy'], throttles: [1], interactions: ['pan', 'zoom'] });
  });
  it('refuses an unknown name with the valid ones', () => {
    expect(() => parsePerfFilter('huge')).toThrow('unknown profile huge; valid: light, heavy');
    expect(() => parsePerfFilter(':2')).toThrow('unknown CPU throttle 2; valid: 1, 4');
    expect(() => parsePerfFilter('::pan,spin')).toThrow(/unknown interaction spin; valid: idle, .*bars-1000-to-20000/);
    expect(() => parsePerfFilter('heavy:1:pan:zoom')).toThrow('at most three parts');
  });
});

describe('parsePerfProfiling', () => {
  it('asks for no extra profile with no value', () => {
    for (const value of [undefined, '']) expect(parsePerfProfiling(value)).toBeNull();
  });
  it('names charts and CPU speeds, an empty part meaning all', () => {
    expect(parsePerfProfiling('light:4')).toEqual({ profiles: ['light'], throttles: [4] });
    expect(parsePerfProfiling('light')).toEqual({ profiles: ['light'], throttles: [...PERF_THROTTLES] });
    expect(parsePerfProfiling(':4')).toEqual({ profiles: [...PERF_PROFILES], throttles: [4] });
    expect(parsePerfProfiling('heavy,light:4,1')).toEqual({ profiles: [...PERF_PROFILES], throttles: [...PERF_THROTTLES] });
  });
  it('refuses an unknown name and a third part', () => {
    expect(() => parsePerfProfiling('huge:4')).toThrow('CHART_PERF_PROFILE: unknown profile huge; valid: light, heavy');
    expect(() => parsePerfProfiling('light:2')).toThrow('unknown CPU throttle 2; valid: 1, 4');
    expect(() => parsePerfProfiling('light:4:pan')).toThrow('at most two parts');
  });
});

describe('parsePerfPath', () => {
  it('is / with no value', () => {
    for (const value of [undefined, '']) expect(parsePerfPath(value)).toBe('/');
  });
  it('names a page', () => {
    for (const value of ['/', '/webgl3', '/webgl3/']) expect(parsePerfPath(value)).toBe(value);
  });
  it('refuses a value that does not start with /', () => {
    for (const value of ['webgl3', 'http://localhost/webgl3']) expect(() => parsePerfPath(value)).toThrow(`CHART_PERF_PATH must start with /, for example /webgl3: ${value}`);
  });
});
