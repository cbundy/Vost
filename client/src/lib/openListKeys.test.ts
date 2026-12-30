import { describe, expect, it, vi } from 'vitest';
import { keepListKeys } from './openListKeys';

describe('keys pressed in an open dropdown list', () => {
  /** Runs the registered listener on a target whose closest() answers only for the selectors it sits under. */
  const press = (under: string | null) => {
    let listener: ((ev: unknown) => void) | undefined;
    let capture: unknown;
    keepListKeys({
      addEventListener: (type: string, fn: unknown, useCapture: unknown) => {
        if (type !== 'keydown') throw new Error(type);
        listener = fn as (ev: unknown) => void;
        capture = useCapture;
      },
    } as never);
    const stop = vi.fn();
    const preventDefault = vi.fn();
    listener!({ key: 'Escape', target: { closest: (q: string) => (q === under ? {} : null) }, stopImmediatePropagation: stop, preventDefault });
    return { stop, preventDefault, capture };
  };

  it('stops a key from an option before any other listener, leaving the browser to act on it', () => {
    const r = press('select option');
    expect(r.capture).toBe(true);
    expect(r.stop).toHaveBeenCalledOnce();
    expect(r.preventDefault).not.toHaveBeenCalled();
  });

  it('lets every other key through', () => {
    expect(press(null).stop).not.toHaveBeenCalled();
  });
});
