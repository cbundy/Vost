import { describe, expect, it } from 'vitest';
import { computeIndicator, defaultIndicator, indicatorTitle } from './indicatorCompute';
import { plotRowsBuiltin } from './plotStyle';
import {
  applyTemplate,
  cleanIndicatorDefault,
  cleanIndicatorTemplate,
  indicatorDrawn,
  indicatorShortName,
  indicatorTemplateKey,
  matchesTemplate,
  resetIndicator,
  sanitizeShowOn,
  sanitizeIndicatorDefaults,
  sanitizeIndicatorSpecs,
  sanitizeIndicatorTemplates,
  templateOf,
  visibilityIntervals,
} from './indicatorSettings';
import { intervalLabel } from './intervalPicker';

const STANDARD = ['1m', '2m', '3m', '5m', '10m', '15m', '30m', '45m', '1h', '90m', '2h', '4h', '6h', '8h', '12h', '1d', '3d', '1w', '1M', '3M', '6M', '12M'];
/** Every standard interval and the custom 2h and 20m, without the minute ones. */
const NOT_MINUTES = ['1h', '2h', '4h', '6h', '8h', '12h', '1d', '3d', '1w', '1M', '3M', '6M', '12M'];

describe('visibilityIntervals', () => {
  it('lists the standard, custom and extra intervals once each, shortest first, with no seconds', () => {
    expect(visibilityIntervals([])).toEqual(STANDARD);
    const out = visibilityIntervals(['2h', '20m'], ['7m', '20m', '1d']);
    expect(out).toEqual([...STANDARD.slice(0, 4), '7m', '10m', '15m', '20m', ...STANDARD.slice(6)]);
    expect(out.map(intervalLabel).at(-1)).toBe('1Y');
    expect(out.some((iv) => iv.endsWith('s'))).toBe(false);
  });
});

describe('sanitizeShowOn', () => {
  it('keeps canonical intervals once, by length, and reads a non-list as all intervals', () => {
    expect(sanitizeShowOn(['1h', 'bad', '1h', '60m', '5m', 3, null])).toEqual(['5m', '1h']);
    expect(sanitizeShowOn([])).toEqual([]);
    for (const bad of [undefined, null, '1h', 5, {}]) expect(sanitizeShowOn(bad)).toBeUndefined();
  });
});

describe('sanitizeIndicatorSpecs', () => {
  const load = (raw: unknown[]) => sanitizeIndicatorSpecs(raw, ['2h', '20m']);

  it('turns old hidden kinds into the intervals to show on, and never keeps hideOn', () => {
    expect(load([{ id: 'a', hideOn: ['minutes'] }])).toEqual([{ id: 'a', showOn: NOT_MINUTES }]);
    expect(load([{ id: 'b', hideOn: ['days', 'x'] }])).toEqual([{ id: 'b', showOn: visibilityIntervals(['20m']).filter((iv) => !iv.endsWith('d')) }]);
    expect(load([{ id: 'c', hideOn: ['minutes', 'hours', 'days', 'weeks', 'months'] }])).toEqual([{ id: 'c', showOn: [] }]);
  });

  it('reads an empty or garbage hideOn as all intervals, and leaves other specs and non-objects alone', () => {
    const plain = { id: 'a', kind: 'sma' };
    const out = load([plain, { id: 'b', hideOn: [] }, { id: 'c', hideOn: ['x'] }, { id: 'd', hideOn: 'days' }, 7, null]);
    expect(out[0]).toBe(plain);
    expect(out.slice(1)).toEqual([{ id: 'b' }, { id: 'c' }, { id: 'd' }, 7, null]);
  });

  it('cleans showOn, which wins over hideOn, and drops a bad one', () => {
    const out = load([
      { id: 'a', showOn: ['1h', 'bad', '1h', '5m'] },
      { id: 'b', showOn: ['1m'], hideOn: ['minutes'] },
      { id: 'c', showOn: [], hideOn: ['days'] },
      { id: 'd', showOn: 'x' },
    ]);
    expect(out).toEqual([{ id: 'a', showOn: ['5m', '1h'] }, { id: 'b', showOn: ['1m'] }, { id: 'c', showOn: [] }, { id: 'd' }]);
  });
});

