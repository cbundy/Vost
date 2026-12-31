/**
 * What goes into a backup archive and how one is read back. The archive is a tar (compressed by the caller) whose first
 * entry is `vost-backup.json`, followed by every file of the data folder.
 */
import { copyFile, link, mkdir, open, readFile, readdir, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import type { BackupManifest } from '../../shared/backup.ts';
import { FILE_NAME as CANDLES_FILE } from '../candles/store.ts';
import { FILE_NAME as OPTIONS_FILE } from '../options/historyStore.ts';
import { BACKUP_TMP_PREFIX, FORMAT, MANIFEST_NAME, isReserved } from './names.ts';
import { quickCheck } from './quickCheck.ts';
import { packTar, readTar, TarError, type TarEntry, type TarSource } from './tar.ts';

const MAX_MANIFEST_BYTES = 64 * 1024;
const SQLITE_FILES = [CANDLES_FILE, OPTIONS_FILE];
const SIDECARS = new Set(SQLITE_FILES.flatMap((f) => [`${f}-wal`, `${f}-shm`]));
const ATOMIC_TEMP = /\.tmp-\d+(-\d+)?$/;

/** A database the server has open: `snapshot` writes a consistent copy to `file`, or answers false when it is off. */
export interface SnapshotSource {
  snapshot(file: string): Promise<boolean>;
}

export interface Databases {
  candles: SnapshotSource;
  optionsHistory: SnapshotSource;
}

const isMissing = (err: unknown): boolean => (err as NodeJS.ErrnoException).code === 'ENOENT';

/** Every file of the data folder a backup holds, as `/` separated paths relative to it. Symlinks are not followed. */
export async function listFiles(dir: string, rel = ''): Promise<string[]> {
  let entries;
  try {
    entries = await readdir(path.join(dir, rel), { withFileTypes: true });
  } catch (err) {
    if (isMissing(err)) return [];
    throw err;
  }
  const out: string[] = [];
  for (const entry of entries.sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const name = rel ? `${rel}/${entry.name}` : entry.name;
    if (!rel && (isReserved(entry.name) || SIDECARS.has(entry.name) || entry.name === MANIFEST_NAME)) continue;
    if (ATOMIC_TEMP.test(entry.name)) continue;
    if (entry.isDirectory()) out.push(...(await listFiles(dir, name)));
    else if (entry.isFile()) out.push(name);
  }
  return out;
}

const sizeOf = async (file: string): Promise<number> => (await stat(file).catch(() => null))?.size ?? 0;

/** How many files a backup would hold and their size on disk (a database's write-ahead log included). */
export async function measure(dir: string): Promise<{ files: number; bytes: number }> {
  const files = await listFiles(dir);
  let bytes = 0;
  for (const name of files) bytes += await sizeOf(path.join(dir, name));
  for (const name of SQLITE_FILES) if (files.includes(name)) bytes += await sizeOf(path.join(dir, `${name}-wal`));
  return { files: files.length, bytes };
}

export interface PreparedBackup {
  manifest: BackupManifest;
  /** The uncompressed tar. */
  tar: AsyncGenerator<Buffer>;
  /** Removes the temp folder. Call it once the tar has been read or given up. */
  cleanup(): Promise<void>;
}

/** Makes a new folder `<prefix><ms>` in `dir`, creating `dir` when it is missing. */
export async function makeStampedDir(dir: string, prefix: string, now: number): Promise<string> {
  await mkdir(dir, { recursive: true });
  for (let ms = now; ; ms++) {
    const made = path.join(dir, `${prefix}${ms}`);
    try {
      await mkdir(made);
      return made;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
    }
  }
}

/**
 * Pins the files to archive in a temp folder, so the manifest's counts are those of the archive: the open databases as
 * snapshots, every other file as a hard link (the server replaces files, it never changes them in place), or a copy
 * where the file system has no hard links.
 */
export async function prepareBackup(opts: { dir: string; version: string; databases: Databases; now: number }): Promise<PreparedBackup> {
  const { dir, version, databases, now } = opts;
  const staging = await makeStampedDir(dir, BACKUP_TMP_PREFIX, now);
  const cleanup = () => rm(staging, { recursive: true, force: true });
  try {
    const names = new Set(await listFiles(dir));
    const stores: Array<[string, SnapshotSource]> = [
      [CANDLES_FILE, databases.candles],
      [OPTIONS_FILE, databases.optionsHistory],
    ];
    const staged: string[] = [];
    for (const [name, store] of stores) {
      if (!(await store.snapshot(path.join(staging, name)))) continue;
      names.delete(name);
      staged.push(name);
    }
    for (const name of names) {
      const from = path.join(dir, name);
      const to = path.join(staging, name);
      await mkdir(path.dirname(to), { recursive: true });
      try {
        await link(from, to).catch((err) => {
          if (isMissing(err)) throw err;
          return copyFile(from, to);
        });
      } catch (err) {
        if (isMissing(err)) continue; // removed since it was listed
        throw err;
      }
      staged.push(name);
    }
    staged.sort();
    const files: Array<{ name: string; size: number; mtime: number }> = [];
    for (const name of staged) {
      const st = await stat(path.join(staging, name));
      files.push({ name, size: st.size, mtime: st.mtimeMs / 1000 });
    }
    const manifest: BackupManifest = {
      format: FORMAT,
      app: 'vost',
      version,
      created: new Date(now).toISOString(),
      files: files.length,
      bytes: files.reduce((n, f) => n + f.size, 0),
    };
    return { manifest, tar: packTar(sources(staging, manifest, files)), cleanup };
  } catch (err) {
    await cleanup();
    throw err;
  }
}

async function* contents(file: string, size: number): AsyncGenerator<Buffer> {
  const handle = await open(file, 'r');
  try {
    if (size > 0) yield* handle.createReadStream({ start: 0, end: size - 1, autoClose: false });
  } finally {
    await handle.close();
  }
}

function* sources(staging: string, manifest: BackupManifest, files: Array<{ name: string; size: number; mtime: number }>): Generator<TarSource> {
  const json = Buffer.from(JSON.stringify(manifest));
  yield { name: MANIFEST_NAME, size: json.length, mtime: Date.parse(manifest.created) / 1000, body: [json] };
  for (const f of files) yield { ...f, body: contents(path.join(staging, f.name), f.size) };
}

/* --------------------------------- restore -------------------------------- */

/** An upload the server will not take; `status` is the HTTP status of the answer. */
export class Refusal extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const NOT_A_BACKUP = 'Not a Vost backup';

export function parseManifest(json: string): BackupManifest | null {
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    return null;
  }
  if (typeof value !== 'object' || value === null) return null;
  const m = value as Record<string, unknown>;
  const count = (v: unknown) => typeof v === 'number' && Number.isInteger(v) && v >= 0;
  if (m.app !== 'vost' || !count(m.format) || m.format === 0) return null;
  if (typeof m.version !== 'string' || typeof m.created !== 'string' || !count(m.files) || !count(m.bytes)) return null;
  return m as unknown as BackupManifest;
}

