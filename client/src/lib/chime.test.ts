import { afterEach, describe, expect, it, vi } from 'vitest';
import { playChime, stopChime } from './chime.ts';

describe('the chime', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('can be cut off while it rings', () => {
    const disconnected: number[] = [];
    let gains = 0;
    const param = { value: 0, setValueAtTime: () => {}, exponentialRampToValueAtTime: () => {} };
    class FakeContext {
      state = 'running';
      currentTime = 0;
      destination = {};
      createGain() {
        const n = gains++;
        return { gain: param, connect: (to: unknown) => to, disconnect: () => disconnected.push(n) };
      }
      createOscillator() {
        return { type: '', frequency: param, connect: (to: unknown) => to, start: () => {}, stop: () => {} };
      }
    }
    vi.stubGlobal('AudioContext', FakeContext);

    expect(playChime()).toBe(true);
    stopChime();
    stopChime();
    // The first gain is the bell's output, which every partial goes through.
    expect(disconnected).toEqual([0]);
  });
});
