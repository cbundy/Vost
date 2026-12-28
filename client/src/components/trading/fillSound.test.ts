import { beforeEach, describe, expect, it } from 'vitest';
import { FILL_SOUNDS, type PaperFill, type TradingSnapshot } from '../../../../shared/trading.ts';
import { newState } from '../../../../server/trading/model.ts';
import { newFills, playFillSound, SOUND_RECIPES } from './fillSound';

const snapshot = (...ids: string[]): TradingSnapshot => ({ ...newState(), fills: ids.map((id) => ({ id }) as PaperFill), writable: true });
const up = (s: TradingSnapshot | null) => ({ snapshot: s, connected: true });
const down = (s: TradingSnapshot | null) => ({ snapshot: s, connected: false });

describe('newFills', () => {
  it('never counts the fills of the first snapshot, then each new one once', () => {
    const due = newFills();
    expect(due(down(null))).toBe(false);
    expect(due(up(null))).toBe(false);
    const first = snapshot('a', 'b');
    expect(due(up(first))).toBe(false);
    expect(due(up(first))).toBe(false);
    expect(due(up(snapshot('a', 'b')))).toBe(false);
    expect(due(up(snapshot('a', 'b', 'c')))).toBe(true);
    expect(due(up(snapshot('a', 'b', 'c')))).toBe(false);
  });

  it('counts several new fills of one snapshot as one', () => {
    const due = newFills();
    due(up(snapshot()));
    expect(due(up(snapshot('a', 'b', 'c')))).toBe(true);
  });

  it('takes the first snapshot after a lost stream as the past', () => {
    const due = newFills();
    const before = snapshot('a');
    due(up(before));
    expect(due(down(before))).toBe(false);
    // The stream opens again before its first state arrives.
    expect(due(up(before))).toBe(false);
    expect(due(up(snapshot('a', 'b')))).toBe(false);
    expect(due(up(snapshot('a', 'b', 'c')))).toBe(true);
  });
});

class FakeParam {
  value = 1;
  setValueAtTime = () => this;
  exponentialRampToValueAtTime = () => this;
}

function fakeContext(state: 'running' | 'suspended' = 'running') {
  const gains: FakeParam[] = [];
  const started: number[] = [];
  const node = { connect: <T>(to: T) => to };
  const ctx = {
    state,
    currentTime: 0,
    destination: {},
    resume: async () => undefined,
    createGain: () => {
      const gain = new FakeParam();
      gains.push(gain);
      return { ...node, gain };
    },
    createOscillator: () => ({ ...node, type: 'sine', frequency: new FakeParam(), start: (t: number) => started.push(t), stop: () => undefined }),
  };
  return { ctx: ctx as unknown as AudioContext, gains, started };
}

describe('playFillSound', () => {
  let audio: ReturnType<typeof fakeContext>;
  beforeEach(() => (audio = fakeContext()));

  it('has a recipe for every sound and puts the volume on the gain node', () => {
    expect(Object.keys(SOUND_RECIPES).sort()).toEqual([...FILL_SOUNDS].sort());
    for (const sound of FILL_SOUNDS) {
      audio = fakeContext();
      playFillSound(sound, 0.3, audio.ctx);
      expect(SOUND_RECIPES[sound].length).toBeGreaterThan(0);
      expect(audio.started).toHaveLength(SOUND_RECIPES[sound].length);
      // The first gain node is the output's.
      expect(audio.gains[0].value).toBe(0.3);
    }
  });

  it('plays nothing at volume 0, and after resuming when suspended', async () => {
    playFillSound('pop', 0, audio.ctx);
    expect(audio.started).toEqual([]);
    audio = fakeContext('suspended');
    playFillSound('pop', 1, audio.ctx);
    await Promise.resolve();
    expect(audio.started).toHaveLength(1);
  });
});
