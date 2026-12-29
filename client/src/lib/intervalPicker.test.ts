import { describe, expect, it } from 'vitest';
import type { Timeframe } from '../../../shared/market.ts';
import type { Source } from '../../../shared/timeframes.ts';
import { validateNewInterval } from './customTimeframes';
import {
  cellState,
  GRID_ROWS,
  intervalName,
  listGroups,
  parseTyped,
  QUICK_GRID,
  RANGE_REASON,
  RANGE_ROW,
  sanitizeIntervalFavorites,
  SECONDS_REASON,
  tapeState,
  TICK_REASON,
  TICK_ROW,
  type IntervalCell,
} from './intervalPicker';
import type { DataProvider } from './providers/http';

const provider = (name: string, timeframes: Timeframe[], builtTimeframes: Timeframe[] = [], offline = false) =>
  ({ id: name.toLowerCase(), name, timeframes, builtTimeframes, offline }) as unknown as DataProvider;

const ALL: Timeframe[] = ['1m', '5m', '15m', '30m', '1h', '4h', '1d', '1w', '1M'];
const native = provider('Binance', ALL);
const building = provider('Coinbase', ALL, ['30m', '4h', '1w', '1M']);
const demo = provider('Demo', ALL, [], true);
const coarse = provider('Daily', ['1d', '1w']);

const cells = [...QUICK_GRID, ...GRID_ROWS.flatMap((r) => r.cells), ...RANGE_ROW.cells, ...TICK_ROW.cells];
const cell = (key: string): IntervalCell => cells.find((c) => c.key === key)!;
const state = (p: DataProvider, key: string, source: Source = 'native') => cellState(p, cell(key), source);
const enabled = (p: DataProvider, source: Source = 'native') => cells.filter((c) => cellState(p, c, source).enabled).map((c) => c.key);
const TIME_KEYS = ['1m', '5m', '15m', '30m', '1h', '4h', '1d', '1w', '2m', '3m', '10m', '45m', '90m', '2h', '6h', '8h', '12h', '3d', '1M', '3M', '6M', '12M'];

describe('the grid', () => {
  it('has the rows of the video', () => {
    expect(QUICK_GRID.map((c) => c.label)).toEqual(['1m', '5m', '15m', '30m', '1h', '4h', '1d', '1w']);
    expect(GRID_ROWS.map((r) => [r.letter, ...r.cells.map((c) => c.label)])).toEqual([
      ['s', '1', '5', '15', '30'],
      ['m', '2', '3', '10', '45', '90'],
      ['h', '2', '6', '8', '12'],
      ['d', '3', '1M', '3M', '6M', '1Y'],
    ]);
    expect([RANGE_ROW, TICK_ROW].map((r) => [r.letter, ...r.cells.map((c) => c.label)])).toEqual([
      ['R', '1', '10', '100', '1000'],
      ['T', '1', '10', '100', '1000'],
    ]);
  });

  it('shows 12 months as 1Y', () => {
    const year = cell('12M');
    expect(year).toMatchObject({ label: '1Y', interval: '12M' });
  });

  it('enables every time interval on a provider whose timeframes nest into them, built ones named', () => {
    expect(enabled(native)).toEqual(TIME_KEYS);
    expect(state(native, '1h')).toEqual({ enabled: true, interval: '1h', base: null });
    expect(state(native, '2h')).toEqual({ enabled: true, interval: '2h', base: '1h' });
    expect(state(native, '12M')).toEqual({ enabled: true, interval: '12M', base: '1M' });
  });

  it('builds from the next lower timeframe with Build on', () => {
    expect(state(building, '4h')).toMatchObject({ base: '1h' });
    expect(state(building, '1h')).toMatchObject({ base: null });
    expect(state(building, '1h', 'built')).toMatchObject({ base: '15m' });
    expect(enabled(building, 'built')).toEqual(TIME_KEYS);
  });

  it('enables every time interval on the offline demo, none of them built', () => {
    expect(enabled(demo)).toEqual(TIME_KEYS);
    expect(state(demo, '45m')).toEqual({ enabled: true, interval: '45m', base: null });
  });

  it('disables what a coarse provider cannot serve or build, naming it', () => {
    expect(enabled(coarse)).toEqual(['1d', '1w', '3d', '1M', '3M', '6M', '12M']);
    expect(state(coarse, '1h')).toEqual({ enabled: false, reason: 'Daily cannot serve or build 1h.' });
    expect(state(coarse, '90m')).toEqual({ enabled: false, reason: 'Daily cannot serve or build 90m.' });
  });

  it('disables seconds, range and tick bars on every provider, saying why', () => {
    for (const p of [native, building, demo, coarse]) {
      expect(state(p, '5s')).toEqual({ enabled: false, reason: SECONDS_REASON });
      expect(state(p, '10R')).toEqual({ enabled: false, reason: RANGE_REASON });
      expect(state(p, '10T')).toEqual({ enabled: false, reason: TICK_REASON });
    }
  });
});

