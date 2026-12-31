import { readdir, readFile, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { applyPendingRestore } from './applyPending.ts';
import { manifest, tempDir, write } from './testData.ts';

const OLD = ['alerts.json', 'candles.sqlite', 'candles.sqlite-wal', 'settings/old.json', 'images/index.json'];
const NEW = ['alerts.json', 'paper.json', 'settings/new.json'];
const NOW = 1000;
const LINE = '[backup] restored the backup of 2026-01-02T03:04:05.000Z (Vost 1.2.3): 3 files; the data from before is in .before-restore-1000';

let dir: string;
let logs: string[];
const log = (line: string) => logs.push(line);
const apply = (options = {}) => applyPendingRestore(dir, log, { now: () => NOW, ...options });

beforeEach(async () => {
  dir = await tempDir('apply');
  logs = [];
});
afterEach(() => rm(dir, { recursive: true, force: true }));

/** Every file under `dir` with its content. */
async function tree(at: string = dir, rel = ''): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const e of await readdir(path.join(at, rel), { withFileTypes: true })) {
    const name = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) Object.assign(out, await tree(at, name));
    else out[name] = await readFile(path.join(at, name), 'utf8');
  }
  return out;
}

async function seed(pending = '.restore-pending'): Promise<void> {
  for (const name of OLD) await write(dir, name, `old ${name}`);
  await write(dir, `${pending}/vost-backup.json`, manifest({ files: 3 }));
  for (const name of NEW) await write(dir, `${pending}/${name}`, `new ${name}`);
}

const END_STATE = Object.fromEntries([...NEW.map((n) => [n, `new ${n}`]), ...OLD.map((n) => [`.before-restore-1000/${n}`, `old ${n}`])]);

describe('applyPendingRestore', () => {
  it('changes nothing without a pending restore, and removes leftover temp folders', async () => {
    for (const name of OLD) await write(dir, name, `old ${name}`);
    await write(dir, '.backup-tmp-1/a', 'x');
    await write(dir, '.restore-upload-2/b', 'y');
    await write(dir, '.before-restore-3/c', 'z');
    await apply();
    expect(await tree()).toEqual({ ...Object.fromEntries(OLD.map((n) => [n, `old ${n}`])), '.before-restore-3/c': 'z' });
    expect(logs).toEqual([]);
  });

  it('does nothing for a data folder that does not exist yet', async () => {
    await applyPendingRestore(path.join(dir, 'none'), log);
    expect(await readdir(dir)).toEqual([]);
  });

  it('moves the old data aside and the backup into place', async () => {
    await seed();
    await write(dir, '.before-restore-3/c', 'z');
    await apply();
    expect(await tree()).toEqual({ ...END_STATE, '.before-restore-3/c': 'z' });
    expect((await readdir(dir)).sort()).toEqual(['.before-restore-1000', '.before-restore-3', 'alerts.json', 'paper.json', 'settings']);
    expect(logs).toEqual([LINE]);
  });

  it('finishes a restore stopped during phase 1', async () => {
    await seed('.restore-applying');
    await write(dir, '.restore-applying/.restore-before', '.before-restore-1000');
    await rename(path.join(dir, 'alerts.json'), path.join(await makeBefore(), 'alerts.json'));
    await apply({ now: () => 5000 });
    expect(await tree()).toEqual(END_STATE);
    expect(logs).toEqual([LINE]);
  });

  it('finishes a restore stopped during phase 2', async () => {
    await seed('.restore-applying');
    await write(dir, '.restore-applying/.restore-before', '.before-restore-1000');
    const before = await makeBefore();
    for (const name of ['alerts.json', 'candles.sqlite', 'candles.sqlite-wal', 'settings', 'images']) await rename(path.join(dir, name), path.join(before, name));
    await write(dir, '.restore-applying/.restore-phase2', '');
    await rename(path.join(dir, '.restore-applying/paper.json'), path.join(dir, 'paper.json'));
    await apply({ now: () => 5000 });
    expect(await tree()).toEqual(END_STATE);
  });

  // A whole seed and two starts for every move there is, each start syncing to disk: seconds on a slow one.
  it('ends the same however many moves it made before it was stopped', { timeout: 60_000 }, async () => {
    let stops = 0;
    for (let allowed = 0; ; allowed++) {
      await rm(dir, { recursive: true, force: true });
      await seed();
      let moves = 0;
      const stopping = async (from: string, to: string) => {
        if (moves++ >= allowed) throw new Error('stopped');
        await rename(from, to);
      };
      const stopped = await apply({ rename: stopping }).then(
        () => false,
        (err: Error) => err.message === 'stopped',
      );
      if (!stopped) break;
      stops++;
      await apply();
      expect(await tree(), `stopped after ${allowed} moves`).toEqual(END_STATE);
    }
    expect(stops).toBeGreaterThan(8); // the start, the markers, every entry of both phases and the end
    expect(await tree()).toEqual(END_STATE);
  });

  it('applies a later restore on top of one it has to finish first', async () => {
    await seed('.restore-applying');
    await write(dir, '.restore-pending/vost-backup.json', manifest());
    await write(dir, '.restore-pending/later.json', 'later');
    let now = NOW;
    await applyPendingRestore(dir, log, { now: () => now++ });
    const files = await tree();
    expect(files['later.json']).toBe('later');
    expect(Object.keys(files).filter((n) => !n.startsWith('.before-restore-'))).toEqual(['later.json']);
    expect(logs).toHaveLength(2);
  });

  it('leaves the data alone when the pending folder holds no backup', async () => {
    await write(dir, 'alerts.json', 'old');
    await write(dir, '.restore-pending/alerts.json', 'new');
    await apply();
    expect((await tree())['alerts.json']).toBe('old');
    expect(logs[0]).toContain('holds no backup');
  });

  async function makeBefore(): Promise<string> {
    const before = path.join(dir, '.before-restore-1000');
    await write(before, '.keep', '');
    await rm(path.join(before, '.keep'));
    return before;
  }
});
