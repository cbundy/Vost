import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ALERT_SOUNDS,
  SOUNDS_PER_PAGE,
  SOUND_CATEGORIES,
  findSound,
  pickerPlace,
  playAlertSound,
  soundPages,
  soundsIn,
  type PlayDeps,
} from './alertSounds.ts';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const SOUND_DIR = path.join(ROOT, 'client/public/sounds');
const files = readdirSync(SOUND_DIR).sort();
const withFile = ALERT_SOUNDS.filter((s) => s.id !== 'default');

/** The length of an MP3 from its frame headers, without the Xing/Info frame (MPEG 1 and 2, Layer III). */
function mp3Seconds(data: Buffer): number {
  let at = 0;
  if (data.toString('latin1', 0, 3) === 'ID3') at = 10 + ((data[6] << 21) | (data[7] << 14) | (data[8] << 7) | data[9]);
  let samples = 0;
  let rate = 0;
  while (at + 4 <= data.length) {
    expect(data[at] === 0xff && (data[at + 1] & 0xe0) === 0xe0, `frame sync at byte ${at}`).toBe(true);
    const mpeg1 = ((data[at + 1] >> 3) & 3) === 3;
    const bitrates = mpeg1
      ? [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320]
      : [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];
    const version = (data[at + 1] >> 3) & 3;
    rate = [44100, 48000, 32000][(data[at + 2] >> 2) & 3] / (version === 3 ? 1 : version === 2 ? 2 : 4);
    const size = Math.floor(((mpeg1 ? 144 : 72) * bitrates[data[at + 2] >> 4] * 1000) / rate) + ((data[at + 2] >> 1) & 1);
    expect(size, `frame size at byte ${at}`).toBeGreaterThan(0);
    const frame = data.toString('latin1', at, at + size);
    if (!frame.includes('Xing') && !frame.includes('Info')) samples += mpeg1 ? 1152 : 576;
    at += size;
  }
  return samples / rate;
}

describe('the sound files, the catalogue and the notices', () => {
  const notices = readFileSync(path.join(ROOT, 'docs/third-party-notices.md'), 'utf8');
  const section = notices.split(/^## /m).find((s) => s.startsWith('Alert sounds\n')) ?? '';
  const listed = [...section.matchAll(/`([a-z0-9-]+\.mp3)`/g)].map((m) => m[1]).sort();

  it('has one file for every sound but the default, and no other file', () => {
    expect(files).toEqual(withFile.map((s) => `${s.id}.mp3`).sort());
  });

  it('lists every file in the notices', () => {
    expect(listed).toEqual(files);
  });

  it('keeps every file at most 100 KB', () => {
    expect(files.filter((f) => statSync(path.join(SOUND_DIR, f)).size > 100 * 1024)).toEqual([]);
  });

  it('states the length of each file', () => {
    const off = withFile.filter((s) => Math.abs(mp3Seconds(readFileSync(path.join(SOUND_DIR, `${s.id}.mp3`))) - s.duration) > 0.1);
    expect(off.map((s) => s.id)).toEqual([]);
  });

  it('has unique, short, lower-case ids', () => {
    const ids = ALERT_SOUNDS.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.filter((id) => id.length > 40 || !/^[a-z0-9-]+$/.test(id))).toEqual([]);
  });

  it('has at least 4 sounds in every category, the Classic ones being those of the still', () => {
    for (const c of SOUND_CATEGORIES) expect(soundsIn(c).length, c).toBeGreaterThanOrEqual(4);
    expect(soundsIn('Classic').map((s) => s.name)).toEqual(['Pluck', 'Ping', 'Pop', 'Siren', 'Ringtone', 'Techno']);
  });

  it('draws every card from 32 heights between 0 and 1', () => {
    for (const s of ALERT_SOUNDS) {
      expect(s.peaks.length, s.id).toBe(32);
      expect(s.peaks.every((p) => p >= 0 && p <= 1), s.id).toBe(true);
    }
  });
});

describe('the picker', () => {
  it('finds a sound, and gives the default for an unknown id', () => {
    expect(findSound('ping').name).toBe('Ping');
    expect(findSound('gone').id).toBe('default');
  });

  it('opens on the tab and page of the chosen sound, or on Classic', () => {
    expect(pickerPlace('default')).toEqual({ category: 'Classic', page: 0 });
    expect(pickerPlace('gone')).toEqual({ category: 'Classic', page: 0 });
    expect(pickerPlace('doorbell')).toEqual({ category: 'Bells', page: 0 });
    expect(pickerPlace(soundsIn('Anime')[SOUNDS_PER_PAGE].id)).toEqual({ category: 'Anime', page: 1 });
  });

  it('shows 6 sounds a page', () => {
    expect(soundPages('Classic').map((p) => p.length)).toEqual([6]);
    expect(soundPages('Anime').map((p) => p.length)).toEqual([6, 2]);
    expect(soundPages('Anime').flat()).toEqual(soundsIn('Anime'));
  });
});

