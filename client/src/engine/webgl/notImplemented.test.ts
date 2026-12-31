import { describe, expect, it, vi } from 'vitest';
import { guarded, notImplemented } from './notImplemented';

describe('a failing member', () => {
  it('names itself and its owner', () => {
    expect(notImplemented('chart.x', '#792')).toThrow('chart.x is not implemented yet in the WebGL engine (#792)');
  });

  it('runs the check before every method', () => {
    const run = vi.fn((a: number) => a + 1);
    let gone = false;
    const api = guarded({ run, value: 3 }, () => {
      if (gone) throw new Error('gone');
    });
    expect(api.run(1)).toBe(2);
    gone = true;
    expect(() => api.run(1)).toThrow('gone');
    expect(run).toHaveBeenCalledTimes(1);
  });
});
