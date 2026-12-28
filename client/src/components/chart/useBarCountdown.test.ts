import { describe, expect, it, vi } from 'vitest';
import { startCountdownTimer } from './useBarCountdown';

function setup(on: boolean) {
  const doc = { hidden: false };
  const timers = new Map<number, { fn: () => void; ms: number }>();
  let ids = 0;
  const tick = vi.fn();
  const stop = startCountdownTimer(on, tick, {
    doc,
    setInterval: (fn, ms) => (timers.set(++ids, { fn, ms }), ids),
    clearInterval: (h) => void timers.delete(h as number),
  });
  return { doc, timers, tick, stop, fire: () => timers.forEach((t) => t.fn()) };
}

describe('countdown timer', () => {
  it('starts no interval while the countdown is off', () => {
    const h = setup(false);
    expect(h.timers.size).toBe(0);
    h.stop();
  });
  it('ticks each second while on and clears the interval on stop', () => {
    const h = setup(true);
    expect([...h.timers.values()].map((t) => t.ms)).toEqual([1000]);
    h.fire();
    h.fire();
    expect(h.tick).toHaveBeenCalledTimes(2);
    h.stop();
    expect(h.timers.size).toBe(0);
  });
  it('skips the work while the page is hidden', () => {
    const h = setup(true);
    h.doc.hidden = true;
    h.fire();
    expect(h.tick).not.toHaveBeenCalled();
    h.doc.hidden = false;
    h.fire();
    expect(h.tick).toHaveBeenCalledTimes(1);
    h.stop();
  });
});