/** The entry's path inside the data folder as parts, or a refusal. */
function safeParts(name: string): string[] {
  const bad = (why: string) => new Refusal(400, `The backup holds ${why}: ${JSON.stringify(name)}`);
  if (name.includes('\0')) throw bad('a name with a NUL');
  if (name.startsWith('/')) throw bad('an absolute path');
  const parts = name.split('/').filter((p) => p !== '' && p !== '.');
  if (parts.includes('..')) throw bad('a path with ..');
  if (parts.length && (isReserved(parts[0]) || (parts.length === 1 && parts[0] === MANIFEST_NAME))) throw bad('a reserved name');
  return parts;
}

/** Writes a new file and makes it durable; a name already written is an error. */
async function writeNew(file: string, body: AsyncIterable<Buffer> | Iterable<Buffer>): Promise<void> {
  const handle = await open(file, 'wx', 0o600);
  try {
    for await (const chunk of body) await handle.writeFile(chunk);
    await handle.sync();
  } finally {
    await handle.close();
  }
}

async function readManifest(entry: TarEntry): Promise<{ manifest: BackupManifest; json: Buffer }> {
  if (entry.name !== MANIFEST_NAME || entry.type !== 'file' || entry.size > MAX_MANIFEST_BYTES) throw new Refusal(400, NOT_A_BACKUP);
  const parts: Buffer[] = [];
  for await (const part of entry.body) parts.push(part);
  const json = Buffer.concat(parts);
  const manifest = parseManifest(json.toString('utf8'));
  if (!manifest) throw new Refusal(400, NOT_A_BACKUP);
  if (manifest.format > FORMAT) throw new Refusal(400, `This backup was made by a newer Vost (${manifest.version}): update Vost, then restore it`);
  return { manifest, json };
}

