import { describe, expect, it } from 'vitest';
import { legendValueText, paneLegendHtml, priceLegendRows } from './paneLegend';
import { defaultIndicator, INDICATOR_META, isSubPaneKind, type IndicatorKind, type IndicatorSpec } from './indicatorCompute';
import type { PineRunState } from '../state/chart';

describe('paneLegendHtml', () => {
  it('shows the name, its parameters and each entry in its colour', () => {
    const html = paneLegendHtml({
      name: 'MACD',
      params: ['12', '26', '9'],
      entries: [
        { title: 'MACD', color: '#3b82f6', value: 1.5 },
        { title: 'Signal', color: '#f97316', value: -0.25 },
      ],
    });
    expect(html).toContain('<span class="pane-legend-title">MACD</span>');
    expect(html).toContain('<span class="pane-legend-params">12 26 9</span>');
    expect(html).toContain('style="color:#3b82f6"><span class="pane-legend-plot">MACD</span> <b>1.50</b>');
    expect(html).toContain('style="color:#f97316"><span class="pane-legend-plot">Signal</span> <b>-0.2500</b>');
  });

  it('shows a plain dash for na and omits params when there are none', () => {
    const html = paneLegendHtml({ name: 'X', params: [], entries: [{ title: 'a', color: 'red', value: null }] });
    expect(html).toContain('<b>-</b>');
    expect(html).not.toContain('pane-legend-params');
  });

  it('lists a plot with an empty title by value only', () => {
    const html = paneLegendHtml({ name: 'X', params: [], entries: [{ title: '', color: 'red', value: 70 }] });
    expect(html).not.toContain('pane-legend-plot');
    expect(html).toContain('<b>70.00</b>');
  });

  it('escapes names, params, titles and colours', () => {
    const html = paneLegendHtml({
      name: '<img src=x>',
      params: ['<i>'],
      entries: [{ title: '<b>bold</b>', color: '"><script>', value: 1 }],
    });
    expect(html).not.toContain('<img');
    expect(html).not.toContain('<b>bold');
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;b&gt;bold&lt;/b&gt;');
  });
});

const spec = (kind: Parameters<typeof defaultIndicator>[0], patch: Partial<IndicatorSpec> = {}): IndicatorSpec => ({ ...defaultIndicator(kind), ...patch });
const pineSource = (title: string) => `//@version=6\nindicator("${title}", overlay=true)\nplot(close)`;
const okRun = (plots: Array<{ pane: 'price' | 'separate' }>, inputs: Array<{ name: string; defval: unknown }> = []) =>
  ({ running: false, result: { ok: true, declaration: { title: 'Run title' }, inputs, plots } }) as unknown as PineRunState;

describe('Show indicator name in legend off', () => {
  it('leaves the title span out of a pane legend and keeps params and values', () => {
    const html = paneLegendHtml({ name: 'RSI', params: ['14'], nameHidden: true, entries: [{ title: '', color: 'red', value: 70 }] });
    expect(html).not.toContain('pane-legend-title');
    expect(html).not.toContain('RSI');
    expect(html).toContain('<span class="pane-legend-params">14</span>');
    expect(html).toContain('<b>70.00</b>');
  });

  it('marks the price pane row of a built-in, a Pine script and a hidden sub-pane indicator', () => {
    const off = { nameInLegend: false as const };
    const specs: IndicatorSpec[] = [
      { ...defaultIndicator('ema'), style: off },
      { ...defaultIndicator('pine'), style: off },
      { ...defaultIndicator('rsi'), visible: false, style: off },
      defaultIndicator('sma'),
    ];
    expect(priceLegendRows(specs, '1d', {}).map((r) => r.nameHidden)).toEqual([true, true, true, undefined]);
  });
});

describe('legendValueText', () => {
  it('shows na as a plain dash and volumes compactly', () => {
    expect(legendValueText(null)).toBe('-');
    expect(legendValueText(undefined)).toBe('-');
    expect(legendValueText(NaN)).toBe('-');
    expect(legendValueText(1.5)).toBe('1.50');
    expect(legendValueText(36940, true)).toBe('36.94K');
  });

  it('shows a fixed number of decimals when a precision is set', () => {
    expect(legendValueText(1234.5678, false, 0)).toBe('1,235');
    expect(legendValueText(1.5, false, 2)).toBe('1.50');
    expect(legendValueText(0.123456, false, 4)).toBe('0.1235');
    expect(legendValueText(36940, true, 1)).toBe('36,940.0');
    expect(legendValueText(null, false, 2)).toBe('-');
  });
});

