/**
 * Makes every alert sound: client/public/sounds/<id>.mp3 and the catalogue client/src/lib/alertSoundCatalog.ts.
 * All sounds are synthesized here from note recipes (own work, MIT, no samples and no downloads). The output depends
 * only on this file and the two recipe sources it imports, so a second run writes the same bytes.
 *
 *   node scripts/sounds/generate.ts     (needs ffmpeg with libmp3lame)
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { SOUND_RECIPES, type SoundNote } from '../../client/src/components/trading/fillSound.ts';
import { CHIME_GAIN, CHIME_PARTIALS } from '../../client/src/lib/chime.ts';

const RATE = 44100;
const BARS = 32;
const ROOT = path.resolve(import.meta.dirname, '..', '..');
const SOUND_DIR = path.join(ROOT, 'client', 'public', 'sounds');
const CATALOG = path.join(ROOT, 'client', 'src', 'lib', 'alertSoundCatalog.ts');

type Wave = OscillatorType | 'noise';

interface Voice extends Omit<SoundNote, 'type'> {
  type: Wave;
  /** Seconds to reach the peak. */
  attack?: number;
  /** Holds the peak and releases over this many seconds, instead of decaying from the start. */
  release?: number;
  /** Pitch wobble: rate in Hz, depth as a fraction of the pitch. */
  vibrato?: [number, number];
  /** Volume wobble: rate in Hz, depth 0 to 1. */
  tremolo?: [number, number];
  /** Low-pass corner in Hz. For noise, `freq` and `to` are instead the centre of a band-pass. */
  lowpass?: number;
}

interface Recipe {
  id: string;
  name: string;
  category: 'Classic' | 'Horns' | 'Sirens' | 'Bells' | 'Fun' | 'Anime' | 'Calm';
  voices: Voice[];
  /** Repeats of the whole sound: delay in seconds, level of each repeat against the one before. */
  echo?: [number, number];
}

/* ------------------------------- recipes ------------------------------- */

const note = (type: Wave, freq: number, at: number, length: number, gain: number, extra: Partial<Voice> = {}): Voice => ({
  type,
  freq,
  at,
  length,
  gain,
  ...extra,
});

/** Notes one after the other, `step` seconds apart. */
const run = (type: Wave, freqs: number[], step: number, length: number, gain: number, at = 0, extra: Partial<Voice> = {}): Voice[] =>
  freqs.map((f, i) => note(type, f, at + i * step, length, gain, extra));

/** Notes held together. */
const chord = (type: Wave, freqs: number[], at: number, length: number, gain: number, extra: Partial<Voice> = {}): Voice[] =>
  freqs.map((f) => note(type, f, at, length, gain, extra));

/** A struck bell: inharmonic partials over the fundamental, the higher ones dying first. */
const bell = (freq: number, at: number, length: number, gain: number): Voice[] =>
  ([[1, 1, 1], [2.0, 0.5, 0.75], [2.76, 0.35, 0.5], [5.4, 0.18, 0.25], [8.93, 0.08, 0.15]] as const).map(([ratio, level, decay]) =>
    note('sine', freq * ratio, at, length * decay, gain * level, { attack: 0.003 }),
  );

/** A held brass note: two slightly detuned saws through a low-pass. */
const horn = (freq: number, at: number, length: number, gain: number, extra: Partial<Voice> = {}): Voice[] =>
  [freq, freq * 1.006].map((f) =>
    note('sawtooth', f, at, length, gain, { attack: 0.05, release: 0.12, lowpass: Math.min(9000, freq * 6), ...extra }),
  );

/** Small high pings in a row, for sparkles. */
const glitter = (freqs: number[], step: number, at: number, gain: number): Voice[] =>
  run('sine', freqs, step, 0.25, gain, at, { attack: 0.003 });

const classic = (id: keyof typeof SOUND_RECIPES, name: string): Recipe => ({ id, name, category: 'Classic', voices: SOUND_RECIPES[id] });

