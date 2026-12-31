import { describe, expect, it } from 'vitest';
import type { JobRecord } from './store.ts';
import { hashFor, stepForPlan, stepFromHash, STEPS } from './steps.ts';

const plan = (kind: JobRecord['kind']) => ({ action: 'show' as const, record: { kind } as JobRecord, result: null });

describe('steps', () => {
  it('lists the three steps in order', () => {
    expect(STEPS.map((s) => [s.id, s.label])).toEqual([
      ['mark', 'Mark trades'],
      ['find', 'Find a strategy'],
      ['search', 'Search markets'],
    ]);
  });

  it('writes each step to the hash and reads it back', () => {
    expect(STEPS.map((s) => hashFor(s.id))).toEqual(['#mark', '#find', '#search']);
    for (const { id } of STEPS) expect(stepFromHash(hashFor(id))).toBe(id);
  });

  it('opens Mark trades for an empty or unknown hash', () => {
    for (const hash of ['', '#', '#nope', 'find', '#FIND', '#backtest=abc']) expect(stepFromHash(hash)).toBe('mark');
  });

  it('opens the step of a run picked up after a reload', () => {
    expect(stepForPlan(plan('sweep'))).toBe('search');
    expect(stepForPlan(plan('find'))).toBe('find');
    expect(stepForPlan(plan('train'))).toBe('find');
  });
});
