import { describe, expect, it } from 'vitest';
import { isStrategyMakerPath } from './route';

describe('isStrategyMakerPath', () => {
  it('matches /strategy-maker and /strategy-maker/', () => {
    expect(isStrategyMakerPath('/strategy-maker')).toBe(true);
    expect(isStrategyMakerPath('/strategy-maker/')).toBe(true);
  });
  it('rejects everything else', () => {
    for (const p of ['/', '/strategy-maker/x', '/Strategy-maker', '/strategy-makerx', '/compare', '', '/strategy-maker//']) expect(isStrategyMakerPath(p)).toBe(false);
  });
});
