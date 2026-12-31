import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { chmod, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { promisify } from 'node:util';
import zlib from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAlertStore } from '../alerts/store.ts';
import { openCandleStore } from '../candles/store.ts';
import { createImageStore } from '../images/store.ts';
import { openOptionsHistoryStore } from '../options/historyStore.ts';
import { createDocStore } from '../settings/store.ts';
import { createTradingStore } from '../trading/store.ts';
import { newState } from '../trading/model.ts';
import { applyPendingRestore } from './applyPending.ts';
import type { Databases } from './archive.ts';
import { handleBackup, isBackupPath, type BackupDeps } from './route.ts';
import { fileHeader } from './tar.ts';
import { CANDLE, OPTIONS_ROW, SERIES, bytesOf, manifest, openDatabases, tarOf, tempDir, write } from './testData.ts';

const off = { snapshot: async () => false };
const OFF: Databases = { candles: off, optionsHistory: off };
const GZIP = { 'content-type': 'application/gzip' };

const cleanups: Array<() => Promise<unknown>> = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});

async function boot(databases: Databases = OFF) {
  const dir = await tempDir('route');
  const logs: string[] = [];
  const deps: BackupDeps = { dir, version: '1.2.3', databases, log: (l) => logs.push(l), now: () => Date.UTC(2026, 0, 2, 3, 4, 5) };
  const server = http.createServer((req, res) => {
    const url = new URL(req.url!, `http://${req.headers.host}`);
    if (isBackupPath(url.pathname)) void handleBackup(req, res, url, deps);
    else res.end('other');
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const port = (server.address() as AddressInfo).port;
  cleanups.push(async () => {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
    await chmod(dir, 0o755).catch(() => undefined);
    await rm(dir, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${port}`;
  const restore = (body: Buffer, headers: Record<string, string> = GZIP) => fetch(`${base}/api/backup/restore`, { method: 'POST', headers, body: new Uint8Array(body) });
  const status = async () => (await fetch(`${base}/api/backup/status`)).json() as Promise<any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  return { dir, deps, logs, port, base, restore, status };
}

const archive = async (files: Array<[string, string | Buffer]>): Promise<Buffer> => zlib.gzipSync(await bytesOf(tarOf(files)));
const good = () => archive([['vost-backup.json', manifest()], ['settings/a.json', '"restored"']]);
const leftovers = async (dir: string) => (await readdir(dir)).filter((n) => n.startsWith('.restore-upload-') || n.startsWith('.backup-tmp-'));

describe('GET /api/backup', () => {
  it('streams a gzip tar as an attachment, with no CORS header', async () => {
    const { dir, base } = await boot();
    await write(dir, 'alerts.json', '{}');
    const res = await fetch(`${base}/api/backup`, { headers: { origin: 'http://elsewhere.example' } });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/gzip');
    expect(res.headers.get('content-disposition')).toBe('attachment; filename="vost-backup-1.2.3-20260102-030405.tar.gz"');
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('access-control-allow-origin')).toBeNull();
    const file = path.join(dir, '..', `${path.basename(dir)}.tar.gz`);
    await writeFile(file, Buffer.from(await res.arrayBuffer()));
    cleanups.push(() => rm(file, { force: true }));
    const { stdout } = await promisify(execFile)('tar', ['-tzf', file]);
    expect(stdout.trim().split('\n')).toEqual(['vost-backup.json', 'alerts.json']);
    await vi.waitFor(async () => expect(await leftovers(dir)).toEqual([]));
  });

  it('removes the temp folder when the client goes away', async () => {
    const { dir, port, logs } = await boot();
    await writeFile(path.join(dir, 'big.json'), Buffer.from(Array.from({ length: 4_000_000 }, () => Math.random() * 256)));
    await new Promise<void>((resolve) => {
      const req = http.get({ port, path: '/api/backup' }, (res) => {
        res.once('data', () => {
          req.destroy();
          resolve();
        });
      });
      req.on('error', () => undefined);
    });
    await vi.waitFor(async () => expect(await leftovers(dir)).toEqual([]));
    await vi.waitFor(() => expect(logs.join()).toContain('download stopped'));
  });
});

describe('GET /api/backup/status', () => {
  it('counts the data and names a waiting restore', async () => {
    const { dir, status, restore } = await boot();
    await write(dir, 'alerts.json', '12345');
    expect(await status()).toEqual({ files: 1, bytes: 5, pending: null });
    await restore(await good());
    expect(await status()).toEqual({ files: 1, bytes: 5, pending: JSON.parse(manifest()) });
  });
});

describe('POST /api/backup/restore', () => {
  it('stores the upload for the next start and changes nothing in use', async () => {
    const { dir, restore, logs } = await boot();
    await write(dir, 'settings/a.json', '"live"');
    const res = await restore(await good());
    expect(res.status).toBe(202);
    expect(await res.json()).toEqual({ pending: JSON.parse(manifest()), restartNeeded: true });
    expect(await readFile(path.join(dir, '.restore-pending/settings/a.json'), 'utf8')).toBe('"restored"');
    expect(await readFile(path.join(dir, 'settings/a.json'), 'utf8')).toBe('"live"');
    expect(logs).toEqual(['[backup] restore waiting for restart: backup of 2026-01-02T03:04:05.000Z (Vost 1.2.3), 1 files']);
    expect(await leftovers(dir)).toEqual([]);
  });

  it('replaces an earlier waiting restore, and accepts the other content types', async () => {
    const { dir, restore } = await boot();
    expect((await restore(await good(), { 'content-type': 'application/x-gzip' })).status).toBe(202);
    const second = await archive([['vost-backup.json', manifest()], ['b.json', '2']]);
    expect((await restore(second, { 'content-type': 'application/octet-stream' })).status).toBe(202);
    expect((await readdir(path.join(dir, '.restore-pending'))).sort()).toEqual(['b.json', 'vost-backup.json']);
    expect(await leftovers(dir)).toEqual([]);
  });

  const symlinkTar = () => {
    const header = Buffer.from(fileHeader('link', 0));
    header.write('2', 156);
    header.fill(' ', 148, 156);
    header.write(`${header.reduce((n, b) => n + b, 0).toString(8).padStart(6, '0')}\0 `, 148);
    return header;
  };
  const withEntry = (name: string, content: string | Buffer = 'x') => archive([['vost-backup.json', manifest()], [name, content]]);

  it.each<[string, () => Promise<Buffer>, RegExp]>([
    ['a file that is not gzip', async () => Buffer.from('just some text, not an archive'), /^Not a Vost backup/],
    ['a gzip that is not a tar', async () => zlib.gzipSync('hello'), /^Not a Vost backup/],
    ['no manifest', () => archive([['settings/a.json', '1']]), /^Not a Vost backup/],
    ['an empty tar', () => archive([]), /^Not a Vost backup/],
    ['another app', () => archive([['vost-backup.json', manifest({ app: 'other' })]]), /^Not a Vost backup/],
    ['a manifest that is not JSON', () => archive([['vost-backup.json', '{']]), /^Not a Vost backup/],
    ['a newer format', () => archive([['vost-backup.json', manifest({ format: 2 })]]), /newer Vost/],
    ['a path with ..', () => withEntry('../x'), /a path with \.\./],
    ['a path with .. inside', () => withEntry('settings/../../x'), /a path with \.\./],
    ['an absolute path', () => withEntry('/etc/x'), /an absolute path/],
    ['a NUL in a name', () => withEntry(`a\0b${'x'.repeat(100)}`), /NUL/],
    ['a reserved name', () => withEntry('.restore-pending/x'), /a reserved name/],
    ['an old-data folder', () => withEntry('.before-restore-1/x'), /a reserved name/],
    ['a second manifest', () => withEntry('vost-backup.json'), /a reserved name/],
    ['a name twice', () => archive([['vost-backup.json', manifest()], ['a', '1'], ['a', '2']]), /twice/],
    ['a file as a folder', () => archive([['vost-backup.json', manifest()], ['a', '1'], ['a/b', '2']]), /twice or one that cannot be written/],
    ['a symlink entry', async () => zlib.gzipSync(Buffer.concat([await bytesOf(tarOf([['vost-backup.json', manifest()]])).then((t) => t.subarray(0, -1024)), symlinkTar(), Buffer.alloc(1024)])), /damaged.*not a regular file/],
    ['a damaged database', () => withEntry('candles.sqlite', 'this is not a database'.repeat(100)), /candles\.sqlite in the backup is damaged/],
    ['a cut gzip stream', async () => (await good()).subarray(0, -12), /damaged/],
    ['a wrong gzip checksum', async () => { const b = await archive([['vost-backup.json', manifest()], ['big.bin', randomBytes(200_000)]]); b[b.length - 8] ^= 1; return b; }, /damaged: incorrect data check/],
  ])('refuses %s with 400 and leaves nothing behind', async (_what, body, message) => {
    const { dir, restore, logs } = await boot();
    const res = await restore(await body());
    const { error } = (await res.json()) as { error: string };
    expect(res.status).toBe(400);
    expect(error).toMatch(message);
    expect(await readdir(dir)).toEqual([]);
    expect(logs).toEqual([`[backup] 400 POST /api/backup/restore: ${error}`]);
  });

  it('refuses a large bad upload with an answer the client gets', async () => {
    const { dir, restore } = await boot();
    const res = await restore(Buffer.alloc(20 * 1024 * 1024, 1));
    expect(res.status).toBe(400);
    expect(await readdir(dir)).toEqual([]);
  });

  it.each<[string, Record<string, string>]>([
    ['another origin', { ...GZIP, origin: 'http://elsewhere.example' }],
    ['Sec-Fetch-Site cross-site', { ...GZIP, 'sec-fetch-site': 'cross-site' }],
  ])('refuses %s with 403', async (_what, headers) => {
    const { dir, port, logs } = await boot();
    // node:http, since fetch does not send these headers as given.
    const status = await new Promise<number>((resolve) => {
      const req = http.request({ port, method: 'POST', path: '/api/backup/restore', headers }, (res) => {
        res.resume();
        resolve(res.statusCode!);
      });
      req.end('x');
    });
    expect(status).toBe(403);
    expect(await readdir(dir)).toEqual([]);
    expect(logs[0]).toMatch(/^\[backup\] 403 POST \/api\/backup\/restore: /);
  });

  it('refuses another content type with 415', async () => {
    const { dir, restore, logs } = await boot();
    expect((await restore(await good(), { 'content-type': 'application/json' })).status).toBe(415);
    expect(await readdir(dir)).toEqual([]);
    expect(logs[0]).toContain('[backup] 415');
  });

  it('refuses a second upload while one runs, and takes the next once it is interrupted', async () => {
    const { dir, port, restore, logs, deps } = await boot();
    const slow = http.request({ port, method: 'POST', path: '/api/backup/restore', headers: GZIP });
    slow.on('error', () => undefined);
    slow.write((await good()).subarray(0, 20));
    await vi.waitFor(async () => expect(await leftovers(dir)).toHaveLength(1));
    const res = await restore(await good());
    expect(res.status).toBe(409);
    expect(logs[0]).toContain('[backup] 409');
    slow.destroy();
    await vi.waitFor(() => expect(deps.restoring).toBe(false));
    expect(await leftovers(dir)).toEqual([]);
    expect(logs).toContain('[backup] restore upload interrupted');
    expect((await restore(await good())).status).toBe(202);
  });

  it('gives up an upload that stops sending', async () => {
    const { dir, port, deps, logs } = await boot();
    deps.uploadIdleMs = 100;
    const stalled = http.request({ port, method: 'POST', path: '/api/backup/restore', headers: GZIP });
    const closed = new Promise<void>((resolve) => stalled.on('close', () => resolve()));
    stalled.on('error', () => undefined);
    stalled.write((await good()).subarray(0, 20));
    await closed;
    await vi.waitFor(() => expect(logs).toContain('[backup] restore upload interrupted'));
    expect(await readdir(dir)).toEqual([]);
    expect(deps.restoring).toBe(false);
  });

  it.skipIf(process.getuid?.() === 0)('answers 503 naming VOST_DATA_DIR when the folder is not writable', async () => {
    const { dir, restore, logs } = await boot();
    await chmod(dir, 0o555);
    const res = await restore(await good());
    expect(res.status).toBe(503);
    expect(((await res.json()) as { error: string }).error).toContain('VOST_DATA_DIR');
    expect(logs[0]).toContain('[backup] 503');
  });
});

describe('DELETE and other methods', () => {
  it('cancels a waiting restore, 404 when there is none', async () => {
    const { dir, base, restore, logs } = await boot();
    const cancel = () => fetch(`${base}/api/backup/restore`, { method: 'DELETE' });
    expect((await cancel()).status).toBe(404);
    await restore(await good());
    expect((await cancel()).status).toBe(204);
    expect(await readdir(dir)).toEqual([]);
    expect(logs[0]).toBe('[backup] 404 DELETE /api/backup/restore: No restore is waiting');
  });

  it.each([
    ['POST', '/api/backup'],
    ['PUT', '/api/backup/status'],
    ['GET', '/api/backup/restore'],
    ['PUT', '/api/backup/restore'],
  ])('answers 405 to %s %s', async (method, pathname) => {
    const { base } = await boot();
    const res = await fetch(`${base}${pathname}`, { method });
    expect(res.status).toBe(405);
    expect(res.headers.get('allow')).toBeTruthy();
    expect(res.headers.get('access-control-allow-origin')).toBeNull();
  });
});

describe('a backup of one server restored on another', () => {
  it('is what the other reads after its restart', async () => {
    const image = 'b'.repeat(64);
    const alert = { id: 'a1', provider: 'binance', symbol: 'BTCUSDT' } as never;
    const paper = newState();
    paper.account.cash = 1234;

    const dirA = await tempDir('a');
    cleanups.push(() => rm(dirA, { recursive: true, force: true }));
    const databasesA = await openDatabases(dirA);
    cleanups.push(async () => {
      databasesA.candles.close();
      databasesA.optionsHistory.close();
    });
    await createDocStore({ dir: path.join(dirA, 'settings') }).put('prefs.v1', { symbol: 'RESTORED' });
    await (await createImageStore({ dir: path.join(dirA, 'images') })).put(image, Buffer.from('picture'), 'image/png', 1, 1, 1);
    await createAlertStore({ dir: dirA }).save([alert]);
    await createTradingStore({ dir: dirA }).save(paper);

    const a = await boot(databasesA);
    a.deps.dir = dirA;
    const download = Buffer.from(await (await fetch(`${a.base}/api/backup`)).arrayBuffer());

    const b = await boot();
    await createDocStore({ dir: path.join(b.dir, 'settings') }).put('prefs.v1', { symbol: 'BEFORE' });
    expect((await b.restore(download)).status).toBe(202);
    await applyPendingRestore(b.dir, () => undefined);

    const candles = await openCandleStore({ dir: b.dir });
    const options = await openOptionsHistoryStore({ dir: b.dir });
    expect(candles.range(SERIES, 0, 10_000)).toEqual([CANDLE]);
    expect(options.range('BTC', 0, 10_000, 300, 10)).toEqual([OPTIONS_ROW]);
    candles.close();
    options.close();
    expect(await createDocStore({ dir: path.join(b.dir, 'settings') }).get('prefs.v1')).toEqual({ symbol: 'RESTORED' });
    const images = await createImageStore({ dir: path.join(b.dir, 'images') });
    expect((await images.read(image))?.toString()).toBe('picture');
    expect(await createAlertStore({ dir: b.dir }).load()).toEqual([alert]);
    expect((await createTradingStore({ dir: b.dir }).load()).account.cash).toBe(1234);
    const before = (await readdir(b.dir)).find((n) => n.startsWith('.before-restore-'))!;
    expect(await createDocStore({ dir: path.join(b.dir, before, 'settings') }).get('prefs.v1')).toEqual({ symbol: 'BEFORE' });
  });
});
