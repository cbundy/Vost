import { describe, expect, it } from 'vitest';
import { paletteKeyAction } from './paletteKey';

const press = (mods: Partial<{ ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean; repeat: boolean }>, key = 'k') => ({
  key,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  altKey: false,
  ...mods,
});

describe('command palette chord', () => {
  it('is Ctrl+K, or Cmd+K on a Mac, also with caps lock on', () => {
    expect(paletteKeyAction(press({ ctrlKey: true }), false)).toBe(true);
    expect(paletteKeyAction(press({ metaKey: true }), true)).toBe(true);
    expect(paletteKeyAction(press({ ctrlKey: true }, 'K'), false)).toBe(true);
  });

  it('is nothing else', () => {
    expect(paletteKeyAction(press({ ctrlKey: true, shiftKey: true }, 'K'), false)).toBe(false);
    expect(paletteKeyAction(press({ ctrlKey: true, altKey: true }), false)).toBe(false);
    expect(paletteKeyAction(press({ altKey: true }), false)).toBe(false);
    expect(paletteKeyAction(press({}), false)).toBe(false);
    expect(paletteKeyAction(press({ ctrlKey: true, repeat: true }), false)).toBe(false);
    expect(paletteKeyAction(press({ metaKey: true }), false)).toBe(false);
    // Ctrl+K on a Mac belongs to the editor.
    expect(paletteKeyAction(press({ ctrlKey: true }), true)).toBe(false);
  });
});