describe('typing an interval', () => {
  const typed = (text: string, p = native) => {
    const t = parseTyped(text);
    return 'error' in t ? t : validateNewInterval(t.n, t.unit, p, []);
  };

  it('reads digits then a unit', () => {
    expect(parseTyped('1m')).toEqual({ n: 1, unit: 'm' });
    expect(parseTyped('125m')).toEqual({ n: 125, unit: 'm' });
    expect(parseTyped('2h')).toEqual({ n: 2, unit: 'h' });
    expect(parseTyped('2H')).toEqual({ n: 2, unit: 'h' });
    expect(parseTyped('3M')).toEqual({ n: 3, unit: 'M' });
    expect(typed('125m')).toEqual({ interval: '125m', base: '5m' });
    expect(typed('120m')).toMatchObject({ interval: '2h' });
  });

  it('asks for what is missing and refuses range bars', () => {
    expect(parseTyped('90')).toEqual({ error: 'Add a unit: m, h, d, w or M.' });
    expect(parseTyped('')).toEqual({ error: 'Type a number, then a unit: m, h, d, w or M.' });
    expect(parseTyped('5R')).toEqual({ error: RANGE_REASON });
    expect(parseTyped('125r')).toEqual({ error: RANGE_REASON });
  });

  it('leaves the limits to validateNewInterval', () => {
    expect(typed('0m')).toEqual({ error: 'Enter a whole number of 1 or more.' });
    expect(typed('2000m')).toEqual({ error: 'Minutes go up to 1440.' });
    expect(typed('1m', coarse)).toEqual({ error: 'Daily cannot build 1m.' });
  });
});

describe('the list', () => {
  it('names intervals in full', () => {
    expect(['1m', '5m', '1h', '2h', '1d', '1w', '1M', '12M'].map((iv) => intervalName(iv as '1m'))).toEqual([
      '1 minute', '5 minutes', '1 hour', '2 hours', '1 day', '1 week', '1 month', '12 months',
    ]);
  });

  it("groups the provider's and the saved intervals by unit, seconds disabled, empty groups left out", () => {
    const groups = listGroups(native, ['2h', '10m', '3d'], 'native', '1h');
    expect(groups.map((g) => [g.title, g.entries.map((e) => e.name)])).toEqual([
      ['Seconds', ['1 second', '5 seconds', '15 seconds', '30 seconds']],
      ['Minutes', ['1 minute', '5 minutes', '10 minutes', '15 minutes', '30 minutes']],
      ['Hours', ['1 hour', '2 hours', '4 hours']],
      ['Days', ['1 day', '3 days']],
      ['Weeks', ['1 week']],
      ['Months', ['1 month']],
    ]);
    expect(groups[0].entries.every((e) => !e.state.enabled)).toBe(true);
    expect(groups[2].entries.map((e) => e.custom)).toEqual([false, true, false]);
    expect(listGroups(coarse, [], 'native', '1d').map((g) => g.title)).toEqual(['Seconds', 'Days', 'Weeks']);
  });

  it('includes a current interval that is neither served nor saved', () => {
    const hours = listGroups(native, [], 'native', '8h').find((g) => g.title === 'Hours')!.entries;
    expect(hours.map((e) => [e.key, e.custom])).toEqual([['1h', false], ['4h', false], ['8h', false]]);
  });
});

describe('favourites', () => {
  it('default to 1m and 1h when nothing usable is saved', () => {
    expect(sanitizeIntervalFavorites(undefined)).toEqual(['1m', '1h']);
    expect(sanitizeIntervalFavorites('1d')).toEqual(['1m', '1h']);
  });
  it('drop junk, non-canonical values and duplicates, and keep an emptied list empty', () => {
    expect(sanitizeIntervalFavorites(['1d', 7, 'nope', '120m', '1d', '2h', null, '5s'])).toEqual(['1d', '2h']);
    expect(sanitizeIntervalFavorites([])).toEqual([]);
  });
  it('keep at most 8', () => {
    expect(sanitizeIntervalFavorites(['1m', '2m', '3m', '4m', '5m', '6m', '7m', '8m', '9m', '10m'])).toEqual(['1m', '2m', '3m', '4m', '5m', '6m', '7m', '8m']);
  });
});

describe('tapeState', () => {
  it('is enabled on a market with order flow and says why elsewhere', () => {
    expect(tapeState('binance')).toEqual({ enabled: true });
    expect(tapeState('hyperliquid-spot')).toEqual({ enabled: true });
    for (const id of ['demo', 'yahoo', 'dataset']) expect(tapeState(id)).toEqual({ enabled: false, reason: 'No order flow for this market' });
  });
});