describe('sanitizeIndicatorDefaults', () => {
  it('keeps known built-in kinds with params clamped and finite', () => {
    const out = sanitizeIndicatorDefaults({
      ema: { params: { length: 99999, other: 3 }, showOn: ['1w', 'zzz'] },
      bb: { params: { length: NaN, mult: -4 } },
      pine: { params: {} },
      ghost: { params: {} },
      sma: 'x',
      rsi: null,
    }, []);
    expect(out).toEqual({ ema: { params: { length: 2000 }, showOn: ['1w'] }, bb: { params: { length: 20, mult: 0.1 } } });
  });
  it('turns a default saved with hidden kinds into intervals to show on', () => {
    const read = sanitizeIndicatorDefaults({ ema: { params: {}, hideOn: ['minutes'] }, sma: { params: {} } }, ['2h', '20m']);
    expect(read.ema.showOn).toEqual(NOT_MINUTES);
    expect('hideOn' in read.ema || 'hideOn' in read.sma || 'showOn' in read.sma).toBe(false);
  });
  it('reads nothing from non-objects', () => {
    for (const bad of [undefined, null, 'x', 4, []]) expect(sanitizeIndicatorDefaults(bad, [])).toEqual({});
  });
  it('cleanIndicatorDefault refuses Pine', () => {
    expect(cleanIndicatorDefault('pine', { params: {} }, [])).toBeNull();
    expect(cleanIndicatorDefault('sma', { params: { length: 20 }, showOn: ['1d'] }, [])).toEqual({ params: { length: 20 }, showOn: ['1d'] });
  });
});

describe('indicatorDrawn', () => {
  const spec = { visible: true, showOn: ['5m' as const, '1d' as const] };
  it('draws on every interval without a showOn list', () => {
    for (const tf of ['1m', '7m', '1d', '12M', '', null, undefined]) expect(indicatorDrawn({ visible: true }, tf)).toBe(true);
  });
  it('draws on the listed intervals only', () => {
    for (const tf of ['5m', '1d']) expect(indicatorDrawn(spec, tf)).toBe(true);
    for (const tf of ['1m', '15m', '1h', '1w', '', null]) expect(indicatorDrawn(spec, tf)).toBe(false);
  });
  it('draws nowhere with an empty list', () => {
    for (const tf of ['1m', '1d', '1M']) expect(indicatorDrawn({ visible: true, showOn: [] }, tf)).toBe(false);
  });
  it('is never drawn when not visible', () => {
    expect(indicatorDrawn({ visible: false }, '1h')).toBe(false);
    expect(indicatorDrawn({ ...spec, visible: false }, '5m')).toBe(false);
  });
});

describe('resetIndicator', () => {
  it('goes back to the built-in values without a saved default', () => {
    const s = { ...defaultIndicator('ema'), showOn: ['1d' as const] };
    s.params = { length: 3 };
    const r = resetIndicator(s, null);
    expect(r.params).toEqual({ length: 200 });
    expect('showOn' in r).toBe(false);
    expect(r.id).toBe(s.id);
  });
  it('goes back to the saved default, an empty list included', () => {
    const s = defaultIndicator('ema');
    const r = resetIndicator(s, { params: { length: 55 }, showOn: ['1h'] });
    expect([r.params, r.showOn]).toEqual([{ length: 55 }, ['1h']]);
    expect(resetIndicator(s, { params: {}, showOn: [] }).showOn).toEqual([]);
  });
  it('clears a Pine script inputs, calculation and hiding, and keeps its source', () => {
    const s = { ...defaultIndicator('pine'), inputs: { Fast: 3 }, calculation: { timeframe: 'W', gaps: false }, showOn: ['1d' as const] };
    const r = resetIndicator(s, { params: {}, showOn: ['1h'] });
    expect(r.inputs).toEqual({});
    expect('calculation' in r).toBe(false);
    expect('showOn' in r).toBe(false);
    expect(r.source).toBe(s.source);
  });
});