/** An AudioContext that records what is started and stopped, and decodes only the bytes the fake fetch gave. */
function fakeAudio(state: AudioContextState = 'running') {
  const log: string[] = [];
  const context = {
    state,
    destination: {},
    resume: vi.fn(async () => {
      context.state = 'running';
    }),
    decodeAudioData: async (data: ArrayBuffer) => {
      const url = Buffer.from(data).toString();
      if (!url.startsWith('/sounds/')) throw new Error('not audio');
      return { url } as unknown as AudioBuffer;
    },
    createBufferSource() {
      let connected = false;
      const source = {
        buffer: null as { url: string } | null,
        connect: () => (connected = true),
        start: () => log.push(`start ${source.buffer?.url}${connected ? '' : ' unconnected'}`),
        stop: () => log.push(`stop ${source.buffer?.url}`),
      };
      return source;
    },
  };
  const fetch = vi.fn(async (url: unknown) => new Response(String(url)));
  const chime = vi.fn(() => true);
  const stopChime = vi.fn();
  const deps = { context: context as unknown as AudioContext, fetch, chime, stopChime } satisfies PlayDeps;
  return { context, deps, fetch, chime, stopChime, log };
}

const settle = () => new Promise((r) => setTimeout(r, 0));

describe('playAlertSound', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('plays the file of the sound, fetching it once', async () => {
    const a = fakeAudio();
    expect(playAlertSound('ping', a.deps)).toBe(true);
    await settle();
    playAlertSound('ping', a.deps);
    await settle();
    expect(a.log).toEqual(['start /sounds/ping.mp3', 'stop /sounds/ping.mp3', 'start /sounds/ping.mp3']);
    expect(a.fetch).toHaveBeenCalledTimes(1);
    expect(a.chime).not.toHaveBeenCalled();
  });

  it.each(['default', 'gone'])('rings the chime for %s, without fetching', (id) => {
    const a = fakeAudio();
    expect(playAlertSound(id, a.deps)).toBe(true);
    expect(a.chime).toHaveBeenCalledTimes(1);
    expect(a.fetch).not.toHaveBeenCalled();
  });

  it.each([
    ['the fetch rejects', () => Promise.reject(new Error('offline'))],
    ['the server has no such file', () => Promise.resolve(new Response('/sounds/no', { status: 404 }))],
    ['the decode throws', () => Promise.resolve(new Response('<html>'))],
  ])('rings the chime when %s, and tries again next time', async (_why, broken) => {
    const a = fakeAudio();
    a.fetch.mockImplementationOnce(broken);
    playAlertSound('ping', a.deps);
    await settle();
    expect(a.chime).toHaveBeenCalledTimes(1);
    expect(a.log).toEqual([]);
    playAlertSound('ping', a.deps);
    await settle();
    expect(a.log).toEqual(['start /sounds/ping.mp3']);
  });

  it('stops the sound and the chime still playing when another starts', async () => {
    const a = fakeAudio();
    playAlertSound('ping', a.deps);
    await settle();
    a.stopChime.mockClear();
    playAlertSound('default', a.deps);
    expect(a.log).toEqual(['start /sounds/ping.mp3', 'stop /sounds/ping.mp3']);
    expect(a.stopChime).toHaveBeenCalledTimes(1);
  });

  it('drops a sound that loads after a later one was asked for', async () => {
    const a = fakeAudio();
    let arrive!: (r: Response) => void;
    a.fetch.mockImplementationOnce(() => new Promise<Response>((r) => (arrive = r)));
    playAlertSound('ping', a.deps);
    playAlertSound('pop', a.deps);
    await settle();
    arrive(new Response('/sounds/ping.mp3'));
    await settle();
    expect(a.log).toEqual(['start /sounds/pop.mp3']);
  });

  it('does not chime for a failure that a later sound overtook', async () => {
    const a = fakeAudio();
    let fail!: (e: Error) => void;
    a.fetch.mockImplementationOnce(() => new Promise<Response>((_r, reject) => (fail = reject)));
    playAlertSound('ping', a.deps);
    playAlertSound('pop', a.deps);
    fail(new Error('offline'));
    await settle();
    expect(a.chime).not.toHaveBeenCalled();
  });

  it.each(['ping', 'default'])('plays nothing before the first click (%s), then or later', async (id) => {
    vi.stubGlobal('navigator', { userActivation: { hasBeenActive: false } });
    const a = fakeAudio('suspended');
    expect(playAlertSound(id, a.deps)).toBe(false);
    await settle();
    expect(a.context.resume).not.toHaveBeenCalled();
    expect(a.fetch).not.toHaveBeenCalled();
    expect(a.chime).not.toHaveBeenCalled();
    expect(a.log).toEqual([]);
  });

  it('resumes a context suspended after a click', async () => {
    vi.stubGlobal('navigator', { userActivation: { hasBeenActive: true } });
    const a = fakeAudio('suspended');
    expect(playAlertSound('ping', a.deps)).toBe(true);
    await settle();
    expect(a.context.resume).toHaveBeenCalled();
    expect(a.log).toEqual(['start /sounds/ping.mp3']);
  });

  it('never throws, also without any AudioContext', () => {
    vi.stubGlobal('AudioContext', undefined);
    vi.stubGlobal('webkitAudioContext', undefined);
    expect(playAlertSound('ping')).toBe(false);
    expect(playAlertSound('default')).toBe(false);
    const broken = () => {
      throw new Error('boom');
    };
    expect(playAlertSound('default', { chime: broken })).toBe(false);
  });
});
