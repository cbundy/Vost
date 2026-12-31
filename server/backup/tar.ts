/**
 * A small streaming tar writer and reader (POSIX ustar with pax extended headers), for the backup archive. The writer
 * makes regular files only; the reader accepts regular files and directories only. Neither holds a file in memory.
 */
const BLOCK = 512;
/** The largest size the ustar size field holds (11 octal digits). */
const MAX_USTAR_SIZE = 8 ** 11 - 1;
const MAX_PAX_BYTES = 1024 * 1024;

export class TarError extends Error {}

export interface TarSource {
  /** Path inside the archive, `/` separated. */
  name: string;
  size: number;
  /** Unix seconds. */
  mtime?: number;
  /** Exactly `size` bytes. */
  body: AsyncIterable<Buffer> | Iterable<Buffer>;
}

export interface TarEntry {
  name: string;
  type: 'file' | 'directory';
  size: number;
  /** The file's bytes. Read it before asking for the next entry; what is left unread is skipped. */
  body: AsyncIterable<Buffer>;
}

const padding = (size: number): number => (BLOCK - (size % BLOCK)) % BLOCK;

const octal = (value: number, length: number): string => `${value.toString(8).padStart(length - 1, '0')}\0`;

/** The checksum of a header block, its own field counted as spaces. */
function checksum(block: Buffer): number {
  let sum = 0;
  for (let i = 0; i < BLOCK; i++) sum += i >= 148 && i < 156 ? 32 : block[i];
  return sum;
}

function ustarBlock(name: Buffer, size: number, mtime: number, type: string): Buffer {
  const block = Buffer.alloc(BLOCK);
  name.copy(block, 0, 0, 100);
  block.write(octal(0o600, 8), 100);
  block.write(octal(0, 8), 108);
  block.write(octal(0, 8), 116);
  block.write(octal(size, 12), 124);
  block.write(octal(Math.max(0, Math.floor(mtime)), 12), 136);
  block.write(type, 156);
  block.write('ustar\x0000', 257);
  block.write(`${checksum(block).toString(8).padStart(6, '0')}\0 `, 148);
  return block;
}

/** A pax record: `<length> <key>=<value>\n`, the length counting itself. */
function paxRecord(key: string, value: string): Buffer {
  const rest = Buffer.byteLength(` ${key}=${value}\n`);
  let length = rest + String(rest).length;
  length = rest + String(length).length;
  return Buffer.from(`${length} ${key}=${value}\n`);
}

/** The header blocks of a regular file, with a pax header first when the name or the size does not fit ustar. */
export function fileHeader(name: string, size: number, mtime = 0): Buffer {
  const bytes = Buffer.from(name);
  const records: Buffer[] = [];
  if (bytes.length > 100) records.push(paxRecord('path', name));
  if (size > MAX_USTAR_SIZE) records.push(paxRecord('size', String(size)));
  const header = ustarBlock(bytes, size > MAX_USTAR_SIZE ? 0 : size, mtime, '0');
  if (records.length === 0) return header;
  const pax = Buffer.concat(records);
  return Buffer.concat([ustarBlock(Buffer.from('PaxHeader'), pax.length, mtime, 'x'), pax, Buffer.alloc(padding(pax.length)), header]);
}

/** The archive of the files, as a stream of chunks. Throws when a body does not have the size it was announced with. */
export async function* packTar(files: AsyncIterable<TarSource> | Iterable<TarSource>): AsyncGenerator<Buffer> {
  for await (const file of files) {
    yield fileHeader(file.name, file.size, file.mtime);
    let written = 0;
    for await (const chunk of file.body) {
      written += chunk.length;
      if (written > file.size) break;
      yield chunk;
    }
    if (written !== file.size) throw new TarError(`${file.name} changed size while it was archived`);
    if (padding(file.size)) yield Buffer.alloc(padding(file.size));
  }
  yield Buffer.alloc(2 * BLOCK); // end of archive
}

/** Reads exact byte counts from a stream of chunks of any size. */
class ChunkReader {
  private chunk: Buffer = Buffer.alloc(0);
  private readonly iterator: AsyncIterator<Buffer>;

