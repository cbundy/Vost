import { readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openCandleStore } from '../candles/store.ts';
import { openOptionsHistoryStore } from '../options/historyStore.ts';
import { extractBackup, listFiles, measure, prepareBackup } from './archive.ts';
import { CANDLE, OPTIONS_ROW, SERIES, openDatabases, tempDir, write } from './testData.ts';
import { readTar } from './tar.ts';

const IMAGE = 'a'.repeat(64);
const KEPT = ['alerts.json', 'foo.json.bad-1', `images/${IMAGE}`, 'paper.json', 'settings/a.json'];
const SKIPPED = ['x.json.tmp-123-4', 'settings/a.json.tmp-9', '.before-restore-1/old.json', '.restore-pending/p.json', '.restore-applying/q.json', '.restore-upload-2/u.json', '.backup-tmp-3/t.json', 'lost+found/x', 'vost-backup.json'];

let dir: string;
let out: string;
beforeEach(async () => {
  dir = await tempDir('archive');
  out = await tempDir('extract');
  for (const name of [...KEPT, ...SKIPPED]) await write(dir, name, `text of ${name}`);
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
  await rm(out, { recursive: true, force: true });
});

const off = { snapshot: async () => false };
const temps = async () => (await readdir(dir)).filter((n) => n.startsWith('.backup-tmp-') && n !== '.backup-tmp-3');

async function entryNames(tar: AsyncGenerator<Buffer>): Promise<string[]> {
  const names: string[] = [];
  for await (const entry of readTar(tar)) names.push(entry.name);
  return names;
}

describe('backup archive', () => {
  it('starts with the manifest and holds every file but the skipped ones, the databases as snapshots', async () => {
    const databases = await openDatabases(dir);
    expect(await readdir(dir)).toContain('candles.sqlite-wal'); // the rows are not in the main file yet
    await symlink('/etc/hostname', path.join(dir, 'link'));

    const backup = await prepareBackup({ dir, version: '1.2.3', databases, now: Date.UTC(2026, 0, 2, 3, 4, 5) });
    const manifest = await extractBackup(backup.tar, out);
    await backup.cleanup();

    const expected = [...KEPT, 'candles.sqlite', 'options-history.sqlite'].sort();
    expect((await listFiles(out)).sort()).toEqual(expected); // listFiles leaves out the manifest
    let bytes = 0;
    for (const name of expected) bytes += (await readFile(path.join(out, name))).length;
    expect(manifest).toEqual({ format: 1, app: 'vost', version: '1.2.3', created: '2026-01-02T03:04:05.000Z', files: expected.length, bytes });
    expect(await readFile(path.join(out, 'foo.json.bad-1'), 'utf8')).toBe('text of foo.json.bad-1');
    expect((await readdir(out)).filter((n) => /-wal$|-shm$/.test(n))).toEqual([]);

    const candles = await openCandleStore({ dir: out });
    const options = await openOptionsHistoryStore({ dir: out });
    expect(candles.range(SERIES, 0, 10_000)).toEqual([CANDLE]);
    expect(options.range('BTC', 0, 10_000, 300, 10)).toEqual([OPTIONS_ROW]);
    for (const store of [candles, options, databases.candles, databases.optionsHistory]) store.close();
    expect(await temps()).toEqual([]);
  });

  it('names the manifest first', async () => {
    const backup = await prepareBackup({ dir, version: '1', databases: { candles: off, optionsHistory: off }, now: 1 });
    expect((await entryNames(backup.tar))[0]).toBe('vost-backup.json');
    await backup.cleanup();
  });

  it('archives the file of a store that is off as it is on disk', async () => {
    await writeFile(path.join(dir, 'candles.sqlite'), 'not a database');
    await writeFile(path.join(dir, 'candles.sqlite-wal'), 'log');
    const backup = await prepareBackup({ dir, version: '1', databases: { candles: off, optionsHistory: off }, now: 1 });
    const contents: Record<string, string> = {};
    for await (const entry of readTar(backup.tar)) {
      const parts: Buffer[] = [];
      for await (const part of entry.body) parts.push(part);
      contents[entry.name] = Buffer.concat(parts).toString();
    }
    await backup.cleanup();
    expect(contents['candles.sqlite']).toBe('not a database');
    expect(contents['candles.sqlite-wal']).toBeUndefined();
  });

  it('keeps the file as it was when the server replaces it during the download', async () => {
    const backup = await prepareBackup({ dir, version: '1', databases: { candles: off, optionsHistory: off }, now: 1 });
    await rm(path.join(dir, 'paper.json'));
    await writeFile(path.join(dir, 'paper.json'), 'a much longer text than before, written later');
    await extractBackup(backup.tar, out);
    await backup.cleanup();
    expect(await readFile(path.join(out, 'paper.json'), 'utf8')).toBe('text of paper.json');
  });

  it('removes its temp folder when the stream is given up, or a snapshot fails', async () => {
    const backup = await prepareBackup({ dir, version: '1', databases: { candles: off, optionsHistory: off }, now: 1 });
    expect(await temps()).toEqual(['.backup-tmp-1']);
    const stream = Readable.from(backup.tar, { objectMode: false });
    await new Promise<void>((resolve) => stream.once('data', () => resolve()));
    stream.destroy();
    await backup.cleanup();
    expect(await temps()).toEqual([]);

    const failing = { snapshot: async () => Promise.reject(new Error('disk full')) };
    await expect(prepareBackup({ dir, version: '1', databases: { candles: failing, optionsHistory: off }, now: 1 })).rejects.toThrow('disk full');
    expect(await temps()).toEqual([]);
  });

  it('measures what a backup would hold, the write-ahead logs included', async () => {
    let bytes = 0;
    for (const name of KEPT) bytes += `text of ${name}`.length;
    expect(await measure(dir)).toEqual({ files: KEPT.length, bytes });
    await writeFile(path.join(dir, 'candles.sqlite'), '123');
    await writeFile(path.join(dir, 'candles.sqlite-wal'), '4567');
    expect(await measure(dir)).toEqual({ files: KEPT.length + 1, bytes: bytes + 7 });
  });
});
