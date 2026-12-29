import { afterEach, describe, expect, it, vi } from 'vitest';
import { DVOL_MAX_ROWS } from '../../shared/options.ts';
import { InputError, UpstreamError } from '../providers/errors.ts';
import { fakeFetch } from '../providers/testing.ts';
import { createDvolCache, DVOL_CACHE_ENTRIES, DVOL_CACHE_MS } from './dvolCache.ts';
import { optionsDvol, type OptionsDvolRequest } from './dvolQuery.ts';

const NOW = 20_833 * 86_400; // on a day, so on every resolution
/** Answers one row at the asked start. */
const upstream = () => fakeFetch((u) => ({ result: { data: [[Number(u.searchParams.get('start_timestamp')), 1, 2, 0.5, 55]], continuation: null } }));
const req = (over: Partial<OptionsDvolRequest> = {}): OptionsDvolRequest => ({ currency: 'BTC', from: NOW - 3600, resolution: '60', ...over });

afterEach(() => vi.useRealTimers());

describe('optionsDvol', () => {
  it.each([
    [1, 1, '1'],
    [30, 1, '1'],
    [60, 60, '60'],
    [300, 60, '60'],
    [3600, 3600, '3600'],
    [14_400, 3600, '3600'],
    [43_200, 43_200, '43200'],
    [86_400, 86_400, '1D'],
    [604_800, 86_400, '1D'],
  ])('asks Deribit for the coarsest resolution not longer than a bar of %i s', async (bar, resolution, param) => {
    const f = upstream();
    const answer = await optionsDvol(createDvolCache(), { fetch: f.fetch }, req({ resolution: String(bar), from: NOW - 2 * resolution }), NOW);
    expect(answer).toEqual({ currency: 'BTC', resolution, from: NOW - 2 * resolution, to: NOW, rows: [[NOW - 2 * resolution, 55]] });
    expect(new URL(f.urls[0]).searchParams.get('resolution')).toBe(param);
  });

  it('floors from and to to the resolution, and clamps to to now', async () => {
    const f = upstream();
    expect(await optionsDvol(createDvolCache(), { fetch: f.fetch }, req({ resolution: '3600', from: NOW - 7100, to: NOW + 9999 }), NOW)).toMatchObject({ from: NOW - 7200, to: NOW });
    expect(f.urls[0]).toContain(`start_timestamp=${(NOW - 7200) * 1000}&end_timestamp=${NOW * 1000}`);
  });

  it.each([
    ['from after to', req({ from: NOW - 10, to: NOW - 20 }), /from must not be after to/],
    ['from in the future', req({ from: NOW + 10 }), /from must not be after to/],
    ['no from', req({ from: undefined }), /Missing from/],
    ['no resolution', req({ resolution: null }), /resolution must be/],
    ['a resolution of 0', req({ resolution: '0' }), /resolution must be/],
    ['a fractional resolution', req({ resolution: '0.5' }), /resolution must be/],
    ['more rows than the cap', req({ from: NOW - DVOL_MAX_ROWS * 60 }), new RegExp(`limit of ${DVOL_MAX_ROWS} rows`)],
  ])('refuses %s without asking Deribit', async (_name, request, message) => {
    const f = upstream();
    const err = await optionsDvol(createDvolCache(), { fetch: f.fetch }, request, NOW).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(InputError);
    expect((err as Error).message).toMatch(message);
    expect(f.urls).toEqual([]);
  });

  it('takes a span of exactly the row cap', async () => {
    const f = upstream();
    await expect(optionsDvol(createDvolCache(), { fetch: f.fetch }, req({ from: NOW - (DVOL_MAX_ROWS - 1) * 60 }), NOW)).resolves.toBeTruthy();
  });

  it('shares concurrent misses, keeps an answer for a minute, and does not cache a failure', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    let fail = true;
    const f = fakeFetch(() => (fail ? { error: { code: 10028 } } : { result: { data: [], continuation: null } }));
    const cache = createDvolCache();
    const ask = () => optionsDvol(cache, { fetch: f.fetch }, req(), NOW);
    await expect(Promise.all([ask(), ask()])).rejects.toBeInstanceOf(UpstreamError);
    expect(f.urls).toHaveLength(1);
    fail = false;
    await Promise.all([ask(), ask()]);
    await ask();
    expect(f.urls).toHaveLength(2);
    vi.advanceTimersByTime(DVOL_CACHE_MS);
    await ask();
    expect(f.urls).toHaveLength(3);
  });

  it('drops the oldest range once the cache is full', async () => {
    const f = upstream();
    const cache = createDvolCache();
    const ask = (i: number) => optionsDvol(cache, { fetch: f.fetch }, req({ from: NOW - 3600 - i * 60 }), NOW);
    for (let i = 0; i <= DVOL_CACHE_ENTRIES; i++) await ask(i);
    const asked = f.urls.length;
    await ask(DVOL_CACHE_ENTRIES);
    expect(f.urls).toHaveLength(asked);
    await ask(0);
    expect(f.urls).toHaveLength(asked + 1);
  });
});