const RECIPES: Recipe[] = [
  classic('pluck', 'Pluck'),
  classic('ping', 'Ping'),
  classic('pop', 'Pop'),
  classic('siren', 'Siren'),
  classic('ringtone', 'Ringtone'),
  classic('techno', 'Techno'),

  { id: 'air-horn', name: 'Air horn', category: 'Horns', voices: [...horn(466, 0, 0.18, 0.3), ...horn(466, 0.26, 0.18, 0.3), ...horn(466, 0.52, 0.8, 0.3)] },
  { id: 'fanfare', name: 'Fanfare', category: 'Horns', voices: [...horn(392, 0, 0.16, 0.3), ...horn(523, 0.18, 0.16, 0.3), ...horn(659, 0.36, 0.16, 0.3), ...horn(784, 0.54, 0.7, 0.35)] },
  { id: 'foghorn', name: 'Foghorn', category: 'Horns', voices: [...horn(98, 0, 2.2, 0.35, { attack: 0.25, release: 0.5, lowpass: 600 }), ...horn(147, 0, 2.2, 0.2, { attack: 0.25, release: 0.5, lowpass: 700 })] },
  { id: 'truck-horn', name: 'Truck horn', category: 'Horns', voices: [...horn(277, 0, 0.9, 0.25), ...horn(349, 0, 0.9, 0.25), ...horn(415, 0, 0.9, 0.2)] },
  { id: 'hunting-horn', name: 'Hunting horn', category: 'Horns', voices: [...horn(294, 0, 0.28, 0.3, { lowpass: 1400 }), ...horn(440, 0.3, 1.1, 0.3, { lowpass: 1600, vibrato: [5, 0.008], release: 0.3 })] },

  { id: 'police', name: 'Police', category: 'Sirens', voices: [0, 1, 2].flatMap((i) => [note('square', 650, i * 0.7, 0.55, 0.2, { to: 1400, release: 0.02, lowpass: 3500 }), note('square', 1400, i * 0.7 + 0.55, 0.15, 0.2, { to: 650, release: 0.02, lowpass: 3500 })]) },
  { id: 'ambulance', name: 'Ambulance', category: 'Sirens', voices: run('square', [960, 770, 960, 770, 960, 770], 0.32, 0.31, 0.2, 0, { release: 0.02, lowpass: 3000 }) },
  { id: 'air-raid', name: 'Air raid', category: 'Sirens', voices: [note('sawtooth', 220, 0, 1.4, 0.25, { to: 720, attack: 0.2, release: 0.05, lowpass: 2500 }), note('sawtooth', 720, 1.4, 1.4, 0.25, { to: 220, release: 0.5, lowpass: 2500 })] },
  { id: 'alarm', name: 'Alarm', category: 'Sirens', voices: run('square', [880, 880, 880, 880, 880, 880, 880, 880], 0.16, 0.09, 0.25, 0, { release: 0.01, lowpass: 5000 }) },
  { id: 'whoop', name: 'Whoop', category: 'Sirens', voices: [0, 1, 2].map((i) => note('triangle', 400, i * 0.36, 0.32, 0.4, { to: 1500, release: 0.03 })) },

  { id: 'chime-up', name: 'Chime up', category: 'Bells', voices: [...bell(523, 0, 1.2, 0.3), ...bell(659, 0.18, 1.2, 0.3), ...bell(784, 0.36, 1.5, 0.3)] },
  { id: 'doorbell', name: 'Doorbell', category: 'Bells', voices: [...bell(659, 0, 1.2, 0.35), ...bell(523, 0.5, 1.6, 0.35)] },
  { id: 'church-bell', name: 'Church bell', category: 'Bells', voices: [...bell(220, 0, 2.8, 0.4), note('sine', 110, 0, 2.8, 0.15)] },
  { id: 'desk-bell', name: 'Desk bell', category: 'Bells', voices: bell(1760, 0, 1.3, 0.35) },
  { id: 'bike-bell', name: 'Bike bell', category: 'Bells', voices: [0, 0.07, 0.14, 0.21, 0.42, 0.49, 0.56, 0.63].flatMap((at) => bell(2093, at, 0.35, 0.2)) },
  { id: 'glockenspiel', name: 'Glockenspiel', category: 'Bells', voices: [1047, 1319, 1568, 2093].flatMap((f, i) => bell(f, i * 0.13, 0.9, 0.25)) },

  { id: 'coin', name: 'Coin', category: 'Fun', voices: [note('square', 988, 0, 0.08, 0.2, { release: 0.01, lowpass: 6000 }), note('square', 1319, 0.08, 0.5, 0.2, { lowpass: 6000 })] },
  { id: 'level-up', name: 'Level up', category: 'Fun', voices: run('square', [523, 659, 784, 1047, 784, 1047], 0.09, 0.14, 0.2, 0, { lowpass: 5000 }) },
  { id: 'boing', name: 'Boing', category: 'Fun', voices: [note('triangle', 140, 0, 0.8, 0.5, { to: 420, vibrato: [14, 0.18] })] },
  { id: 'slide-whistle', name: 'Slide whistle', category: 'Fun', voices: [note('sine', 500, 0, 0.45, 0.4, { to: 1800, attack: 0.03, release: 0.05 }), note('sine', 1800, 0.5, 0.55, 0.4, { to: 400, release: 0.1 })] },
  { id: 'duck', name: 'Duck', category: 'Fun', voices: [0, 0.28].map((at) => note('sawtooth', 420, at, 0.2, 0.35, { to: 230, tremolo: [45, 0.7], lowpass: 1500, release: 0.05 })) },
  { id: 'bubbles', name: 'Bubbles', category: 'Fun', voices: [320, 420, 370, 520, 450, 640].map((f, i) => note('sine', f, i * 0.11, 0.09, 0.45, { to: f * 2.2 })) },
  { id: 'robot', name: 'Robot', category: 'Fun', voices: run('square', [392, 1175, 587, 1568, 294, 880, 1320], 0.08, 0.07, 0.2, 0, { release: 0.01, vibrato: [30, 0.05], lowpass: 4000 }) },

  { id: 'sparkle', name: 'Sparkle', category: 'Anime', voices: glitter([2093, 2637, 3136, 2794, 3520, 4186, 3729, 4699], 0.07, 0, 0.3), echo: [0.11, 0.4] },
  { id: 'power-up', name: 'Power up', category: 'Anime', voices: [note('sawtooth', 110, 0, 1.2, 0.2, { to: 880, attack: 0.2, release: 0.08, tremolo: [22, 0.6], lowpass: 3000 }), note('noise', 300, 0, 1.2, 0.5, { to: 5000, attack: 0.9, release: 0.1 }), ...chord('triangle', [880, 1109, 1319], 1.2, 0.6, 0.25)] },
  { id: 'whoosh', name: 'Whoosh', category: 'Anime', voices: [note('noise', 300, 0, 0.35, 0.8, { to: 3500, attack: 0.25, release: 0.02 }), note('noise', 3500, 0.35, 0.35, 0.8, { to: 250 })] },
  { id: 'slash', name: 'Slash', category: 'Anime', voices: [note('noise', 7000, 0, 0.18, 0.9, { to: 1500, attack: 0.02 }), note('sine', 3300, 0.08, 0.7, 0.18), note('sine', 4870, 0.08, 0.5, 0.12)] },
  { id: 'realization', name: 'Realization', category: 'Anime', voices: [...bell(1568, 0, 0.12, 0.2), ...chord('sine', [2349, 2960], 0.12, 0.8, 0.25, { tremolo: [12, 0.5] })] },
  { id: 'transformation', name: 'Transformation', category: 'Anime', voices: [...run('triangle', [523, 659, 784, 988, 1047, 1319, 1568, 1976], 0.1, 0.4, 0.3), ...glitter([3136, 3951, 4699, 3520, 4186], 0.09, 0.8, 0.15), ...chord('sine', [1047, 1319, 1568, 2093], 0.85, 1.2, 0.18)], echo: [0.16, 0.3] },
  { id: 'impact', name: 'Impact', category: 'Anime', voices: [note('sine', 180, 0, 0.9, 0.8, { to: 35, attack: 0.003 }), note('noise', 900, 0, 0.3, 0.9, { to: 120, attack: 0.002 })], echo: [0.14, 0.25] },
  { id: 'sweat-drop', name: 'Sweat drop', category: 'Anime', voices: [note('sine', 1400, 0, 0.3, 0.45, { to: 500, attack: 0.03 }), note('sine', 700, 0.33, 0.14, 0.35, { to: 1200 })] },

  { id: 'breeze', name: 'Breeze', category: 'Calm', voices: [note('noise', 500, 0, 1.2, 0.5, { to: 1100, attack: 0.9, release: 0.05 }), note('noise', 1100, 1.2, 1.2, 0.5, { to: 500, release: 0.9 }), ...chord('sine', [523, 784], 0.4, 1.8, 0.08, { attack: 0.6 })] },
  { id: 'water-drop', name: 'Water drop', category: 'Calm', voices: [note('sine', 600, 0, 0.14, 0.5, { to: 1500, attack: 0.004 })], echo: [0.22, 0.35] },
  { id: 'soft-chord', name: 'Soft chord', category: 'Calm', voices: chord('sine', [262, 330, 392, 494], 0, 2.4, 0.2, { attack: 0.3, release: 1.2 }) },
  { id: 'singing-bowl', name: 'Singing bowl', category: 'Calm', voices: [[294, 0.4], [296.5, 0.3], [809, 0.15], [1520, 0.06]].map(([f, g]) => note('sine', f, 0, 3, g, { attack: 0.05 })) },
  { id: 'kalimba', name: 'Kalimba', category: 'Calm', voices: [392, 523, 659, 587].flatMap((f, i) => [note('sine', f, i * 0.24, 0.9, 0.35, { attack: 0.004 }), note('sine', f * 5.4, i * 0.24, 0.12, 0.08, { attack: 0.003 })]) },
];

