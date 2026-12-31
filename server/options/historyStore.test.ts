import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { OptionsHistoryRow } from '../../shared/options.ts';
import { FILE_NAME, openOptionsHistoryStore } from './historyStore.ts';

let dir: string;
const logs: string[] = [];
const open = (at = dir) => openOptionsHistoryStore({ dir: at, log: (l) => logs.push(l) });
const row = (time: number, total = 1, strikes: Array<[number, number]> = [[90_000, -5.5], [100_000, 7]]): OptionsHistoryRow => ({ time, spot: 95_000, total, above: 7, below: -5.5, strikes, atmIv: 0.55, rr25: -0.03 });
const ALL = [0, 1_000_000_000, 300, 10_000] as const;

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'vost-options-'));
  logs.length = 0;
});
afterEach(() => rm(dir, { recursive: true, force: true }));

describe('options history store', () => {
  it('snapshot writes a consistent copy while the store is open, and is false when off', async () => {
    const store = await open();
    store.upsert('BTC', row(300));
    const copy = path.join(dir, 'copy.sqlite');
    expect(await store.snapshot(copy)).toBe(true);
    store.upsert('BTC', row(600)); // later writes are not in it
    const db = new DatabaseSync(copy, { readOnly: true });
    expect(db.prepare('SELECT count(*) AS n FROM history').get()).toMatchObject({ n: 1 });
    db.close();
    store.close();
    expect(await store.snapshot(path.join(dir, 'closed.sqlite'))).toBe(false);
    await writeFile(path.join(dir, 'blocker'), '');
    const off = await open(path.join(dir, 'blocker'));
    expect(off.on).toBe(false);
    expect(await off.snapshot(path.join(dir, 'off.sqlite'))).toBe(false);
  });

  it('keeps one row per currency and time, the later write', async () => {
    const store = await open();
    expect(store.on).toBe(true);
    store.upsert('BTC', row(300, 1));
    store.upsert('BTC', row(300, 2));
    store.upsert('ETH', row(300, 3));
    expect(store.stats()).toMatchObject({ on: true, rows: 2 });
    expect(store.range('BTC', ...ALL)).toEqual([row(300, 2)]);
    store.close();
  });

  it('answers a range ascending, inclusive at both ends and without duplicates', async () => {
    const store = await open();
    for (const t of [1200, 300, 900, 600, 900]) store.upsert('BTC', row(t));
    expect(store.range('BTC', 600, 1200, 300, 10).map((r) => r.time)).toEqual([600, 900, 1200]);
    expect(store.range('BTC', 601, 1199, 300, 10).map((r) => r.time)).toEqual([900]);
    expect(store.range('BTC', 0, 1200, 300, 2).map((r) => r.time)).toEqual([300, 600]);
    expect(store.range('ETH', 0, 1200, 300, 10)).toEqual([]);
    store.close();
  });

  it('keeps the last row of each step bucket', async () => {
    const store = await open();
    for (const t of [0, 300, 600, 900, 1500, 1800]) store.upsert('BTC', row(t, t));
    expect(store.range('BTC', 0, 1800, 900, 10).map((r) => [r.time, r.total])).toEqual([[600, 600], [1500, 1500], [1800, 1800]]);
    // The last row inside the range, not beyond it.
    expect(store.range('BTC', 0, 300, 900, 10).map((r) => r.time)).toEqual([300]);
    store.close();
  });

  it('prunes what is older and names the oldest time left', async () => {
    const store = await open();
    for (const t of [300, 600, 900]) {
      store.upsert('BTC', row(t));
      store.upsert('ETH', row(t));
    }
    expect(store.oldest('BTC')).toBe(300);
    store.prune(600);
    for (const c of ['BTC', 'ETH'] as const) expect(store.range(c, ...ALL).map((r) => r.time)).toEqual([600, 900]);
    expect(store.oldest('ETH')).toBe(600);
    store.prune(901);
    expect(store.oldest('BTC')).toBeNull();
    store.close();
  });

  it('keeps the rows across a restart', async () => {
    const first = await open();
    first.upsert('BTC', row(300));
    first.close();
    expect(first.range('BTC', ...ALL)).toEqual([]);
    first.upsert('BTC', row(600)); // after close: a no-op
    const second = await open();
    expect(second.range('BTC', ...ALL)).toEqual([row(300)]);
    second.close();
  });

  const expectOff = (store: Awaited<ReturnType<typeof open>>) => {
    expect(store.on).toBe(false);
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatch(/^\[options-history\] store off: /);
    store.upsert('BTC', row(300));
    store.prune(1);
    expect(store.range('BTC', ...ALL)).toEqual([]);
    expect(store.oldest('BTC')).toBeNull();
    expect(store.stats()).toEqual({ on: false, rows: 0, bytes: 0 });
    store.close();
  };

  it('is off when the folder cannot be written', async () => {
    await writeFile(path.join(dir, 'file'), 'x');
    expectOff(await open(path.join(dir, 'file', 'data')));
  });

  it('is off when the file cannot be opened', async () => {
    await mkdir(path.join(dir, FILE_NAME));
    expectOff(await open());
  });

  // Root may write a read-only file, so there is nothing to see there.
  it.runIf(process.getuid?.() !== 0)('is off for a read-only file, not failing at the first tick', async () => {
    (await open()).close();
    await chmod(path.join(dir, FILE_NAME), 0o444);
    expectOff(await open());
  });

  it('is off and leaves a broken file as it is', async () => {
    const file = path.join(dir, FILE_NAME);
    const junk = Buffer.from('this is not a database '.repeat(100));
    await writeFile(file, junk);
    expectOff(await open());
    expect((await readFile(file)).equals(junk)).toBe(true);
  });

  it('is off and leaves a file of another schema version as it is', async () => {
    const file = path.join(dir, FILE_NAME);
    const db = new DatabaseSync(file);
    db.exec('CREATE TABLE history (x INTEGER); PRAGMA user_version = 99');
    db.close();
    const before = await readFile(file);
    expectOff(await open());
    expect(logs[0]).toContain('schema version 99, expected 1');
    expect((await readFile(file)).equals(before)).toBe(true);
  });

  describe('a file recorded before the volatility figures', () => {
    // The table and statements of version 1 as released, which a file on disk has and an older server runs.
    const OLD_TABLE = `CREATE TABLE history (
      currency TEXT NOT NULL, time INTEGER NOT NULL,
      spot REAL NOT NULL, total REAL NOT NULL, above REAL NOT NULL, below REAL NOT NULL, strikes TEXT NOT NULL,
      PRIMARY KEY (currency, time)
    )`;
    const OLD_INSERT = 'INSERT OR REPLACE INTO history (currency, time, spot, total, above, below, strikes) VALUES (?, ?, ?, ?, ?, ?, ?)';
    const OLD_SELECT = 'SELECT time, spot, total, above, below, strikes FROM history WHERE currency = ? ORDER BY time';
    const old = (time: number) => ({ ...row(time), atmIv: null, rr25: null });

    function writeOldFile(): void {
      const db = new DatabaseSync(path.join(dir, FILE_NAME));
      db.exec(`${OLD_TABLE}; PRAGMA user_version = 1`);
      for (const time of [300, 600]) db.prepare(OLD_INSERT).run('BTC', time, 95_000, 1, 7, -5.5, JSON.stringify(row(time).strikes));
      db.close();
    }
    const columns = () => {
      const db = new DatabaseSync(path.join(dir, FILE_NAME));
      const names = (db.prepare('PRAGMA table_info(history)').all() as Array<{ name: string }>).map((c) => c.name);
      const { user_version } = db.prepare('PRAGMA user_version').get() as { user_version: number };
      db.close();
      return { names, user_version };
    };

    it('gains the two columns, keeps every row and takes new figures', async () => {
      writeOldFile();
      const store = await open();
      expect(store.on).toBe(true);
      expect(store.range('BTC', ...ALL)).toEqual([old(300), old(600)]);
      store.upsert('BTC', row(900));
      store.upsert('BTC', { ...row(1200), atmIv: 0, rr25: null });
      expect(store.range('BTC', ...ALL)).toEqual([old(300), old(600), row(900), { ...row(1200), atmIv: 0, rr25: null }]);
      store.close();
    });

    it('is left as it is by a second opening', async () => {
      writeOldFile();
      (await open()).close();
      const after = columns();
      expect(after).toEqual({ names: ['currency', 'time', 'spot', 'total', 'above', 'below', 'strikes', 'atm_iv', 'rr25'], user_version: 1 });
      const again = await open();
      expect(again.on).toBe(true);
      expect(again.range('BTC', ...ALL)).toEqual([old(300), old(600)]);
      again.close();
      expect(columns()).toEqual(after);
      expect(logs).toEqual([]);
    });

    it('adds only the column that is missing', async () => {
      writeOldFile();
      const db = new DatabaseSync(path.join(dir, FILE_NAME));
      db.exec('ALTER TABLE history ADD COLUMN atm_iv REAL; UPDATE history SET atm_iv = 0.4');
      db.close();
      const store = await open();
      expect(store.range('BTC', ...ALL).map((r) => [r.atmIv, r.rr25])).toEqual([[0.4, null], [0.4, null]]);
      store.close();
    });

    it('still opens in an older server, which reads and writes its rows', async () => {
      writeOldFile();
      const store = await open();
      store.upsert('BTC', row(900));
      store.close();
      const db = new DatabaseSync(path.join(dir, FILE_NAME));
      // What an older server does on opening: the version check, then its own schema.
      expect(db.prepare('PRAGMA user_version').get()).toEqual({ user_version: 1 });
      db.exec(OLD_TABLE.replace('CREATE TABLE', 'CREATE TABLE IF NOT EXISTS'));
      db.prepare(OLD_INSERT).run('BTC', 1200, 95_000, 1, 7, -5.5, '[]');
      expect(db.prepare(OLD_SELECT).all('BTC').map((r) => (r as { time: number }).time)).toEqual([300, 600, 900, 1200]);
      db.close();
      const newer = await open();
      expect(newer.range('BTC', ...ALL).map((r) => r.atmIv)).toEqual([null, null, 0.55, null]);
      newer.close();
    });
  });

  it('takes about 4 KB a row (the figure in docs/DEPLOYMENT.md)', async () => {
    const store = await open();
    // Deribit listed 102 BTC and 89 ETH strikes when this was written.
    let seed = 1;
    const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    const rows = 288; // one day of one currency
    for (let i = 0; i < rows; i++) {
      const strikes = Array.from({ length: 102 }, (_, k): [number, number] => [20_000 + k * 2000, (random() - 0.5) * 3e7]);
      store.upsert('BTC', row(i * 300, (random() - 0.5) * 1e9, strikes));
    }
    store.close(); // folds the WAL into the file
    const again = await open();
    const perRow = again.stats().bytes / rows;
    again.close();
    expect(perRow).toBeGreaterThan(3500);
    expect(perRow).toBeLessThan(4500);
  });
});