describe('priceLegendRows with the inputs off in the status line', () => {
  it('names a built-in overlay by its short name, and hides params of a hidden sub-pane indicator and a Pine script', () => {
    const ema = spec('ema', { params: { length: 20 }, style: { inputsInStatusLine: false } });
    const bb = spec('bb', { style: { inputsInStatusLine: false } });
    const hiddenMacd = spec('macd', { visible: false, style: { inputsInStatusLine: false } });
    const pine = spec('pine', { source: pineSource('P'), inputs: { Fast: 5 }, style: { inputsInStatusLine: false } });
    const rows = priceLegendRows([ema, bb, hiddenMacd, pine], '1d', { [pine.id]: okRun([{ pane: 'price' }], [{ name: 'Fast', defval: 9 }]) });
    expect(rows.map((r) => [r.name, r.params])).toEqual([['EMA', []], ['BB', []], ['MACD', []], ['P', []]]);
  });
  it('keeps the title with its length when the inputs are on', () => {
    expect(priceLegendRows([spec('ema', { params: { length: 20 } })], '1d', {})[0].name).toBe('EMA 20');
  });
});

describe('priceLegendRows', () => {
  it('lists the price-pane indicators in list order: SMA, Volume, a Pine overlay', () => {
    const sma = spec('sma', { params: { length: 50 } });
    const vol = spec('volume');
    const pine = spec('pine', { source: pineSource('My overlay'), inputs: { Fast: 5 } });
    const runs = { [pine.id]: okRun([{ pane: 'price' }], [{ name: 'Fast', defval: 9 }, { name: 'Slow', defval: 21 }]) };
    const rows = priceLegendRows([sma, vol, pine], '1d', runs);
    expect(rows.map((r) => [r.id, r.name, r.params, r.hidden, r.pending])).toEqual([
      [sma.id, 'SMA 50', [], false, false],
      [vol.id, 'Volume', [], false, false],
      [pine.id, 'My overlay', ['5', '21'], false, false],
    ]);
  });

  it('keeps a hidden overlay in place, dimmed', () => {
    const a = spec('ema');
    const b = spec('sma', { visible: false });
    const c = spec('vwap');
    const rows = priceLegendRows([a, b, c], '1d', {});
    expect(rows.map((r) => [r.id, r.hidden])).toEqual([[a.id, false], [b.id, true], [c.id, false]]);
  });

  it('lists a hidden RSI or MACD on the price pane, and leaves a shown one to its own pane', () => {
    const rsi = spec('rsi', { visible: false });
    const macd = spec('macd');
    const hiddenMacd = spec('macd', { visible: false });
    const rows = priceLegendRows([rsi, macd, hiddenMacd], '1d', {});
    expect(rows.map((r) => [r.id, r.name, r.params, r.hidden])).toEqual([
      [rsi.id, 'RSI', ['14'], true],
      [hiddenMacd.id, 'MACD', ['12', '26', '9'], true],
    ]);
  });

  it('lists a hidden Exposure History on the price pane, and leaves a shown one to its own pane', () => {
    const shown = spec('exposure-history');
    const hidden = spec('exposure-history', { visible: false });
    const rows = priceLegendRows([shown, hidden], '1d', {});
    expect(rows.map((r) => [r.id, r.name, r.params, r.hidden])).toEqual([[hidden.id, 'Exposure History', [], true]]);
  });

  it('counts RSI, MACD, the history studies and Net Flow and DVOL alone as sub-pane kinds', () => {
    expect(Object.keys(INDICATOR_META).filter((k) => isSubPaneKind(k as IndicatorKind))).toEqual(['rsi', 'macd', 'exposure-history', 'implied-volatility', 'risk-reversal-skew', 'net-flow', 'dvol']);
  });

  it('notes on the Flow by Strike row that its trade data is awaited, unless a shared note wins', () => {
    const flow = spec('flow-by-strike');
    const own = { [flow.id]: 'Options flow: awaiting Deribit trade data' };
    expect(priceLegendRows([flow], '1h', {}, null, null, own).map((r) => [r.name, r.note])).toEqual([['Flow by Strike', own[flow.id]]]);
    expect(priceLegendRows([flow], '1h', {}, 'No options data for this symbol', null, own)[0].note).toBe('No options data for this symbol');
  });

  it('gives an interval that is not listed no row, hidden or not', () => {
    const off = spec('ema', { showOn: ['1d'] });
    const keep = spec('sma');
    expect(priceLegendRows([off, keep], '5m', {}).map((r) => r.id)).toEqual([keep.id]);
    expect(priceLegendRows([off, keep], '1d', {}).map((r) => r.id)).toEqual([off.id, keep.id]);
    // A hidden indicator that is also off for the interval has no row either: Show would draw nothing.
    const hiddenOff = spec('ema', { showOn: ['1d'], visible: false });
    expect(priceLegendRows([hiddenOff], '5m', {})).toEqual([]);
    expect(priceLegendRows([hiddenOff], '1d', {}).map((r) => r.hidden)).toEqual([true]);
  });

  it('shows a Pine script with a pending run by its source name and no values', () => {
    const p = spec('pine', { source: pineSource('Waiting one') });
    const [row] = priceLegendRows([p], '1d', { [p.id]: { running: true } });
    expect(row).toMatchObject({ name: 'Waiting one', params: [], pending: true, hidden: false });
    const [none] = priceLegendRows([p], '1d', {});
    expect(none.pending).toBe(true);
  });

  it('shows a failed run by name, and one failed script does not drop the others', () => {
    const bad = spec('pine', { source: pineSource('Broken one') });
    const good = spec('pine', { source: pineSource('Fine one') });
    const sma = spec('sma');
    const rows = priceLegendRows([bad, sma, good], '1d', {
      [bad.id]: { running: false, error: { message: 'x', line: 1, col: 1 } } as unknown as PineRunState,
      [good.id]: okRun([{ pane: 'price' }]),
    });
    expect(rows.map((r) => [r.name, r.pending])).toEqual([['Broken one', true], ['SMA 50', false], ['Fine one', false]]);
  });

  it('leaves a Pine script whose plots are all in its own pane to that pane, unless it is hidden', () => {
    const p = spec('pine', { source: pineSource('Own pane') });
    const runs = { [p.id]: okRun([{ pane: 'separate' }, { pane: 'separate' }]) };
    expect(priceLegendRows([p], '1d', runs)).toEqual([]);
    expect(priceLegendRows([{ ...p, visible: false }], '1d', runs).map((r) => r.hidden)).toEqual([true]);
    const mixed = { [p.id]: okRun([{ pane: 'price' }, { pane: 'separate' }]) };
    expect(priceLegendRows([p], '1d', mixed)).toHaveLength(1);
  });
});