/* ------------------------------- synthesis ----------------------------- */

/** A seeded generator (mulberry32), so the noise is the same on every run. */
function random(seed: string): () => number {
  let a = [...seed].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261);
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Smooths the step of a square or saw wave (PolyBLEP), against aliasing. */
function blep(t: number, dt: number): number {
  if (t < dt) return (t / dt) * 2 - (t / dt) ** 2 - 1;
  if (t > 1 - dt) return ((t - 1) / dt) ** 2 + ((t - 1) / dt) * 2 + 1;
  return 0;
}

function oscillate(type: OscillatorType, p: number, dt: number): number {
  switch (type) {
    case 'square':
      return (p < 0.5 ? 1 : -1) + blep(p, dt) - blep((p + 0.5) % 1, dt);
    case 'sawtooth':
      return 2 * p - 1 - blep(p, dt);
    case 'triangle':
      return 1 - 4 * Math.abs(((p + 0.25) % 1) - 0.5);
    default:
      return Math.sin(2 * Math.PI * p);
  }
}

/** The envelope at `t` seconds into a voice. The default is the one playFillSound gives its oscillators. */
function envelope(v: Voice, t: number): number {
  const attack = v.attack ?? 0.01;
  const floor = 0.0001;
  if (t < attack) return v.release === undefined ? floor * (v.gain / floor) ** (t / attack) : v.gain * (t / attack);
  if (v.release === undefined) return v.gain * (floor / v.gain) ** ((t - attack) / (v.length - attack));
  return v.gain * Math.min(1, (v.length - t) / v.release);
}

