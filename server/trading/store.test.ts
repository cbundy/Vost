import { chmod, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { newState } from './model.ts';
import { createTradingStore, LAZY_FLUSH_MS } from './store.ts';

let dir = '';
let clock = 1_000_000;
const logs: string[] = [];
const mk = (d = dir) => createTradingStore({ dir: d, now: () => clock, log: (l) => logs.push(l) });
const balance = async () => JSON.parse(await readFile(path.join(dir, 'paper.json'), 'utf8')).account.cash;

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'vost-paper-'));
  clock = 1_000_000;
  logs.length = 0;
});
afterEach(() => rm(dir, { recursive: true, force: true }));

describe('trading store', () => {
  it('a missing file is a fresh account', async () => {
    expect(await mk().load()).toEqual(newState());
  });

  it('loads settings saved before the Show on chart ones with those on', async () => {
    const state = newState();
    const { showOrders: _o, showPositions: _p, showFills: _f, showPnl: _n, ...old } = { ...state.settings, maxContracts: 7 };
    await writeFile(path.join(dir, 'paper.json'), JSON.stringify({ version: 1, ...state, settings: old }));
    expect((await mk().load()).settings).toMatchObject({ maxContracts: 7, showOrders: true, showPositions: true, showFills: true, showPnl: true });
  });

  it('round trips, versioned, and leaves no temp file', async () => {
    const s = mk();
    await s.load();
    const state = newState(500, 0.001);
    await s.save(state);
    expect(await mk().load()).toEqual(state);
    expect(await readdir(dir)).toEqual(['paper.json']);
    expect(JSON.parse(await readFile(path.join(dir, 'paper.json'), 'utf8')).version).toBe(1);
  });

  it('keeps what agents used today across a restart', async () => {
    const s = mk();
    await s.load();
    const state = { ...newState(), agentUsage: { day: '2026-01-05', value: 419.5 } };
    await s.save(state);
    expect(await mk().load()).toEqual(state);
  });

  it.each([
    ['not an object', 7],
    ['no day', { value: 1 }],
    ['a day that is no date', { day: 'today', value: 1 }],
    ['a value that is no number', { day: '2026-01-05', value: '1' }],
    ['a value below 0', { day: '2026-01-05', value: -1 }],
  ])('loads agent usage that is %s as none, and keeps the account', async (_name, agentUsage) => {
    await writeFile(path.join(dir, 'paper.json'), JSON.stringify({ version: 1, ...newState(500), agentUsage }));
    expect(await mk().load()).toEqual(newState(500));
  });

  it.each([
    ['bad JSON', '{nope'],
    ['wrong version', JSON.stringify({ ...newState(), version: 2 })],
    ['no account', JSON.stringify({ version: 1, orders: [], fills: [], positions: [] })],
  ])('moves a file with %s aside and starts fresh', async (_name, content) => {
    await writeFile(path.join(dir, 'paper.json'), content);
    const s = mk();
    expect(await s.load()).toEqual(newState());
    expect(s.writable).toBe(true);
    expect(await readdir(dir)).toEqual([`paper.json.bad-${clock}`]);
    expect(await readFile(path.join(dir, `paper.json.bad-${clock}`), 'utf8')).toBe(content);
  });

  it('a dir under a file is not writable and saving rejects', async () => {
    await writeFile(path.join(dir, 'file'), 'x');
    const s = mk(path.join(dir, 'file', 'data'));
    expect(await s.load()).toEqual(newState());
    expect(s.writable).toBe(false);
    await expect(s.save(newState())).rejects.toThrow();
  });

  it.skipIf(process.getuid?.() === 0)('a read-only dir is not writable', async () => {
    await chmod(dir, 0o500);
    const s = mk();
    await s.load();
    expect(s.writable).toBe(false);
    await chmod(dir, 0o700);
  });

  it('holds a price-only change for a minute, and never writes it over a newer save', async () => {
    const s = mk();
    await s.load();
    await s.save(newState(1));
    s.saveLazy(newState(2));
    await s.flush();
    expect(await balance()).toBe(2);
    s.saveLazy(newState(3)); // held
    await s.save(newState(4));
    await s.flush();
    expect(await balance()).toBe(4);
    clock += LAZY_FLUSH_MS;
    s.saveLazy(newState(5));
    await s.flush();
    expect(await balance()).toBe(5);
  });
});