  constructor(source: AsyncIterable<Buffer>) {
    this.iterator = source[Symbol.asyncIterator]();
  }

  /** At most `max` bytes, or null at the end of the stream. */
  async some(max: number): Promise<Buffer | null> {
    while (this.chunk.length === 0) {
      const next = await this.iterator.next();
      if (next.done) return null;
      this.chunk = next.value;
    }
    const out = this.chunk.subarray(0, max);
    this.chunk = this.chunk.subarray(out.length);
    return out;
  }

  /** Exactly `length` bytes; a stream that ends first is an error. */
  async take(length: number): Promise<Buffer> {
    const parts: Buffer[] = [];
    for (let left = length; left > 0; ) {
      const part = await this.some(left);
      if (!part) throw new TarError('the archive is cut short');
      parts.push(part);
      left -= part.length;
    }
    return parts.length === 1 ? parts[0] : Buffer.concat(parts);
  }
}

const text = (field: Buffer): string => {
  const end = field.indexOf(0);
  return field.toString('utf8', 0, end === -1 ? field.length : end);
};

function number(field: Buffer): number {
  const digits = text(field).trim();
  if (!/^[0-7]*$/.test(digits)) throw new TarError('bad number in a header');
  return digits ? Number.parseInt(digits, 8) : 0;
}

function paxRecords(data: Buffer): Map<string, string> {
  const out = new Map<string, string>();
  for (let at = 0; at < data.length; ) {
    const space = data.indexOf(32, at);
    const length = Number(data.toString('latin1', at, space));
    if (space === -1 || !Number.isInteger(length) || length <= space - at + 1 || at + length > data.length) throw new TarError('bad pax header');
    const record = data.toString('utf8', space + 1, at + length - 1);
    const eq = record.indexOf('=');
    if (eq === -1) throw new TarError('bad pax header');
    out.set(record.slice(0, eq), record.slice(eq + 1));
    at += length;
  }
  return out;
}

/** The entries of an archive. The source is read to its end, so a compressed source gets to check its trailer. */
export async function* readTar(source: AsyncIterable<Buffer>): AsyncGenerator<TarEntry> {
  const reader = new ChunkReader(source);
  let pax: Map<string, string> | null = null;
  for (;;) {
    const block = await reader.take(BLOCK);
    if (block.every((b) => b === 0)) {
      if (!(await reader.take(BLOCK)).every((b) => b === 0)) throw new TarError('bad end of the archive');
      while (await reader.some(64 * 1024)) {
        /* the padding of the last record */
      }
      return;
    }
    if (number(block.subarray(148, 156)) !== checksum(block)) throw new TarError('bad header checksum');
    const type = String.fromCharCode(block[156]);
    let size = number(block.subarray(124, 136));
    if (type === 'x') {
      if (size > MAX_PAX_BYTES) throw new TarError('pax header too large');
      pax = paxRecords(await reader.take(size));
      await reader.take(padding(size));
      continue;
    }
    const prefix = block.toString('latin1', 257, 263) === 'ustar\0' ? text(block.subarray(345, 500)) : '';
    const short = text(block.subarray(0, 100));
    const name = pax?.get('path') ?? (prefix ? `${prefix}/${short}` : short);
    const paxSize = pax?.get('size');
    if (paxSize !== undefined) {
      size = Number(paxSize);
      if (!Number.isSafeInteger(size) || size < 0) throw new TarError('bad pax size');
    }
    pax = null;
    if (type !== '0' && type !== '\0' && type !== '5') throw new TarError(`${name} is not a regular file or folder`);
    let left = size;
    const body = async function* (): AsyncGenerator<Buffer> {
      while (left > 0) {
        const part = await reader.some(left);
        if (!part) throw new TarError('the archive is cut short');
        left -= part.length;
        yield part;
      }
    };
    yield {
      name,
      type: type === '5' ? 'directory' : 'file',
      size,
      body: { [Symbol.asyncIterator]: body },
    };
    for await (const _ of body()) {
      /* skip what the caller left */
    }
    await reader.take(padding(size));
  }
}