describe('defaultIndicator with a saved default', () => {
  it('starts from its params and showOn', () => {
    const saved = { params: { length: 30, mult: 3 }, showOn: ['1M' as const] };
    const s = defaultIndicator('bb', saved);
    expect([s.params, s.showOn]).toEqual([{ length: 30, mult: 3 }, ['1M']]);
    expect(s.showOn).not.toBe(saved.showOn);
    expect(defaultIndicator('bb', { params: {}, showOn: [] }).showOn).toEqual([]);
    expect('showOn' in defaultIndicator('bb', { params: {} })).toBe(false);
  });
});

describe('indicatorShortName', () => {
  it('is short for moving averages and the Pine name for scripts', () => {
    expect([indicatorShortName('ema', 'x'), indicatorShortName('rsi', 'x'), indicatorShortName('pine', 'My script')]).toEqual(['EMA', 'RSI', 'My script']);
  });
});

describe('indicator style', () => {
  const garbage = { plots: { ema_EMA: { color: 'red', opacity: 150, width: 9, plotType: 'bars' }, bad: 'x' }, precision: 12, labelsOnScale: 3 };

  it('sanitizeIndicatorSpecs cleans a garbage style and removes an empty one', () => {
    const out = sanitizeIndicatorSpecs<Record<string, unknown>>([
      { id: 'a', style: garbage },
      { id: 'b', style: { plots: {} } },
      { id: 'c', style: 'x' },
      { id: 'd', style: { plots: { k: { color: '#AABBCC', lineStyle: 'dotted' } }, valuesInStatusLine: false } },
    ], []);
    expect(out).toEqual([
      { id: 'a', style: { plots: { ema_EMA: { opacity: 100, width: 4 } }, precision: 8 } },
      { id: 'b' },
      { id: 'c' },
      { id: 'd', style: { plots: { k: { color: '#aabbcc', lineStyle: 'dotted' } }, valuesInStatusLine: false } },
    ]);
  });

  it('resetIndicator restores the saved default style, or removes it', () => {
    const styled = { ...defaultIndicator('ema'), style: { precision: 2 } };
    const saved = { params: { length: 9 }, style: { labelsOnScale: false } };
    expect(resetIndicator(styled, saved).style).toEqual({ labelsOnScale: false });
    expect(resetIndicator(styled, saved).style).not.toBe(saved.style);
    expect('style' in resetIndicator(styled, null)).toBe(false);
    expect('style' in resetIndicator(styled, { params: {} })).toBe(false);
    const pine = { ...defaultIndicator('pine'), style: { precision: 2 } };
    expect('style' in resetIndicator(pine, undefined)).toBe(false);
  });

  it('Save as default round-trips the style, and defaultIndicator copies it', () => {
    const style = { plots: { ema_EMA: { visible: false } }, precision: 3 };
    const clean = sanitizeIndicatorDefaults({ ema: { params: { length: 12 }, style } }, []);
    expect(clean.ema.style).toEqual(style);
    expect(cleanIndicatorDefault('ema', { params: {}, style: { precision: 99 } }, [])?.style).toEqual({ precision: 8 });
    expect('style' in (cleanIndicatorDefault('ema', { params: {}, style: {} }, []) ?? {})).toBe(false);
    const fresh = defaultIndicator('ema', clean.ema);
    expect(fresh.style).toEqual(style);
    expect(fresh.style).not.toBe(clean.ema.style);
    expect('style' in defaultIndicator('ema', { params: {} })).toBe(false);
  });
});

