import { describe, expect, it } from 'vitest';
import { addAll, emptyPress, inBox, normalizeRect, only, prune, toggle } from './drawingSelection';

describe('selection list', () => {
  it('toggle adds at the end and removes, keeping order', () => {
    expect(toggle(['a'], 'b')).toEqual(['a', 'b']);
    expect(toggle(['a', 'b', 'c'], 'b')).toEqual(['a', 'c']);
    expect(toggle([], 'a')).toEqual(['a']);
  });
  it('only and addAll', () => {
    expect(only('x')).toEqual(['x']);
    expect(addAll(['a', 'b'], ['b', 'c', 'd'])).toEqual(['a', 'b', 'c', 'd']);
  });
  it('prune drops ids that are gone and keeps the same list when none is', () => {
    const sel = ['a', 'b', 'c'];
    expect(prune(sel, [{ id: 'a' }, { id: 'c' }])).toEqual(['a', 'c']);
    expect(prune(sel, [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }])).toBe(sel);
  });
});

describe('press on empty chart', () => {
  const press = (keys: string, c: Partial<{ touch: boolean; mac: boolean; ready: boolean }> = {}) =>
    emptyPress(
      { shiftKey: keys.includes('shift'), ctrlKey: keys.includes('ctrl'), metaKey: keys.includes('meta') },
      { touch: false, mac: false, ready: true, ...c },
    );
  it('Shift alone measures', () => {
    expect(press('shift')).toBe('measure');
    expect(press('shift', { mac: true })).toBe('measure');
  });
  it('Ctrl, or Cmd on a Mac, draws the selection box, with or without Shift', () => {
    expect(press('ctrl')).toBe('box');
    expect(press('ctrl shift')).toBe('box');
    expect(press('meta', { mac: true })).toBe('box');
    expect(press('meta shift', { mac: true })).toBe('box');
  });
  it('the other platform\'s key is not the box', () => {
    expect(press('ctrl', { mac: true })).toBeNull();
    expect(press('meta')).toBeNull();
    expect(press('ctrl shift', { mac: true })).toBe('measure');
    expect(press('meta shift')).toBe('measure');
  });
  it('a plain press, a touch press and a chart that is not ready start nothing', () => {
    expect(press('')).toBeNull();
    for (const keys of ['shift', 'ctrl', 'ctrl shift']) {
      expect(press(keys, { touch: true })).toBeNull();
      expect(press(keys, { ready: false })).toBeNull();
    }
  });
});

describe('box', () => {
  const rect = normalizeRect({ x: 10, y: 10 }, { x: 100, y: 100 });
  it('normalizes a box drawn in each of the four directions', () => {
    const want = { left: 10, top: 10, right: 100, bottom: 100 };
    expect(normalizeRect({ x: 10, y: 10 }, { x: 100, y: 100 })).toEqual(want);
    expect(normalizeRect({ x: 100, y: 10 }, { x: 10, y: 100 })).toEqual(want);
    expect(normalizeRect({ x: 10, y: 100 }, { x: 100, y: 10 })).toEqual(want);
    expect(normalizeRect({ x: 100, y: 100 }, { x: 10, y: 10 })).toEqual(want);
  });
  it('inBox needs every point inside', () => {
    expect(inBox([{ x: 20, y: 20 }, { x: 90, y: 90 }], rect)).toBe(true);
    expect(inBox([{ x: 20, y: 20 }, { x: 120, y: 90 }], rect)).toBe(false);
    expect(inBox([], rect)).toBe(false);
  });
  it('ignoreX and ignoreY skip an axis', () => {
    const far = [{ x: 500, y: 50 }];
    expect(inBox(far, rect)).toBe(false);
    expect(inBox(far, rect, { ignoreX: true })).toBe(true);
    expect(inBox(far, rect, { ignoreY: true })).toBe(false);
    expect(inBox([{ x: 50, y: 500 }], rect, { ignoreY: true })).toBe(true);
    expect(inBox([{ x: 500, y: 500 }], rect, { ignoreX: true, ignoreY: true })).toBe(true);
  });
});
