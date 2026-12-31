/** The whole journey on the real server: download, restore, restart. */
import { spawn, type ChildProcess } from 'node:child_process';
import { rm } from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { openCandleStore } from '../candles/store.ts';
import { CANDLE, SERIES, tempDir } from './testData.ts';

const SERVER = path.resolve(import.meta.dirname, '..', 'index.mjs');
const running = new Set<ChildProcess>();
const dirs: string[] = [];

async function stop(child: ChildProcess): Promise<void> {
  if (child.exitCode === null && child.signalCode === null) {
    const exited = new Promise((resolve) => child.once('exit', resolve));
    child.kill('SIGTERM');
    await exited;
  }
  running.delete(child);
}

afterEach(async () => {
  for (const child of [...running]) await stop(child);
  for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true });
});

const freePort = (): Promise<number> =>
  new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address() as net.AddressInfo;
      srv.close(() => resolve(port));
    });
  });

async function start(dir: string) {
  const port = await freePort();
  const child = spawn(process.execPath, [SERVER], {
    env: { PATH: process.env.PATH, PORT: String(port), HOST: '127.0.0.1', VOST_DATA_DIR: dir, VOST_STATUS_INTERVAL: '0', VOST_RECORD: 'off', VOST_OPTIONS_RECORD: 'off' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  running.add(child);
  let output = '';
  child.stdout!.on('data', (d) => (output += d));
  child.stderr!.on('data', (d) => (output += d));
  const base = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 20_000;
  for (;;) {
    if (child.exitCode !== null || Date.now() > deadline) throw new Error(`the server did not start:\n${output}`);
    if ((await fetch(`${base}/api/health`).catch(() => null))?.ok) break;
    await new Promise((r) => setTimeout(r, 100));
  }
  return { base, output: () => output, stop: () => stop(child) };
}

const put = (base: string, value: string) => fetch(`${base}/api/settings/note`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(value) });
const note = async (base: string) => (await fetch(`${base}/api/settings/note`)).json();
const candleRows = async (base: string) => ((await (await fetch(`${base}/api/status`)).json()) as { candles: { rows: number } }).candles.rows;

describe('a restore on the running server', () => {
  it('takes effect at the next start, and only then', { timeout: 60_000 }, async () => {
    const source = await tempDir('restart-source');
    const dir = await tempDir('restart-target');
    dirs.push(source, dir);
    const seeded = await openCandleStore({ dir: source });
    seeded.upsert(SERIES, [CANDLE]);
    seeded.close();

    const from = await start(source);
    await put(from.base, 'as backed up');
    const archive = await (await fetch(`${from.base}/api/backup`)).arrayBuffer();
    await from.stop();

    const first = await start(dir);
    await put(first.base, 'of this server');
    const stored = await fetch(`${first.base}/api/backup/restore`, { method: 'POST', headers: { 'content-type': 'application/gzip' }, body: archive });
    expect(stored.status).toBe(202);
    expect(await note(first.base)).toBe('of this server');
    expect(await candleRows(first.base)).toBe(0);
    await first.stop();

    const second = await start(dir);
    expect(await note(second.base)).toBe('as backed up');
    // The database the server has open is the restored one: it was swapped in before the store opened.
    expect(await candleRows(second.base)).toBe(1);
    expect(second.output()).toContain('[backup] restored the backup of ');
    expect(((await (await fetch(`${second.base}/api/backup/status`)).json()) as { pending: unknown }).pending).toBeNull();
  });
});