function addVoice(out: Float64Array, v: Voice, noise: () => number): void {
  const start = Math.round(v.at * RATE);
  const count = Math.round(v.length * RATE);
  let phase = 0;
  let low = 0;
  let band = 0;
  let smooth = 0;
  const k = v.lowpass === undefined ? 1 : 1 - Math.exp((-2 * Math.PI * v.lowpass) / RATE);
  for (let i = 0; i < count && start + i < out.length; i++) {
    const t = i / RATE;
    let freq = v.to === undefined ? v.freq : v.freq * (v.to / v.freq) ** (t / v.length);
    if (v.vibrato) freq *= 1 + v.vibrato[1] * Math.sin(2 * Math.PI * v.vibrato[0] * t);
    let x: number;
    if (v.type === 'noise') {
      // A state-variable band-pass around the pitch.
      const f = 2 * Math.sin((Math.PI * freq) / RATE);
      low += f * band;
      band += f * (noise() * 2 - 1 - low - 0.7 * band);
      x = band;
    } else {
      x = oscillate(v.type, phase, freq / RATE);
      phase = (phase + freq / RATE) % 1;
    }
    smooth += k * (x - smooth);
    const wobble = v.tremolo ? 1 - v.tremolo[1] * (0.5 + 0.5 * Math.sin(2 * Math.PI * v.tremolo[0] * t)) : 1;
    out[start + i] += smooth * envelope(v, t) * wobble;
  }
}

const ECHOES = 3;