describe('indicator templates', () => {
  const style = { plots: { ema_EMA: { width: 3 as const } }, precision: 3 };

  it('round-trips params, style and showOn of a built-in kind, replacing what the spec had', () => {
    const from = { ...defaultIndicator('ema'), params: { length: 21 }, style, showOn: ['1d' as const] };
    const t = templateOf(from, 'Swing');
    const onto = { ...defaultIndicator('ema'), params: { length: 5 } };
    const r = applyTemplate(onto, t);
    expect([r.id, r.color, r.params, r.style, r.showOn]).toEqual([onto.id, onto.color, { length: 21 }, style, ['1d']]);
    expect(r.style).not.toBe(t.style);
    expect([matchesTemplate(onto, t), matchesTemplate(r, t)]).toEqual([false, true]);
  });

  it('clears what the template does not hold', () => {
    const plain = templateOf(defaultIndicator('ema'), 'Plain');
    const r = applyTemplate({ ...defaultIndicator('ema'), style, showOn: ['1d'] }, plain);
    expect(['style' in r, 'showOn' in r]).toEqual([false, false]);
    const pine = { ...defaultIndicator('pine'), inputs: { Fast: 3 }, calculation: { timeframe: 'W' } };
    const cleared = applyTemplate(pine, templateOf(defaultIndicator('pine'), 'Plain'));
    expect([cleared.inputs, 'calculation' in cleared, cleared.source]).toEqual([{}, false, pine.source]);
  });

  it('round-trips an empty interval list, which is not the same as all intervals', () => {
    const none = { ...defaultIndicator('ema'), showOn: [] };
    const t = templateOf(none, 'Off');
    const all = defaultIndicator('ema');
    expect([t.showOn, applyTemplate(all, t).showOn]).toEqual([[], []]);
    expect([matchesTemplate(all, t), matchesTemplate(none, t), matchesTemplate(none, templateOf(all, 'All'))]).toEqual([false, true, false]);
    expect(resetIndicator(all, { params: {}, showOn: t.showOn }).showOn).toEqual([]);
  });

  it('round-trips the inputs and calculation of a Pine script, and keys it by its title', () => {
    const from = { ...defaultIndicator('pine'), inputs: { Fast: 3, Use: true }, calculation: { timeframe: 'W', gaps: false } };
    const r = applyTemplate(defaultIndicator('pine'), templateOf(from, 'Weekly'));
    expect([r.inputs, r.calculation]).toEqual([from.inputs, from.calculation]);
    expect([indicatorTemplateKey('pine', 'EMA cross'), indicatorTemplateKey('ema', 'x')]).toEqual(['pine:EMA cross', 'ema']);
  });

  it('matches settings whatever order their keys were made in', () => {
    const spec = { ...defaultIndicator('bb'), params: { mult: 3, length: 10 } };
    expect(matchesTemplate(spec, { name: 'a', params: { length: 10, mult: 3 } })).toBe(true);
  });

  it('drops bad stored templates and cleans the rest', () => {
    const out = sanitizeIndicatorTemplates({
      ema: [
        7,
        null,
        { name: '  ', params: {} },
        { params: {} },
        { name: 'no params' },
        { name: 'bad params', params: 'x' },
        { name: ' Long ', params: { length: 99999, other: 1 }, style: { precision: 99 }, hideOn: ['weeks', 'zzz'] },
        { name: 'Short', params: {}, showOn: ['1h', 'bad', '5m'], hideOn: ['minutes'] },
      ],
      ghost: [{ name: 'a', params: {} }],
      pine: [{ name: 'a', inputs: {} }],
      'pine:': [{ name: 'a', inputs: {} }],
      'pine:Mine': [{ name: 'bad', inputs: 4 }, { name: 'ok', inputs: { Fast: 3, Bad: { x: 1 }, Nan: NaN }, calculation: { timeframe: 'D', gaps: 'yes' }, hideOn: 'days' }],
      sma: 'x',
    }, []);
    expect(out).toEqual({
      ema: [
        { name: 'Long', params: { length: 2000 }, style: { precision: 8 }, showOn: visibilityIntervals([]).filter((iv) => !iv.endsWith('w')) },
        { name: 'Short', params: { length: 200 }, showOn: ['5m', '1h'] },
      ],
      'pine:Mine': [{ name: 'ok', params: {}, inputs: { Fast: 3 }, calculation: { timeframe: 'D' } }],
    });
    for (const bad of [undefined, null, 'x', 4, []]) expect(sanitizeIndicatorTemplates(bad, [])).toEqual({});
  });
});

