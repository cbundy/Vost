/**
 * Puts a waiting restore in place, at start, before any store opens. The swap is made of renames and records how far it
 * got, so a server stopped at any point finishes the job at its next start and never mixes old and new files:
 *
 *   1. `.restore-pending` becomes `.restore-applying`, which is given the name of a new `.before-restore-<ms>` folder.
 *   2. Phase 1: every entry of the data folder moves into that folder. Then the `phase2` marker is written.
 *   3. Phase 2: every file of the backup moves up into the data folder, and `.restore-applying` goes.
 *
 * The `.before-restore-<ms>` folders are never deleted.
 */
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { manifestIn } from './archive.ts';
import { syncDir } from './fsync.ts';
import { APPLYING_DIR, BACKUP_TMP_PREFIX, BEFORE_MARKER, BEFORE_PREFIX, MANIFEST_NAME, PENDING_DIR, PHASE2_MARKER, UPLOAD_PREFIX, isReserved } from './names.ts';

export interface ApplyOptions {
  now?: () => number;
  /** Test seam: a move that fails stands for a server stopped there. */
  rename?: (from: string, to: string) => Promise<void>;
}

async function entries(dir: string): Promise<string[]> {
  try {
    return await readdir(dir);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw err;
  }
}

const exists = async (file: string): Promise<boolean> =>
  stat(file).then(
    () => true,
    (err) => {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return false;
      throw err;
    },
  );

export async function applyPendingRestore(dir: string, log: (line: string) => void, options: ApplyOptions = {}): Promise<void> {
  const move = options.rename ?? rename;
  const applying = path.join(dir, APPLYING_DIR);
  const pending = path.join(dir, PENDING_DIR);
  const names = await entries(dir);

  // Left by a download or an upload that the server did not live to finish (or by a finished restore).
  for (const name of names) {
    if (!name.startsWith(BACKUP_TMP_PREFIX) && !name.startsWith(UPLOAD_PREFIX)) continue;
    await rm(path.join(dir, name), { recursive: true, force: true }).catch((err) => log(`[backup] cannot remove ${name}: ${(err as Error).message}`));
  }

  // A restore that was stopped half way is finished first; one stored after it then applies on top.
  if (names.includes(APPLYING_DIR)) await swap();
  if (names.includes(PENDING_DIR)) {
    if (!(await manifestIn(pending))) return log(`[backup] ${PENDING_DIR} holds no backup: left as it is`);
    await move(pending, applying);
    await syncDir(dir);
    await swap();
  }

  /** Writes a marker whole: a name read back is never half written. */
  async function mark(file: string, text: string): Promise<void> {
    const tmp = `${file}.tmp-${process.pid}`;
    await writeFile(tmp, text, { flush: true });
    await move(tmp, file);
    await syncDir(applying);
  }

  async function swap(): Promise<void> {
    const manifest = await manifestIn(applying);
    const marker = path.join(applying, BEFORE_MARKER);
    let before = await readFile(marker, 'utf8').catch((err) => {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return '';
      throw err;
    });
    if (!before) {
      let ms = (options.now ?? Date.now)();
      while (await exists(path.join(dir, `${BEFORE_PREFIX}${ms}`))) ms++;
      before = `${BEFORE_PREFIX}${ms}`;
      await mark(marker, before);
    }
    const old = path.join(dir, before);
    await mkdir(old, { recursive: true });

    const phase2 = path.join(applying, PHASE2_MARKER);
    if (!(await exists(phase2))) {
      for (const name of await entries(dir)) if (!isReserved(name)) await move(path.join(dir, name), path.join(old, name));
      await syncDir(old);
      await syncDir(dir);
      await mark(phase2, '');
    }

    for (const name of await entries(applying)) {
      if (name === MANIFEST_NAME || isReserved(name) || name.startsWith(`${PHASE2_MARKER}.tmp-`) || name.startsWith(`${BEFORE_MARKER}.tmp-`)) continue;
      await move(path.join(applying, name), path.join(dir, name));
    }
    await syncDir(dir);

    // Renamed away in one step: a half removed `.restore-applying` would read as a swap not yet begun.
    const done = path.join(dir, `${UPLOAD_PREFIX}done-${(options.now ?? Date.now)()}`);
    await move(applying, done);
    await syncDir(dir);
    await rm(done, { recursive: true, force: true }).catch((err) => log(`[backup] cannot remove ${path.basename(done)}: ${(err as Error).message}`));
    log(`[backup] restored the backup of ${manifest?.created ?? 'an unknown date'} (Vost ${manifest?.version ?? 'unknown'}): ${manifest?.files ?? 0} files; the data from before is in ${before}`);
  }
}
