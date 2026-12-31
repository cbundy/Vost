/**
 * `/api/backup`: the whole data folder as one archive, and a restore from one. Same-origin only: no CORS header on any
 * reply, and a write must come from the Vost page itself. A restore only waits in the data folder; the next start puts
 * it in place (`applyPending.ts`).
 *
 *   GET    /api/backup          the archive (tar, gzip)
 *   GET    /api/backup/status   { files, bytes, pending }
 *   POST   /api/backup/restore  an archive as the body (202), stored to be restored at the next start
 *   DELETE /api/backup/restore  drop the waiting restore (204, or 404)
 */
import { rename, rm } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import zlib from 'node:zlib';
import type { BackupStatus } from '../../shared/backup.ts';
import type { ApiError } from '../../shared/market.ts';
import { crossSiteReason } from '../alerts/route.ts';
import { canWrite } from '../fsutil.ts';
import { extractBackup, makeStampedDir, manifestIn, measure, prepareBackup, Refusal, type Databases } from './archive.ts';
import { syncDir } from './fsync.ts';
import { PENDING_DIR, UPLOAD_PREFIX } from './names.ts';

const BASE = '/api/backup';
const STATUS = `${BASE}/status`;
const RESTORE = `${BASE}/restore`;
const UPLOAD_TYPES = /^application\/(gzip|x-gzip|octet-stream)\s*(;|$)/i;
/** An upload that sends nothing for this long is given up, so it cannot hold the restore for ever. */
const UPLOAD_IDLE_MS = 10 * 60 * 1000;
/** The whole upload of a large backup over a slow link; Node's default of 5 minutes would cut it off. */
export const UPLOAD_REQUEST_TIMEOUT_MS = 24 * 60 * 60 * 1000;

export const NOT_WRITABLE = 'The data folder is not writable. Check VOST_DATA_DIR.';
export const writeFailed = (reason: string): string => `The data folder could not be written (${reason}). Check VOST_DATA_DIR.`;

export const isBackupPath = (pathname: string): boolean => pathname === BASE || pathname.startsWith(`${BASE}/`);

export interface BackupDeps {
  dir: string;
  /** The server version, put in the archive's manifest and file name. */
  version: string;
  databases: Databases;
  log: (line: string) => void;
  now?: () => number;
  uploadIdleMs?: number;
  /** Set while an upload is being stored: one at a time. */
  restoring?: boolean;
}

function reply(res: ServerResponse, status: number, body?: unknown): void {
  if (res.destroyed) return;
  if (body === undefined) {
    res.writeHead(status, { 'cache-control': 'no-store' });
    res.end();
    return;
  }
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}

/** `vost-backup-<version>-<yyyymmdd-hhmmss>.tar.gz`, in UTC. */
export function archiveName(version: string, created: string): string {
  const stamp = created.slice(0, 19).replace(/[-:]/g, '').replace('T', '-');
  return `vost-backup-${version.replace(/[^\w.+-]/g, '_')}-${stamp}.tar.gz`;
}

async function download(res: ServerResponse, deps: BackupDeps): Promise<void> {
  const { dir, version, databases, log } = deps;
  if (!(await canWrite(dir))) {
    log(`[backup] 503 GET ${BASE}: ${NOT_WRITABLE}`);
    return reply(res, 503, { error: NOT_WRITABLE } satisfies ApiError);
  }
  let backup;
  try {
    backup = await prepareBackup({ dir, version, databases, now: (deps.now ?? Date.now)() });
  } catch (err) {
    const reason = writeFailed((err as Error).message);
    log(`[backup] 503 GET ${BASE}: ${reason}`);
    return reply(res, 503, { error: reason } satisfies ApiError);
  }
  try {
    res.writeHead(200, {
      'content-type': 'application/gzip',
      'content-disposition': `attachment; filename="${archiveName(version, backup.manifest.created)}"`,
      'cache-control': 'no-store',
    });
    await pipeline(Readable.from(backup.tar, { objectMode: false }), zlib.createGzip(), res);
  } catch (err) {
    // The reply is destroyed with it, so the browser sees a failed download, never a short file that looks whole.
    log(`[backup] download stopped: ${(err as Error).message}`);
  } finally {
    await backup.cleanup().catch((err) => log(`[backup] cannot remove the temp folder: ${(err as Error).message}`));
  }
}

/** Puts the extracted upload in the place of an earlier waiting restore. */
async function keepPending(dir: string, upload: string, now: number): Promise<void> {
  const pending = path.join(dir, PENDING_DIR);
  await discardPending(dir, now);
  await rename(upload, pending);
  await syncDir(dir);
}

