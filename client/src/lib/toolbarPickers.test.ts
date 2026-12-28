import { describe, expect, it } from 'vitest';
import { getTool } from '../components/chart/tools';
import {
  RECENT_COLORS_MAX,
  SWATCHES,
  addRecentColor,
  clampWidth,
  parseWidth,
  pickerFields,
  recentColorIndex,
  removeRecentColor,
  sanitizeRecentColors,
  stepWidth,
  widthChoices,
  withStyleValue,
} from './toolbarPickers';
import { theme } from './theme';

const fieldsOf = (id: string) => pickerFields(getTool(id)?.settings);
const keys = (id: string) => Object.keys(fieldsOf(id)).sort();

describe('pickerFields', () => {
  it('gives a trend line colour, width and line style', () => {
    expect(keys('trendLine')).toEqual(['color', 'lineStyle', 'width']);
  });
  it('gives a tool only the fields it declares', () => {
    const declared = new Set((getTool('horizontalLine')?.settings ?? []).map((f) => f.kind));
    expect(keys('horizontalLine')).toEqual((['color', 'lineStyle', 'width'] as const).filter((k) => declared.has(k)).sort());
    const text = new Set((getTool('text')?.settings ?? []).map((f) => f.kind));
    expect('lineStyle' in fieldsOf('text')).toBe(text.has('lineStyle'));
  });
  it('gives no picker to a tool without settings', () => {
    expect(pickerFields(undefined)).toEqual({});
    expect(pickerFields([])).toEqual({});
  });
  it('takes the first field of a kind', () => {
    const f = (key: string) => ({ key, label: key, kind: 'color' as const, tab: 'style' as const, default: 'accent' });
    expect(pickerFields([f('a'), f('b')]).color?.key).toBe('a');
  });
});

describe('widthChoices', () => {
  it('runs from the minimum to the maximum in whole steps', () => {
    expect(widthChoices({ min: 0.5, max: 10 })).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(widthChoices({ min: 1, max: 4 })).toEqual([1, 2, 3, 4]);
  });
});

describe('withStyleValue', () => {
  it('sets one key and keeps the others', () => {
    expect(withStyleValue({ width: 2, color: 'red' }, 'width', 3)).toEqual({ width: 3, color: 'red' });
    expect(withStyleValue(undefined, 'width', 3)).toEqual({ width: 3 });
  });
});

describe('recent colours', () => {
  it('adds at the front and moves one already there, in any spelling', () => {
    expect(addRecentColor(['red', 'green'], '#112233')).toEqual(['#112233', 'red', 'green']);
    expect(addRecentColor(['red', 'green'], 'green')).toEqual(['green', 'red']);
    expect(addRecentColor(['red', '#aabbcc'], '#AABBCC')).toEqual(['#AABBCC', 'red']);
    expect(addRecentColor(['red', 'green'], theme.green)).toEqual([theme.green, 'red']);
  });
  it('drops the oldest at the cap', () => {
    const full = Array.from({ length: RECENT_COLORS_MAX }, (_, i) => `#00000${i}`);
    const next = addRecentColor(full, '#ffffff');
    expect(next).toHaveLength(RECENT_COLORS_MAX);
    expect(next[0]).toBe('#ffffff');
    expect(next).not.toContain(full[RECENT_COLORS_MAX - 1]);
  });
  it('finds the swatch of a colour: the same value before the same colour', () => {
    expect(recentColorIndex([theme.green, 'green'], 'green')).toBe(1);
    expect(recentColorIndex(['red', 'green'], theme.green)).toBe(1);
    expect(recentColorIndex(['red'], '#010203')).toBe(-1);
    expect(recentColorIndex(['red'], undefined)).toBe(-1);
  });
  it('removes the matching swatch, never the last one', () => {
    expect(removeRecentColor(['red', 'green'], 'red')).toEqual(['green']);
    expect(removeRecentColor(['red', 'green'], '#010203')).toEqual(['red', 'green']);
    expect(removeRecentColor(['red'], 'red')).toEqual(['red']);
  });
  it('sanitises: valid colours only, no repeats, capped, else the theme swatches', () => {
    expect(sanitizeRecentColors(['red', 'bogus', 3, null, 'red', '#123456'])).toEqual(['red', '#123456']);
    expect(sanitizeRecentColors(Array.from({ length: 12 }, (_, i) => `#0000${10 + i}`))).toHaveLength(RECENT_COLORS_MAX);
    for (const bad of [undefined, null, 'red', {}, [], ['bogus']]) expect(sanitizeRecentColors(bad)).toEqual([...SWATCHES]);
  });
});

describe('width stepping', () => {
  const field = { min: 0.5, max: 10, step: 0.5 };
  it('clamps to the range and rounds to the step', () => {
    expect(clampWidth(field, 0)).toBe(0.5);
    expect(clampWidth(field, 99)).toBe(10);
    expect(clampWidth(field, 1.3)).toBe(1.5);
    expect(clampWidth(field, 1.2)).toBe(1);
    expect(clampWidth({ min: 5, max: 40, step: 0.5 }, 1)).toBe(5);
  });
  it('steps up and down, stopping at the edges', () => {
    expect(stepWidth(field, 1.5, 1)).toBe(2);
    expect(stepWidth(field, 1.5, -1)).toBe(1);
    expect(stepWidth(field, 1.3, 1)).toBe(1.5);
    expect(stepWidth(field, 1.3, -1)).toBe(1);
    expect(stepWidth(field, 10, 1)).toBe(10);
    expect(stepWidth(field, 0.5, -1)).toBe(0.5);
  });
  it('parses typed text, refusing what is not a number', () => {
    expect(parseWidth(field, ' 3.2 ')).toBe(3);
    expect(parseWidth(field, '50')).toBe(10);
    for (const bad of ['', '  ', 'abc', '2px', 'Infinity']) expect(parseWidth(field, bad)).toBeNull();
  });
});