describe('the VWAP legend', () => {
  const name = (params: Record<string, number>) => priceLegendRows([spec('vwap', { params })], '1d', {})[0].name;

  it('lists choices by label and leaves out bools, colours and hidden params', () => {
    expect(name(defaultIndicator('vwap').params)).toBe('VWAP Session Typical');
    expect(name({ rolling: 20 })).toBe('VWAP Auto 20');
    expect(name({ anchor: 7, source: 4, lookback: 30, display: 1, momentum: 5, byDirection: 1, rising: 255, bands: 1 })).toBe('VWAP Highest high Close 30 5 1 2 0');
  });

  it('is the bare name with the inputs off', () => {
    const style = { inputsInStatusLine: false };
    expect(priceLegendRows([spec('vwap', { style })], '1d', {})[0].name).toBe('VWAP');
  });
});

describe('the Volume Footprint legend row', () => {
  const wait = { elapsed: 3, retry: () => undefined, switchToCandle: () => undefined };
  const rows = (footprint: Parameters<typeof priceLegendRows>[6]) => priceLegendRows([spec('ema')], '1m', {}, null, null, {}, footprint);

  it('follows the indicators, with a status chip and what the wait offers', () => {
    const [ema, row] = rows({ note: 'Waiting on network 3s', wait });
    expect(ema.chartType).toBeUndefined();
    expect(row).toEqual({ id: 'volume-footprint', kind: 'builtin', name: 'Volume Footprint', params: [], hidden: false, pending: false, chartType: true, settings: true, note: 'Waiting on network 3s', chip: true, wait });
  });

  it('says where the history stands once live trades arrive, the wait coming first', () => {
    const history = { chip: 'Since 2026-12-28 14:00', text: 'Footprint goes back.' };
    expect(rows({ note: null, history })[1]).toMatchObject({ note: history.chip, chip: true, history });
    expect(rows({ note: 'Waiting on network 3s', wait, history })[1]).toMatchObject({ note: 'Waiting on network 3s', wait, history });
  });

  it('offers its settings, as no other chart type row does', () => {
    expect(rows({ note: null }).map((r) => r.settings)).toEqual([undefined, true]);
  });

  it('has no chip once trades arrive, and nothing to open without order flow', () => {
    expect(rows({ note: null })[1]).not.toHaveProperty('note');
    const none = rows({ note: 'No order flow for this market' })[1];
    expect([none.note, none.chip, none.wait]).toEqual(['No order flow for this market', true, undefined]);
  });

  it('is absent while the chart type is another', () => {
    expect(rows(null).map((r) => r.name)).toEqual(['EMA 200']);
  });
});

