import { describe, expect, it } from 'vitest';
import { symbolKeyAction, type SymbolKeyEvent } from './symbolKey';

const free = { editable: false, blocked: false };
const key = (k: string, more: Partial<SymbolKeyEvent> = {}): SymbolKeyEvent => ({ key: k, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...more });

describe('symbolKeyAction', () => {
  it.each(['a', 'z', 'E', '0', '7', 'é', 'Ж'])('starts a search with %s', (k) => {
    expect(symbolKeyAction(key(k), free)).toBe(k);
  });

  it('allows Shift, for capitals', () => {
    expect(symbolKeyAction(key('E', { shiftKey: true }), free)).toBe('E');
  });

  it.each(['.', ',', '/', '-', '+', '?', ':', ' ', 'Enter', 'Escape', 'Backspace', 'Delete', 'Tab', 'F1', 'ArrowDown', 'Shift', 'Dead', 'Process'])('leaves %j alone', (k) => {
    expect(symbolKeyAction(key(k), free)).toBeNull();
  });

  // Every combination with at least one of Ctrl, Cmd or Alt (Alt+T stays the trend line).
  it.each(Array.from({ length: 16 }, (_, m) => m).filter((m) => m & 7))('leaves modifier combination %i alone', (m) => {
    const mods = { ctrlKey: !!(m & 1), metaKey: !!(m & 2), altKey: !!(m & 4), shiftKey: !!(m & 8) };
    for (const k of ['a', 't', '1']) expect(symbolKeyAction(key(k, mods), free)).toBeNull();
  });

  it.each(['repeat', 'isComposing', 'defaultPrevented'] as const)('ignores a key that is %s', (flag) => {
    expect(symbolKeyAction(key('a', { [flag]: true }), free)).toBeNull();
  });

  it.each(['editable', 'blocked'] as const)('ignores a key when %s', (flag) => {
    expect(symbolKeyAction(key('a'), { ...free, [flag]: true })).toBeNull();
  });
});
