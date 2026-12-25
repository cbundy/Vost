import { describe, expect, it } from 'vitest';
import { createSseParser, readSse } from './sse';

const STREAM = ': ping\n\nevent: text\ndata: {"delta":"héllo"}\n\n: ping\r\n\r\nevent: tool\r\ndata: {"name":"a"}\r\n\r\ndata: one\ndata: two\n\nevent: done\ndata: {}\n\n';
const EVENTS = [
  ['text', '{"delta":"héllo"}'],
  ['tool', '{"name":"a"}'],
  ['message', 'one\ntwo'],
  ['done', '{}'],
];

const parse = (chunks: Uint8Array[]): string[][] => {
  const seen: string[][] = [];
  const parser = createSseParser((event, data) => seen.push([event, data]));
  chunks.forEach((c) => parser.push(c));
  return seen;
};

describe('createSseParser', () => {
  const bytes = new TextEncoder().encode(STREAM);

  it('reads events however the bytes are cut, inside a character or a CRLF too', () => {
    for (let cut = 0; cut <= bytes.length; cut++) expect(parse([bytes.slice(0, cut), bytes.slice(cut)])).toEqual(EVENTS);
    expect(parse([...bytes].map((b) => Uint8Array.of(b)))).toEqual(EVENTS);
  });

  it('holds back an event that no blank line has ended', () => {
    expect(parse([new TextEncoder().encode('event: text\ndata: {}\n')])).toEqual([]);
  });
});

describe('readSse', () => {
  it('stops and cancels the stream when the handler says the turn is over', async () => {
    let cancelled = false;
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(new TextEncoder().encode('event: done\ndata: {}\n\nevent: text\ndata: {}\n\n'));
      },
      cancel() {
        cancelled = true;
      },
    });
    const seen: string[] = [];
    await readSse(body, (event) => {
      seen.push(event);
      return false;
    });
    expect(seen).toEqual(['done']);
    expect(cancelled).toBe(true);
  });
});
