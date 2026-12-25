/**
 * Server-sent events read from a fetch body: `EventSource` only does GET, and the assistant posts. `event:` and
 * `data:` lines make an event, a blank line ends it, comments (`: ping`) and other fields are ignored, however the
 * bytes are cut into chunks.
 */
export type SseHandler = (event: string, data: string) => void;

export function createSseParser(onEvent: SseHandler): { push(chunk: Uint8Array): void } {
  const decoder = new TextDecoder();
  let buffer = '';
  let event = '';
  let data: string[] = [];

  const line = (text: string): void => {
    if (text === '') {
      if (data.length) onEvent(event || 'message', data.join('\n'));
      event = '';
      data = [];
      return;
    }
    const colon = text.indexOf(':');
    if (colon === 0) return;
    const field = colon < 0 ? text : text.slice(0, colon);
    const value = colon < 0 ? '' : text.slice(colon + 1).replace(/^ /, '');
    if (field === 'event') event = value;
    else if (field === 'data') data.push(value);
  };

  return {
    push(chunk) {
      const lines = (buffer + decoder.decode(chunk, { stream: true })).split('\n');
      buffer = lines.pop()!;
      for (const l of lines) line(l.endsWith('\r') ? l.slice(0, -1) : l);
    },
  };
}

/** Hands every event of `body` to `onEvent` until the stream ends or `onEvent` answers false. */
export async function readSse(body: ReadableStream<Uint8Array>, onEvent: (event: string, data: string) => boolean): Promise<void> {
  const reader = body.getReader();
  let more = true;
  const parser = createSseParser((event, data) => {
    if (more) more = onEvent(event, data);
  });
  try {
    while (more) {
      const { done, value } = await reader.read();
      if (done) break;
      parser.push(value);
    }
  } finally {
    void reader.cancel().catch(() => undefined);
  }
}