/** The sound as samples, a whole number of tenths of a second long, at an even loudness. */
function render(r: Recipe): Float64Array {
  const end = Math.max(...r.voices.map((v) => v.at + v.length)) + (r.echo ? ECHOES * r.echo[0] : 0);
  const tenths = Math.ceil(end * 10 - 1e-9);
  const dry = new Float64Array(tenths * (RATE / 10));
  const noise = random(r.id);
  for (const v of r.voices) addVoice(dry, v, noise);
  const out = Float64Array.from(dry);
  if (r.echo) {
    for (let n = 1; n <= ECHOES; n++) {
      const shift = Math.round(n * r.echo[0] * RATE);
      for (let i = shift; i < out.length; i++) out[i] += dry[i - shift] * r.echo[1] ** n;
    }
  }
  // Loudness by the loudest 50 ms, so a short pop and a long horn sound alike; the peak leaves headroom for MP3.
  const window = RATE / 20;
  let peak = 0;
  let loudest = 0;
  for (let at = 0; at < out.length; at += window) {
    let sum = 0;
    for (const x of out.subarray(at, at + window)) {
      sum += x * x;
      peak = Math.max(peak, Math.abs(x));
    }
    loudest = Math.max(loudest, Math.sqrt(sum / window));
  }
  const scale = Math.min(0.7 / peak, 0.22 / loudest);
  // A short fade at the end, so a voice cut off by the end of the file does not click.
  const fade = RATE / 200;
  return out.map((x, i) => x * scale * Math.min(1, (out.length - 1 - i) / fade));
}

/** The loudest sample of each of the bars, against the loudest of all. */
function peaks(samples: Float64Array): number[] {
  const bars = Array.from({ length: BARS }, (_, b) =>
    samples.subarray(Math.floor((b * samples.length) / BARS), Math.floor(((b + 1) * samples.length) / BARS)).reduce((m, x) => Math.max(m, Math.abs(x)), 0),
  );
  const max = Math.max(...bars);
  return bars.map((x) => Math.round((x / max) * 100) / 100);
}

const seconds = (samples: Float64Array): number => Math.round((samples.length / RATE) * 10) / 10;

/* -------------------------------- output ------------------------------- */

function encode(samples: Float64Array, file: string): void {
  const pcm = Buffer.alloc(samples.length * 2);
  samples.forEach((x, i) => pcm.writeInt16LE(Math.round(x * 32767), i * 2));
  const args = ['-v', 'error', '-y', '-f', 's16le', '-ar', String(RATE), '-ac', '1', '-i', 'pipe:0'];
  args.push('-c:a', 'libmp3lame', '-b:a', '64k', '-bitexact', '-map_metadata', '-1', '-id3v2_version', '0', file);
  const res = spawnSync('ffmpeg', args, { input: pcm });
  if (res.status !== 0) throw new Error(`ffmpeg failed on ${file}: ${res.stderr?.toString() || res.error?.message}`);
}

function entry(id: string, name: string, category: string | null, samples: Float64Array): string {
  const cat = category === null ? 'null' : `'${category}'`;
  return `  { id: '${id}', name: '${name}', category: ${cat}, duration: ${seconds(samples)}, peaks: [${peaks(samples).join(', ')}] },`;
}

function main(): void {
  if (spawnSync('ffmpeg', ['-version']).status !== 0) {
    console.error('generate.ts needs ffmpeg (with libmp3lame) on PATH. Nothing was written.');
    process.exit(1);
  }
  mkdirSync(SOUND_DIR, { recursive: true });
  const wanted = new Set(RECIPES.map((r) => `${r.id}.mp3`));
  for (const file of readdirSync(SOUND_DIR)) {
    if (file.endsWith('.mp3') && !wanted.has(file)) unlinkSync(path.join(SOUND_DIR, file));
  }

  // The default is today's chime, which the app synthesizes itself: it has a card but no file.
  const chime = render({
    id: 'default',
    name: 'Default',
    category: 'Classic',
    voices: CHIME_PARTIALS.map(([freq, length]) => note('sine', freq, 0, length, CHIME_GAIN)),
  });
  const entries = [entry('default', 'Default', null, chime)];
  for (const r of RECIPES) {
    const samples = render(r);
    encode(samples, path.join(SOUND_DIR, `${r.id}.mp3`));
    entries.push(entry(r.id, r.name, r.category, samples));
  }

  writeFileSync(
    CATALOG,
    `// Generated by scripts/sounds/generate.ts - do not edit. Change a recipe there and run it again.

export type SoundCategory = 'Classic' | 'Horns' | 'Sirens' | 'Bells' | 'Fun' | 'Anime' | 'Calm';

export interface AlertSound {
  id: string;
  name: string;
  /** Null for the default chime, which belongs to no tab. */
  category: SoundCategory | null;
  /** Seconds. */
  duration: number;
  /** The waveform: ${BARS} heights from 0 to 1. */
  peaks: readonly number[];
}

export const ALERT_SOUNDS: readonly AlertSound[] = [
${entries.join('\n')}
];
`,
  );
  console.log(`Wrote ${RECIPES.length} sounds.`);
}

main();
