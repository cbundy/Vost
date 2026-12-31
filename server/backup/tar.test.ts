import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';
import { fileHeader, packTar, readTar, TarError, type TarSource } from './tar.ts';

const run = promisify(execFile);
const LONG = `${'deep/'.repeat(30)}name-é.json`;
const file = (name: string, text: string): TarSource => ({ name, size: Buffer.byteLength(text), mtime: 1_700_000_000, body: [Buffer.from(text)] });
const SOURCES = (): TarSource[] => [file('a.txt', 'hello'), file(LONG, 'x'.repeat(1500)), file('empty', ''), file('settings/b.json', '{}')];

async function pack(files: TarSource[]): Promise<Buffer> {
  const parts: Buffer[] = [];
  for await (const part of packTar(files)) parts.push(part);
  return Buffer.concat(parts);
}

/** The archive read in chunks of `step` bytes. */
async function read(archive: Buffer, step = 7): Promise<Array<[string, string, string]>> {
  async function* chunks() {
    for (let at = 0; at < archive.length; at += step) yield archive.subarray(at, at + step);
  }
  const out: Array<[string, string, string]> = [];
  for await (const entry of readTar(chunks())) {
    const parts: Buffer[] = [];
    for await (const part of entry.body) parts.push(part);
    out.push([entry.name, entry.type, Buffer.concat(parts).toString()]);
  }
  return out;
}

/** A header of another type, its checksum made right. */
function typed(name: string, type: string): Buffer {
  const header = Buffer.from(fileHeader(name, 0));
  header.write(type, 156);
  header.fill(' ', 148, 156);
  const sum = header.reduce((n, b) => n + b, 0);
  header.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148);
  return header;
}
const END = Buffer.alloc(1024);

describe('tar', () => {
  it('reads back what it packed, whatever the chunk size', async () => {
    const archive = await pack(SOURCES());
    const expected = [
      ['a.txt', 'file', 'hello'],
      [LONG, 'file', 'x'.repeat(1500)],
      ['empty', 'file', ''],
      ['settings/b.json', 'file', '{}'],
    ];
    for (const step of [1, 511, 512, 100_000]) expect(await read(archive, step)).toEqual(expected);
    expect(archive.length % 512).toBe(0);
  });

  it('skips what the caller did not read', async () => {
    const archive = await pack(SOURCES());
    async function* all() {
      yield archive;
    }
    const names: string[] = [];
    for await (const entry of readTar(all())) names.push(entry.name);
    expect(names).toEqual(['a.txt', LONG, 'empty', 'settings/b.json']);
  });

  it('is read by the system tar, long names included', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'vost-tar-'));
    try {
      await writeFile(path.join(dir, 'a.tar'), await pack(SOURCES()));
      await run('tar', ['-xf', 'a.tar'], { cwd: dir });
      expect(await readFile(path.join(dir, LONG), 'utf8')).toBe('x'.repeat(1500));
      expect(await readFile(path.join(dir, 'a.txt'), 'utf8')).toBe('hello');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('accepts a folder entry', async () => {
    expect(await read(Buffer.concat([typed('images/', '5'), END]))).toEqual([['images/', 'directory', '']]);
  });

  it('writes a size of 8 GiB or more in a pax header, and reads a pax size', async () => {
    const size = 9 * 1024 ** 3;
    const header = fileHeader('big.sqlite', size);
    expect(header.toString('latin1')).toContain(`size=${size}\n`);
    async function* all() {
      yield header;
    }
    for await (const entry of readTar(all())) {
      expect([entry.name, entry.size]).toEqual(['big.sqlite', size]);
      break;
    }
  });

  it('refuses a truncated stream and a bad checksum', async () => {
    const archive = await pack(SOURCES());
    await expect(read(archive.subarray(0, 700))).rejects.toThrow(TarError);
    await expect(read(archive.subarray(0, archive.length - 1024))).rejects.toThrow('cut short');
    const broken = Buffer.from(archive);
    broken[0] ^= 1;
    await expect(read(broken)).rejects.toThrow('checksum');
  });

  it.each([
    ['a symlink', '2'],
    ['a hard link', '1'],
    ['a character device', '3'],
    ['a block device', '4'],
    ['a FIFO', '6'],
  ])('refuses %s', async (_what, type) => {
    await expect(read(Buffer.concat([typed('x', type), END]))).rejects.toThrow('not a regular file');
  });

  it('refuses a body that is not the announced size', async () => {
    await expect(pack([{ name: 'a', size: 3, body: [Buffer.from('ab')] }])).rejects.toThrow('changed size');
    await expect(pack([{ name: 'a', size: 1, body: [Buffer.from('ab')] }])).rejects.toThrow('changed size');
  });
});
