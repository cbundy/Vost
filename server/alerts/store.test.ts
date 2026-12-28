import { mkdtemp, readdir, readFile, rm, writeFile, chmod } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { newAlert, parseAlertInput } from './model.ts';
import { LAZY_FLUSH_MS, createAlertStore } from './store.ts';

let dir = '';
let clock = 1_000_000;
const logs: string[] = [];
const mk = (d = dir) => createAlertStore({ dir: d, now: () => clock, log: (l) => logs.push(l) });
const alert = (id: string) => newAlert(parseAlertInput({ provider: 'binance', symbol: 'BTCUSDT', condition: 'crossing', level: 1 }, 0), id, 1);

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'vost-store-'));
  clock = 1_000_000;
  logs.length = 0;
});
afterEach(() => rm(dir, { recursive: true, force: true }));

describe('alert store', () => {
  it('a missing file is an empty list', async () => {
    expect(await mk().load()).toEqual([]);
  });

  it('round trips and leaves no temp file', async () => {
    const s = mk();
    await s.load();
    await s.save([alert('a'), alert('b')]);
    expect((await mk().load()).map((a) => a.id)).toEqual(['a', 'b']);
    expect(await readdir(dir)).toEqual(['alerts.json']);
    expect(JSON.parse(await readFile(path.join(dir, 'alerts.json'), 'utf8')).version).toBe(2);
    expect(await mk().load()).toEqual([alert('a'), alert('b')]);
  });

  it('loads a version 1 file converted and writes it as version 2 on the next save', async () => {
    const file = path.join(dir, 'alerts.json');
    await writeFile(file, await readFile(new URL('./fixtures/alerts-v1.json', import.meta.url), 'utf8'));
    const s = mk();
    const loaded = await s.load();
    const common = { check: 'instant', trigger: 'once', expiresAt: null, notify: { toast: true, email: false, webhook: null, sound: 'default' }, held: false, lastBarTime: null, lastFiredBar: null };
    expect(loaded).toEqual([
      {
        ...common, id: 'up', provider: 'binance', symbol: 'BTCUSDT', conditions: [{ kind: 'crosses-above', level: 65000 }], interval: '1m', note: 'take profit',
        createdAt: 1700000000000, status: 'active', fireCount: 0, lastFiredAt: null, lastPrice: 64000, triggeredAt: null, triggerPrice: null,
      },
      {
        ...common, id: 'down', provider: 'yahoo', symbol: 'AAPL', conditions: [{ kind: 'crosses-below', level: 150.5 }], interval: '1m', note: '',
        createdAt: 1700000001000, status: 'triggered', fireCount: 1, lastFiredAt: 1700000002000, lastPrice: 150, triggeredAt: 1700000002000, triggerPrice: 150,
        telegram: 'failed', telegramError: 'chat not found',
      },
      {
        ...common, id: 'gone', provider: 'stooq', symbol: 'AAPL.US', conditions: [{ kind: 'crossing', level: 10 }], interval: '1m', note: '',
        createdAt: 1700000003000, status: 'active', fireCount: 0, lastFiredAt: null, lastPrice: null, triggeredAt: null, triggerPrice: null,
      },
    ]);
    expect(logs).toEqual(['[alerts] dropped an alert that could not be converted (id broken)']);
    expect(JSON.parse(await readFile(file, 'utf8')).version).toBe(1);
    await s.save(loaded);
    expect(JSON.parse(await readFile(file, 'utf8'))).toEqual({ version: 2, alerts: loaded });
    expect(await mk().load()).toEqual(loaded);
    expect(await readdir(dir)).toEqual(['alerts.json']);
  });

  it('creates the dir on first write', async () => {
    const nested = path.join(dir, 'a', 'b');
    const s = mk(nested);
    await s.load();
    expect(s.writable).toBe(true);
    await s.save([alert('a')]);
    expect(await readdir(nested)).toEqual(['alerts.json']);
  });

  it('serializes concurrent saves: the last call wins and the file is whole', async () => {
    const s = mk();
    await s.load();
    await Promise.all(Array.from({ length: 20 }, (_, i) => s.save(Array.from({ length: i + 1 }, (_, j) => alert(`x${j}`)))));
    expect(await readdir(dir)).toEqual(['alerts.json']);
    expect(JSON.parse(await readFile(path.join(dir, 'alerts.json'), 'utf8')).alerts).toHaveLength(20);
  });

  it.each([
    ['bad JSON', '{nope'],
    ['wrong version', JSON.stringify({ version: 3, alerts: [] })],
  ])('moves a file with %s aside and starts empty', async (_n, content) => {
    await writeFile(path.join(dir, 'alerts.json'), content);
    expect(await mk().load()).toEqual([]);
    expect(await readdir(dir)).toEqual([`alerts.json.bad-${clock}`]);
    expect(await readFile(path.join(dir, `alerts.json.bad-${clock}`), 'utf8')).toBe(content);
    expect(logs.join('\n')).toContain('moved bad file to alerts.json.bad-');
  });

  it('a dir under a file is not writable and saving rejects', async () => {
    await writeFile(path.join(dir, 'file'), 'x');
    const s = mk(path.join(dir, 'file', 'data'));
    expect(await s.load()).toEqual([]);
    expect(s.writable).toBe(false);
    await expect(s.save([])).rejects.toThrow();
  });

  it.skipIf(process.getuid?.() === 0)('a read-only dir is not writable', async () => {
    await chmod(dir, 0o500);
    const s = mk();
    await s.load();
    expect(s.writable).toBe(false);
    await chmod(dir, 0o700);
  });

  it('flush writes a held change at once', async () => {
    const s = mk();
    await s.load();
    await s.save([alert('a')]);
    clock += 1000;
    s.saveLazy([alert('a'), alert('b')]);
    await s.flush();
    expect(JSON.parse(await readFile(path.join(dir, 'alerts.json'), 'utf8')).alerts).toHaveLength(2);
  });

  it('flushes lastPrice at most once a minute: a change within a minute of the last write waits for the next call or flush', async () => {
    const s = mk();
    await s.load();
    await s.save([alert('a')]);
    const count = async () => JSON.parse(await readFile(path.join(dir, 'alerts.json'), 'utf8')).alerts.length;
    clock += 10_000;
    s.saveLazy([alert('a'), alert('b')]);
    await new Promise((r) => setTimeout(r, 30));
    expect(await count()).toBe(1);
    clock += LAZY_FLUSH_MS;
    s.saveLazy([alert('a'), alert('b'), alert('c')]);
    await s.flush();
    expect(await count()).toBe(3);
  });
});