describe('options studies', () => {
  it('starts GEX Profile on all expiries and Expected Move on the nearest', () => {
    expect(defaultIndicator('gex-profile').params).toEqual({ expiry: 1 });
    expect(defaultIndicator('expected-move').params).toEqual({ expiry: 0 });
  });

  it('starts Greek Exposure on delta over all expiries, its legend row naming both', () => {
    expect(defaultIndicator('greek-exposure').params).toEqual({ greek: 0, expiry: 1 });
    expect(indicatorTitle({ ...defaultIndicator('greek-exposure'), params: { greek: 2, expiry: 1 } })).toBe('Greek Exposure Vanna All expiries');
  });

  it('drops a saved default whose choice is not one of the choices', () => {
    const read = sanitizeIndicatorDefaults({ 'gex-profile': { params: { expiry: 7 } }, 'expected-move': { params: { expiry: 1 } } }, []);
    expect(read['gex-profile'].params).toEqual({ expiry: 1 });
    expect(read['expected-move'].params).toEqual({ expiry: 1 });
    expect(cleanIndicatorDefault('expected-move', { params: { expiry: 0.5 } }, [])?.params).toEqual({ expiry: 0 });
  });

  it('lists its colour rows for the Style tab', () => {
    expect(plotRowsBuiltin(defaultIndicator('gex-profile')).map((r) => [r.title, r.paintOnly])).toEqual([['Positive', true], ['Negative', true], ['Top node', true]]);
    expect(plotRowsBuiltin(defaultIndicator('expected-move')).map((r) => r.title)).toEqual(['Band']);
    expect(plotRowsBuiltin(defaultIndicator('greek-exposure')).map((r) => [r.title, r.paintOnly])).toEqual([['Positive', true], ['Negative', true], ['Top node', true]]);
    expect(defaultIndicator('options-heatmap').params).toEqual({});
    expect(plotRowsBuiltin(defaultIndicator('options-heatmap')).map((r) => [r.title, r.paintOnly])).toEqual([['Positive', true], ['Negative', true]]);
  });

  it('starts Options Dashboard bottom left, with Background and Text rows and its bare name in the legend', () => {
    expect(defaultIndicator('options-dashboard').params).toEqual({ position: 2 });
    expect(indicatorTitle(defaultIndicator('options-dashboard'))).toBe('Options Dashboard');
    expect(plotRowsBuiltin(defaultIndicator('options-dashboard')).map((r) => [r.title, r.paintOnly])).toEqual([['Background', true], ['Text', true]]);
    expect(cleanIndicatorDefault('options-dashboard', { params: { position: 4 } }, [])?.params).toEqual({ position: 2 });
  });

  it('starts Options Odds Cloud on all expiries with the 50, 68 and 95% bands and a Cloud row', () => {
    const spec = defaultIndicator('odds-cloud');
    expect(Object.entries(spec.params)).toEqual([['expiry', 1], ['inner', 50], ['middle', 68], ['outer', 95]]);
    expect(indicatorTitle(spec)).toContain('Options Odds Cloud');
    expect(plotRowsBuiltin(spec).map((r) => [r.key, r.title, r.paintOnly])).toEqual([['odds-cloud_Cloud', 'Cloud', true]]);
    expect(cleanIndicatorDefault('odds-cloud', { params: { inner: 0, middle: 100, outer: 'x' } }, [])?.params).toEqual({ expiry: 1, inner: 1, middle: 99, outer: 95 });
  });

  it('starts Strike Breakdown on the nearest expiry with Calls, Puts and Max pain rows', () => {
    const spec = defaultIndicator('strike-breakdown');
    expect(spec.params).toEqual({ expiry: 0 });
    expect(indicatorTitle(spec)).toContain('Strike Breakdown');
    expect(plotRowsBuiltin(spec).map((r) => [r.key, r.title, r.paintOnly])).toEqual([
      ['strike-breakdown_Calls', 'Calls', true],
      ['strike-breakdown_Puts', 'Puts', true],
      ['strike-breakdown_Max pain', 'Max pain', true],
    ]);
    expect(cleanIndicatorDefault('strike-breakdown', { params: { expiry: 7 } }, [])?.params).toEqual({ expiry: 7 });
    expect(cleanIndicatorDefault('strike-breakdown', { params: { expiry: 9 } }, [])?.params).toEqual({ expiry: 0 });
  });

  it('starts Spot Exposures on all expiries with paint-only Positive, Negative and Spot rows', () => {
    const spec = defaultIndicator('spot-exposures');
    expect(spec.params).toEqual({ expiry: 1 });
    expect(indicatorTitle(spec)).toContain('Spot Exposures');
    expect(plotRowsBuiltin(spec).map((r) => [r.key, r.title, r.paintOnly])).toEqual([
      ['spot-exposures_Positive', 'Positive', true],
      ['spot-exposures_Negative', 'Negative', true],
      ['spot-exposures_Spot', 'Spot', true],
    ]);
  });

  it('starts Strike Matrix on four expiries with paint-only Positive and Negative rows', () => {
    const spec = defaultIndicator('strike-matrix');
    expect(spec.params).toEqual({ expiries: 4 });
    expect(indicatorTitle(spec)).toContain('Strike Matrix');
    expect(plotRowsBuiltin(spec).map((r) => [r.key, r.title, r.paintOnly])).toEqual([
      ['strike-matrix_Positive', 'Positive', true],
      ['strike-matrix_Negative', 'Negative', true],
    ]);
    const clamped = (expiries: number) => cleanIndicatorDefault('strike-matrix', { params: { expiries } }, [])?.params;
    expect([clamped(0), clamped(20)]).toEqual([{ expiries: 1 }, { expiries: 8 }]);
  });

  it('starts Strike Lanes split, with paint-only Calls, Puts and Total rows', () => {
    const spec = defaultIndicator('strike-lanes');
    expect(spec.params).toEqual({ merge: 0 });
    expect(indicatorTitle(spec)).toBe('Strike Lanes');
    expect(plotRowsBuiltin(spec).map((r) => [r.key, r.title, r.paintOnly])).toEqual([
      ['strike-lanes_Calls', 'Calls', true],
      ['strike-lanes_Puts', 'Puts', true],
      ['strike-lanes_Total', 'Total', true],
    ]);
    expect(cleanIndicatorDefault('strike-lanes', { params: { merge: 1 } }, [])?.params).toEqual({ merge: 1 });
  });

  it('starts IV Term Structure top right with paint-only ATM IV, Risk reversal and Background rows', () => {
    const spec = defaultIndicator('iv-term-structure');
    expect(spec.params).toEqual({ position: 1 });
    expect(indicatorTitle(spec)).toBe('IV Term Structure');
    expect(plotRowsBuiltin(spec).map((r) => [r.key, r.title, r.paintOnly])).toEqual([
      ['iv-term-structure_ATM IV', 'ATM IV', true],
      ['iv-term-structure_Risk reversal', 'Risk reversal', true],
      ['iv-term-structure_Background', 'Background', true],
    ]);
    expect(cleanIndicatorDefault('iv-term-structure', { params: { position: 4 } }, [])?.params).toEqual({ position: 1 });
  });

  it('starts IV Smile on the nearest expiry with paint-only Smile and Forward rows', () => {
    const spec = defaultIndicator('iv-smile');
    expect(spec.params).toEqual({ expiry: 0 });
    expect(indicatorTitle(spec)).toContain('IV Smile');
    expect(plotRowsBuiltin(spec).map((r) => [r.key, r.title, r.paintOnly])).toEqual([
      ['iv-smile_Smile', 'Smile', true],
      ['iv-smile_Forward', 'Forward', true],
    ]);
    expect(cleanIndicatorDefault('iv-smile', { params: { expiry: 7 } }, [])?.params).toEqual({ expiry: 7 });
    expect(cleanIndicatorDefault('iv-smile', { params: { expiry: 9 } }, [])?.params).toEqual({ expiry: 0 });
  });

  it('gives Exposure History three line rows, broken at gaps, and no inputs', () => {
    expect(defaultIndicator('exposure-history').params).toEqual({});
    expect(plotRowsBuiltin(defaultIndicator('exposure-history')).map((r) => [r.title, r.type, r.paintOnly])).toEqual([
      ['Total', 'linebr', undefined],
      ['Above spot', 'linebr', undefined],
      ['Below spot', 'linebr', undefined],
    ]);
  });
});

