/** The sounds of a fill, synthesized with the Web Audio API (no audio files), and when one is due. */
import type { FillSound, TradingSnapshot } from '../../../../shared/trading.ts';

export interface SoundNote {
  type: OscillatorType;
  /** Hz. */
  freq: number;
  /** Glides to this frequency over the note. */
  to?: number;
  /** Seconds after the sound starts. */
  at: number;
  /** Seconds. */
  length: number;
  /** Peak, 0 to 1, before the volume. */
  gain: number;
}

export const SOUND_RECIPES: Record<FillSound, SoundNote[]> = {
  pluck: [
    { type: 'triangle', freq: 440, at: 0, length: 0.35, gain: 0.5 },
    { type: 'sine', freq: 880, at: 0, length: 0.15, gain: 0.2 },
  ],
  ping: [{ type: 'sine', freq: 1568, at: 0, length: 0.6, gain: 0.4 }],
  siren: [
    { type: 'sawtooth', freq: 600, to: 1100, at: 0, length: 0.3, gain: 0.2 },
    { type: 'sawtooth', freq: 1100, to: 600, at: 0.3, length: 0.3, gain: 0.2 },
  ],
  ringtone: [
    { type: 'sine', freq: 1047, at: 0, length: 0.14, gain: 0.4 },
    { type: 'sine', freq: 1319, at: 0.16, length: 0.14, gain: 0.4 },
    { type: 'sine', freq: 1047, at: 0.32, length: 0.14, gain: 0.4 },
    { type: 'sine', freq: 1319, at: 0.48, length: 0.2, gain: 0.4 },
  ],
  techno: [
    { type: 'square', freq: 220, at: 0, length: 0.09, gain: 0.2 },
    { type: 'square', freq: 440, at: 0.1, length: 0.09, gain: 0.2 },
    { type: 'square', freq: 330, at: 0.2, length: 0.14, gain: 0.2 },
  ],
  pop: [{ type: 'sine', freq: 520, to: 140, at: 0, length: 0.12, gain: 0.7 }],
};

let shared: AudioContext | null = null;

function sharedContext(): AudioContext | null {
  const Ctor: typeof AudioContext | undefined =
    globalThis.AudioContext ?? (globalThis as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  shared ??= new Ctor();
  return shared;
}

function schedule(ctx: AudioContext, sound: FillSound, volume: number): void {
  const now = ctx.currentTime;
  const out = ctx.createGain();
  out.gain.value = volume;
  out.connect(ctx.destination);
  for (const n of SOUND_RECIPES[sound]) {
    const start = now + n.at;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = n.type;
    osc.frequency.setValueAtTime(n.freq, start);
    if (n.to !== undefined) osc.frequency.exponentialRampToValueAtTime(n.to, start + n.length);
    env.gain.setValueAtTime(0.0001, start);
    env.gain.exponentialRampToValueAtTime(n.gain, start + 0.01);
    env.gain.exponentialRampToValueAtTime(0.0001, start + n.length);
    osc.connect(env).connect(out);
    osc.start(start);
    osc.stop(start + n.length + 0.05);
  }
}

/** Plays the sound at the volume (0 to 1). Never throws: a browser that blocks or lacks audio stays silent. */
export function playFillSound(sound: FillSound, volume: number, context?: AudioContext): void {
  try {
    const ctx = context ?? sharedContext();
    if (!ctx || volume <= 0) return;
    if (ctx.state !== 'suspended') return schedule(ctx, sound, volume);
    // Before the first click the browser holds audio back, and resuming would only play a stale sound later.
    if (globalThis.navigator?.userActivation?.hasBeenActive === false) return;
    void ctx
      .resume()
      .then(() => schedule(ctx, sound, volume))
      .catch(() => undefined);
  } catch {
    // Silent.
  }
}

/**
 * Tells, for each state of the trading store, whether new fills arrived. The fills of the first snapshot, and of
 * the first one after the stream was lost, are the past and never count.
 */
export function newFills(): (state: { snapshot: TradingSnapshot | null; connected: boolean }) => boolean {
  let seen: ReadonlySet<string> | null = null;
  let last: TradingSnapshot | null = null;
  let stale = true;
  return ({ snapshot, connected }) => {
    if (!connected) {
      stale = true;
      last = snapshot;
      return false;
    }
    if (!snapshot || snapshot === last) return false;
    last = snapshot;
    const fresh = !stale && seen !== null && snapshot.fills.some((f) => !seen!.has(f.id));
    stale = false;
    seen = new Set(snapshot.fills.map((f) => f.id));
    return fresh;
  };
}