describe('the Time Price Opportunity legend row', () => {
  const rows = (tpo: Parameters<typeof priceLegendRows>[7]) => priceLegendRows([spec('ema')], '1h', {}, null, null, {}, null, tpo);

  it('follows the indicators with no settings, its note a chip', () => {
    expect(rows({ note: 'Loading 30m blocks' })[1]).toEqual({ id: 'tpo', kind: 'builtin', name: 'Time Price Opportunity', params: [], hidden: false, pending: false, chartType: true, settings: true, note: 'Loading 30m blocks', chip: true });
    expect(rows({ note: null })[1]).not.toHaveProperty('note');
  });

  it('is absent while the chart type is another', () => {
    expect(rows(null).map((r) => r.name)).toEqual(['EMA 200']);
  });
});

describe('the pane legend of a money study', () => {
  const entries = [{ title: 'Total', color: '#a855f7', value: 54_400_000 }, { title: 'Below spot', color: '#f59e0b', value: -30_700_000 }, { title: 'Above spot', color: '#06b6d4', value: null }];
  const values = (html: string) => [...html.matchAll(/<b>(.*?)<\/b>/g)].map((m) => m[1]);

  it('writes compact money, unless decimals are asked for', () => {
    expect(values(paneLegendHtml({ name: 'Exposure History', params: [], entries, money: true }))).toEqual(['+$54.4M', '-$30.7M', '-']);
    expect(values(paneLegendHtml({ name: 'Exposure History', params: [], entries, money: true, precision: 0 }))[0]).toBe('54,400,000');
  });

  it('puts the note after the values, escaped, and nothing without one', () => {
    const html = paneLegendHtml({ name: 'Exposure History', params: [], entries, money: true, note: 'No <options> history' });
    expect(html.endsWith('<span class="pane-legend-note">No &lt;options&gt; history</span>')).toBe(true);
    expect(paneLegendHtml({ name: 'Exposure History', params: [], entries, note: null })).not.toContain('pane-legend-note');
  });
});

describe('priceLegendRows while the onchart indicators are hidden', () => {
  const rows = (specs: IndicatorSpec[], runs: Record<string, PineRunState> = {}) => priceLegendRows(specs, '1d', runs, 'No options data', null, {}, null, null, true);

  it('dims the on-chart rows, which keep their own hidden state and lose their note', () => {
    const shown = spec('ema');
    const off = spec('sma', { visible: false });
    const study = spec('flow-by-strike');
    expect(rows([shown, off, study]).map((r) => [r.id, r.hidden, r.concealed, r.note])).toEqual([
      [shown.id, false, true, undefined],
      [off.id, true, true, undefined],
      [study.id, false, true, undefined],
    ]);
  });

  it('leaves off-chart rows as they are', () => {
    const rsi = spec('rsi', { visible: false });
    const macd = spec('macd');
    const separate = spec('pine', { visible: false, source: pineSource('Osc') });
    const got = rows([rsi, macd, separate], { [separate.id]: okRun([{ pane: 'separate' }]) });
    expect(got.map((r) => [r.id, r.hidden, r.concealed])).toEqual([
      [rsi.id, true, undefined],
      [separate.id, true, undefined],
    ]);
  });

  it('dims nothing while the hide is off', () => {
    expect(priceLegendRows([spec('ema')], '1d', {})[0].concealed).toBeUndefined();
  });
});