describe('volatility history studies', () => {
  it('give one line broken at gaps and no inputs, the risk reversal with a row for its zero line', () => {
    const rows = (kind: 'implied-volatility' | 'risk-reversal-skew') => plotRowsBuiltin(defaultIndicator(kind)).map((r) => [r.title, r.type, r.hline, r.width, r.lineStyle]);
    expect(defaultIndicator('implied-volatility').params).toEqual({});
    expect(defaultIndicator('risk-reversal-skew').params).toEqual({});
    expect(rows('implied-volatility')).toEqual([['ATM IV', 'linebr', false, 2, 'solid']]);
    expect(rows('risk-reversal-skew')).toEqual([
      ['25Δ RR', 'linebr', false, 2, 'solid'],
      ['Zero line', 'line', true, 1, 'dashed'],
    ]);
  });
});

describe('options flow studies', () => {
  it('starts Flow by Strike on the right, with a Bullish and a Bearish colour row', () => {
    expect(defaultIndicator('flow-by-strike').params).toEqual({ side: 0 });
    expect(plotRowsBuiltin(defaultIndicator('flow-by-strike')).map((r) => [r.title, r.paintOnly])).toEqual([['Bullish', true], ['Bearish', true]]);
  });

  it('gives Net Flow one line row and no inputs', () => {
    expect(defaultIndicator('net-flow').params).toEqual({});
    expect(plotRowsBuiltin(defaultIndicator('net-flow')).map((r) => [r.key, r.title, r.type, r.paintOnly])).toEqual([['net-flow_Net flow', 'Net flow', 'line', undefined]]);
  });
});

