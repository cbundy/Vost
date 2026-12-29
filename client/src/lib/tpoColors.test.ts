import { describe, expect, it } from 'vitest';
import { blockPosition, cellColor, COLOR_SCHEMES, DEFAULT_SCHEME, letterInk, paletteOf, sessionSpan, type CellColorInput, type SchemeColors } from './tpoColors';

const FOUR: SchemeColors = ['#000001', '#000002', '#000003', '#000004'];
const input = (patch: Partial<CellColorInput>): CellColorInput => ({ mode: 'period', colors: FOUR, block: 0, sessionBlocks: 48, row: 0, poc: 0, rowCount: 1, sessionIndex: 0, perSession: false, ...patch });
const step = (patch: Partial<CellColorInput>) => FOUR.indexOf(cellColor(input(patch))) ;

describe('the colour schemes', () => {
  it('are two dozen of four colours each, named and apart', () => {
    expect(COLOR_SCHEMES).toHaveLength(24);
    for (const s of COLOR_SCHEMES) expect(s.colors.every((c) => /^#[0-9a-f]{6}$/.test(c)) && s.colors.length === 4).toBe(true);
    expect(new Set(COLOR_SCHEMES.map((s) => s.value)).size).toBe(24);
    expect(new Set(COLOR_SCHEMES.map((s) => s.colors.join())).size).toBe(24);
    expect(COLOR_SCHEMES[0].label).toBe('Scheme 1');
  });

  it('give the default the three colours the profiles had, at the blocks that had them', () => {
    const colors = paletteOf({ colorScheme: DEFAULT_SCHEME, customColorsOn: false, customColors: null });
    expect([0, 30, 45].map((block) => cellColor(input({ colors, block })))).toEqual(['#c65d10', '#ab8011', '#d0a215']);
  });

  it('give way to custom colours only while they are switched on', () => {
    expect(paletteOf({ colorScheme: 'scheme-1', customColorsOn: true, customColors: FOUR })).toBe(FOUR);
    expect(paletteOf({ colorScheme: 'scheme-1', customColorsOn: false, customColors: FOUR })).toBe(COLOR_SCHEMES[0].colors);
  });
});

describe('cellColor', () => {
  it('spreads a session\'s blocks evenly over the colours in Period mode', () => {
    expect([0, 11, 12, 23, 24, 35, 36, 47].map((block) => step({ block }))).toEqual([0, 0, 1, 1, 2, 2, 3, 3]);
    expect([0, 12].map((block) => step({ block, sessionBlocks: 13 }))).toEqual([0, 3]);
    expect(step({ block: 0, sessionBlocks: 1 })).toBe(0);
  });

  it('colours a row by its distance from the POC in Gradient mode, each side to its own edge', () => {
    const of = (row: number) => step({ mode: 'gradient', row, poc: 3, rowCount: 10, block: 40 });
    expect([3, 4, 5, 7, 9].map(of)).toEqual([0, 1, 1, 2, 3]);
    expect([2, 1, 0].map(of)).toEqual([1, 2, 3]);
    expect(step({ mode: 'gradient', row: 0, poc: 0, rowCount: 1 })).toBe(0);
  });

  it('starts each session one colour further along when asked', () => {
    expect([0, 1, 2, 3, 4].map((sessionIndex) => step({ perSession: true, sessionIndex }))).toEqual([0, 1, 2, 3, 0]);
    expect(step({ perSession: true, sessionIndex: 1, block: 47 })).toBe(0);
    expect(step({ perSession: false, sessionIndex: 3 })).toBe(0);
  });
});

describe('a session\'s span', () => {
  const sessions = (...indices: number[][]) => indices.map((s) => ({ blocks: s.map((index) => ({ index })) }));

  it('is taken over every profile, so that a running session matches the finished ones', () => {
    expect(sessionSpan(sessions([0, 1, 47], [0, 1]), 0)).toEqual({ first: 0, count: 48 });
    expect(sessionSpan(sessions([-2, 3]), 0)).toEqual({ first: -2, count: 6 });
    expect(sessionSpan([], 0)).toEqual({ first: 0, count: 1 });
  });

  it('is counted from each profile\'s start where sessions are cut', () => {
    expect([0, 3, 4, 9].map((i) => blockPosition(i, 4))).toEqual([0, 3, 0, 1]);
    expect(sessionSpan(sessions([0, 1, 2, 3], [4, 5]), 4)).toEqual({ first: 0, count: 4 });
  });
});

describe('letterInk', () => {
  it('writes dark on the default fills and light on the darkest', () => {
    for (const fill of ['#c65d10', '#ab8011', '#d0a215']) expect(letterInk(fill)).toBe('#14141a');
    expect(letterInk('#151515')).toBe('#f5f5f5');
  });
});
