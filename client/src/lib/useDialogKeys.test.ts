import { describe, expect, it } from 'vitest';
import { takesKey, type KeyLayer } from './useDialogKeys';

describe('takesKey', () => {
  const drawer: KeyLayer = {};
  const view: KeyLayer = { escapeOnly: true };
  const menu: KeyLayer = {};

  it('gives Escape to a view over the drawer and leaves Tab with the drawer', () => {
    const layers = [drawer, view];
    expect(takesKey(layers, view, 'Escape')).toBe(true);
    expect(takesKey(layers, drawer, 'Escape')).toBe(false);
    expect(takesKey(layers, drawer, 'Tab')).toBe(true);
    expect(takesKey(layers, view, 'Tab')).toBe(false);
  });
  it('gives every key to a menu open over the view', () => {
    const layers = [drawer, view, menu];
    for (const key of ['Escape', 'Tab']) {
      expect(takesKey(layers, menu, key)).toBe(true);
      expect(takesKey(layers, view, key)).toBe(false);
      expect(takesKey(layers, drawer, key)).toBe(false);
    }
  });
});