describe('order book heatmap', () => {
  it('survives sanitising with its Heat row, and has that one colour row', () => {
    const style = { plots: { 'order-book-heatmap_Heat': { color: '#112233', visible: false } } };
    const spec = { ...defaultIndicator('order-book-heatmap'), style };
    expect(spec.params).toEqual({});
    expect(sanitizeIndicatorSpecs([spec], [])[0]).toMatchObject({ kind: 'order-book-heatmap', style });
    expect(sanitizeIndicatorDefaults({ 'order-book-heatmap': { params: {}, style } }, [])['order-book-heatmap']).toMatchObject({ style });
    expect(plotRowsBuiltin(spec).map((r) => [r.title, r.paintOnly])).toEqual([['Heat', true]]);
    expect(computeIndicator(spec, [])).toEqual([]);
  });
});

describe('params added after a set was saved', () => {
  it('keep the old meaning (Auto) in a saved default, a template and an indicator it is applied to', () => {
    const clean = cleanIndicatorDefault('vwap', { params: { rolling: 30 } }, [])!;
    expect(clean.params).toMatchObject({ anchor: 0, source: 0, display: 0, byDirection: 0, bands: 0, rolling: 30 });
    expect(defaultIndicator('vwap', { params: { rolling: 30 } }).params.anchor).toBe(0);
    const fresh = defaultIndicator('vwap');
    expect(applyTemplate(fresh, { name: 'Old', params: { rolling: 30 } }).params).toMatchObject({ anchor: 0, rolling: 30 });
    expect(resetIndicator(fresh, { params: { rolling: 30 } }).params.anchor).toBe(0);
    expect(resetIndicator(fresh, null).params.anchor).toBe(1);
  });

  it('count an indicator that lacks them as matching a template of them', () => {
    const old = { ...defaultIndicator('vwap'), params: { rolling: 30 } };
    expect(matchesTemplate(old, cleanIndicatorTemplate('vwap', { name: 'Old', params: { rolling: 30 } }, [])!)).toBe(true);
    expect(matchesTemplate(old, templateOf(defaultIndicator('vwap'), 'New'))).toBe(false);
  });

  it('round and clamp bools and colours, and drop a bad choice', () => {
    const clean = cleanIndicatorDefault('vwap', { params: { anchor: 42, source: 1.5, byDirection: 3, bands: 0.6, rising: -5, falling: 2 ** 30, band1: 1.25, momentum: 4.6 } }, [])!;
    expect(clean.params).toMatchObject({ anchor: 0, source: 0, byDirection: 1, bands: 1, rising: 0, falling: 0xffffff, band1: 1.25, momentum: 5 });
  });
});
