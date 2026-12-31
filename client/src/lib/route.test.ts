import { describe, expect, it } from 'vitest';
import { enginePageFor, isStrategyMakerPath } from './route';

describe('isStrategyMakerPath', () => {
  it('matches /strategy-maker and /strategy-maker/', () => {
    expect(isStrategyMakerPath('/strategy-maker')).toBe(true);
    expect(isStrategyMakerPath('/strategy-maker/')).toBe(true);
  });
  it('rejects everything else', () => {
    for (const p of ['/', '/strategy-maker/x', '/Strategy-maker', '/strategy-makerx', '/compare', '', '/strategy-maker//']) expect(isStrategyMakerPath(p)).toBe(false);
  });
});

describe('enginePageFor', () => {
  it('names each engine page, with or without the trailing slash', () => {
    for (const page of ['/webgl', '/webgl2', '/webgl3', '/webgl4', '/webgl5', '/webgl6', '/webgl7'])
      expect([enginePageFor(page), enginePageFor(`${page}/`)]).toEqual([page, page]);
  });
  it('rejects everything else', () => {
    for (const p of ['/', '', '/webgl1', '/webgl8', '/WebGL', '/WebGL3', '/webgl/x', '/webgl3/x', '/webgl//', '/webgl3//', '/strategy-maker'])
      expect([p, enginePageFor(p)]).toEqual([p, undefined]);
  });
});
