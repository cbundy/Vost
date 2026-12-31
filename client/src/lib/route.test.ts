import { describe, expect, it } from 'vitest';
import { isStrategyMakerPath, isWebgl2Path, isWebglPath } from './route';

describe('isStrategyMakerPath', () => {
  it('matches /strategy-maker and /strategy-maker/', () => {
    expect(isStrategyMakerPath('/strategy-maker')).toBe(true);
    expect(isStrategyMakerPath('/strategy-maker/')).toBe(true);
  });
  it('rejects everything else', () => {
    for (const p of ['/', '/strategy-maker/x', '/Strategy-maker', '/strategy-makerx', '/compare', '', '/strategy-maker//']) expect(isStrategyMakerPath(p)).toBe(false);
  });
});

describe('isWebglPath and isWebgl2Path', () => {
  it('each matches its own address, with or without the trailing slash', () => {
    for (const p of ['/webgl', '/webgl/']) expect([isWebglPath(p), isWebgl2Path(p)]).toEqual([true, false]);
    for (const p of ['/webgl2', '/webgl2/']) expect([isWebglPath(p), isWebgl2Path(p)]).toEqual([false, true]);
  });
  it('rejects everything else', () => {
    for (const p of ['/WebGL', '/WebGL2', '/webgl3', '/webgl/x', '/webgl2/x', '/webgl//', '/webgl2//', '/', '', '/strategy-maker'])
      expect([p, isWebglPath(p), isWebgl2Path(p)]).toEqual([p, false, false]);
  });
});