async function checkDatabase(dir: string, name: string, extracted: ReadonlySet<string>): Promise<void> {
  const file = path.join(dir, name);
  const result = await quickCheck(file);
  // Reading a write-ahead-log database leaves these behind; they are not part of the backup.
  for (const sidecar of [`${name}-wal`, `${name}-shm`]) if (!extracted.has(sidecar)) await rm(path.join(dir, sidecar), { force: true });
  if (!result) return;
  // SQLITE_READONLY, SQLITE_IOERR, SQLITE_FULL, SQLITE_CANTOPEN: the folder, not the backup.
  if ([8, 10, 13, 14].includes((result.errcode ?? 0) & 0xff)) throw new Refusal(503, `The backup could not be checked (${result.message}). Check VOST_DATA_DIR.`);
  throw new Refusal(400, `${name} in the backup is damaged (${result.message})`);
}

/**
 * Writes an uploaded tar into the empty folder `dir`, the manifest included, checking every entry. Throws a `Refusal`
 * for an upload that is not a sound backup; a failure to write is thrown as it is.
 */
export async function extractBackup(tar: AsyncIterable<Buffer>, dir: string): Promise<BackupManifest> {
  let manifest: BackupManifest | null = null;
  const extracted = new Set<string>();
  try {
    for await (const entry of readTar(tar)) {
      if (!manifest) {
        const first = await readManifest(entry);
        manifest = first.manifest;
        await writeNew(path.join(dir, MANIFEST_NAME), [first.json]);
        continue;
      }
      const parts = safeParts(entry.name);
      if (parts.length === 0) continue;
      const target = path.join(dir, ...parts);
      try {
        if (entry.type === 'directory') await mkdir(target, { recursive: true });
        else {
          await mkdir(path.dirname(target), { recursive: true });
          await writeNew(target, entry.body);
          extracted.add(parts.join('/'));
        }
      } catch (err) {
        // The archive names a file twice, names a file as a folder, or names something no file system takes.
        if (['EEXIST', 'ENOTDIR', 'EISDIR', 'ENAMETOOLONG'].includes((err as NodeJS.ErrnoException).code ?? '')) {
          throw new Refusal(400, `The backup holds a name twice or one that cannot be written: ${JSON.stringify(entry.name)}`);
        }
        throw err;
      }
    }
  } catch (err) {
    // A stream that is not gzip, or not tar, before the manifest was read is simply some other file.
    const code = (err as NodeJS.ErrnoException).code ?? '';
    if (err instanceof TarError || code.startsWith('Z_')) throw new Refusal(400, manifest ? `The backup is damaged: ${(err as Error).message}` : `${NOT_A_BACKUP} (${(err as Error).message})`);
    throw err;
  }
  if (!manifest) throw new Refusal(400, NOT_A_BACKUP);
  for (const name of SQLITE_FILES) if (extracted.has(name)) await checkDatabase(dir, name, extracted);
  return manifest;
}

/** The manifest of the backup extracted into `dir`, or null when there is none. */
export async function manifestIn(dir: string): Promise<BackupManifest | null> {
  const json = await readFile(path.join(dir, MANIFEST_NAME), 'utf8').catch(() => null);
  return json === null ? null : parseManifest(json);
}