/** Removes the waiting restore, in one step as far as a start can see; false when there is none. */
async function discardPending(dir: string, now: number): Promise<boolean> {
  const gone = path.join(dir, `${UPLOAD_PREFIX}old-${now}`);
  try {
    await rename(path.join(dir, PENDING_DIR), gone);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return false;
    throw err;
  }
  await rm(gone, { recursive: true, force: true });
  return true;
}

async function upload(req: IncomingMessage, res: ServerResponse, deps: BackupDeps, refuse: (status: number, reason: string) => void): Promise<void> {
  const { dir, log } = deps;
  const why = crossSiteReason(req);
  if (why) return refuse(403, `A restore is only accepted from the Vost page itself (${why})`);
  if (!UPLOAD_TYPES.test(req.headers['content-type'] ?? '')) return refuse(415, 'Send content-type: application/gzip');
  if (deps.restoring) return refuse(409, 'Another restore is being uploaded');
  deps.restoring = true;
  let folder: string | null = null;
  const gunzip = zlib.createGunzip();
  gunzip.on('error', () => undefined); // reported by whoever is reading it
  const interrupted = () => {
    if (!req.complete) gunzip.destroy(new Error('the upload was interrupted'));
  };
  try {
    if (!(await canWrite(dir))) return refuse(503, NOT_WRITABLE);
    const now = (deps.now ?? Date.now)();
    folder = await makeStampedDir(dir, UPLOAD_PREFIX, now);
    // Only while the body is still coming: checking a large database afterwards takes its time.
    req.setTimeout(deps.uploadIdleMs ?? UPLOAD_IDLE_MS, () => {
      if (!req.complete) req.destroy();
    });
    req.once('close', interrupted);
    req.once('error', interrupted);
    if (req.destroyed) interrupted();
    req.pipe(gunzip);
    const manifest = await extractBackup(gunzip, folder);
    await keepPending(dir, folder, now);
    folder = null;
    log(`[backup] restore waiting for restart: backup of ${manifest.created} (Vost ${manifest.version}), ${manifest.files} files`);
    reply(res, 202, { pending: manifest, restartNeeded: true });
  } catch (err) {
    // Removed before the answer, so a client told "refused" finds nothing left.
    if (folder) await rm(folder, { recursive: true, force: true }).catch((e) => log(`[backup] cannot remove ${path.basename(folder!)}: ${(e as Error).message}`));
    folder = null;
    if (err instanceof Refusal) refuse(err.status, err.message);
    else if (req.destroyed && !req.complete) log('[backup] restore upload interrupted');
    else refuse(503, writeFailed((err as Error).message));
  } finally {
    req.off('close', interrupted);
    req.setTimeout(0);
    deps.restoring = false;
    if (folder) await rm(folder, { recursive: true, force: true }).catch(() => undefined);
  }
}

export async function handleBackup(req: IncomingMessage, res: ServerResponse, url: URL, deps: BackupDeps): Promise<void> {
  const method = req.method ?? 'GET';
  const { dir, log } = deps;
  const refuse = (status: number, reason: string): void => {
    if (method !== 'GET') log(`[backup] ${status} ${method} ${url.pathname}: ${reason}`);
    // What is left of a refused body is read and dropped, so the answer reaches the client.
    req.unpipe();
    req.resume();
    reply(res, status, { error: reason } satisfies ApiError);
  };
  const methodNotAllowed = (allowed: string[]): void => {
    res.setHeader('allow', allowed.join(', '));
    refuse(405, `Use ${allowed.join(' or ')}`);
  };

  try {
    if (url.pathname === BASE) {
      if (method !== 'GET') return methodNotAllowed(['GET']);
      return await download(res, deps);
    }
    if (url.pathname === STATUS) {
      if (method !== 'GET') return methodNotAllowed(['GET']);
      const pending = await manifestIn(path.join(dir, PENDING_DIR));
      return reply(res, 200, { ...(await measure(dir)), pending } satisfies BackupStatus);
    }
    if (url.pathname === RESTORE) {
      if (method === 'POST') return await upload(req, res, deps, refuse);
      if (method !== 'DELETE') return methodNotAllowed(['POST', 'DELETE']);
      const why = crossSiteReason(req);
      if (why) return refuse(403, `A restore is only cancelled from the Vost page itself (${why})`);
      if (!(await discardPending(dir, (deps.now ?? Date.now)()))) return refuse(404, 'No restore is waiting');
      log('[backup] the waiting restore was cancelled');
      return reply(res, 204);
    }
    return refuse(404, 'Not found');
  } catch (err) {
    if (res.headersSent) return void res.destroy();
    refuse(503, writeFailed((err as Error).message));
  }
}
