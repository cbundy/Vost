/** Test helpers: a scripted OpenAI-compatible model server as a `fetch`. Not imported by server code. */
import type { FetchFn } from '../providers/upstream.ts';

export interface ModelRequest {
  url: string;
  method: string;
  headers: Record<string, string>;
  body?: { model: string; stream: boolean; messages: Array<Record<string, unknown>>; tools: Array<{ type: string; function: Record<string, unknown> }> };
  signal: AbortSignal;
}

/** One answer of the fake, or what it does instead. It gets the request's signal, as a real fetch would. */
export type Scripted = (request: ModelRequest) => Response | Promise<Response>;

export const chunk = (delta: Record<string, unknown>, finish: string | null = null): string =>
  `data: ${JSON.stringify({ choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;

/** An event stream of the given byte pieces. With `open`, it then stays silent until the request is aborted. */
export function sse(pieces: Array<string | Uint8Array>, signal: AbortSignal, open = false): Response {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const piece of pieces) controller.enqueue(typeof piece === 'string' ? new TextEncoder().encode(piece) : piece);
      if (!open) return controller.close();
      signal.addEventListener('abort', () => controller.error(signal.reason));
    },
  });
  return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
}

export const says =
  (...deltas: string[]): Scripted =>
  (r) =>
    sse([...deltas.map((content) => chunk({ content })), chunk({}, 'stop'), 'data: [DONE]\n\n'], r.signal);

export const calls =
  (...list: Array<[name: string, args: unknown]>): Scripted =>
  (r) =>
    sse(
      [
        chunk({ tool_calls: list.map(([name, args], index) => ({ index, id: `c${index}-${name}`, type: 'function', function: { name, arguments: typeof args === 'string' ? args : JSON.stringify(args) } })) }),
        chunk({}, 'tool_calls'),
        'data: [DONE]\n\n',
      ],
      r.signal,
    );

export interface FakeModel {
  fetch: FetchFn;
  requests: ModelRequest[];
  /** Answers of the next `/chat/completions` requests, in order; a request beyond them is an error. */
  script: Scripted[];
  /** Answer of `/models`. */
  models: Scripted;
}

export function fakeModel(...script: Scripted[]): FakeModel {
  const fake: FakeModel = {
    requests: [],
    script,
    models: () => Response.json({ object: 'list', data: [{ id: 'llama' }, { id: 'qwen' }] }),
    fetch: (async (input: string | URL, init: RequestInit = {}) => {
      const request: ModelRequest = {
        url: String(input),
        method: init.method ?? 'GET',
        headers: { ...(init.headers as Record<string, string>) },
        // A copy of what was sent: the server goes on adding to its own list.
        body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined,
        signal: init.signal!,
      };
      fake.requests.push(request);
      request.signal.throwIfAborted();
      const answer = request.url.endsWith('/models') ? fake.models : fake.script.shift();
      if (!answer) throw new Error('unexpected model request');
      return answer(request);
    }) as unknown as FetchFn,
  };
  return fake;
}

/** A request the fake never answers; it fails when aborted. */
export const silent: Scripted = (r) => new Promise<Response>((_resolve, reject) => r.signal.addEventListener('abort', () => reject(r.signal.reason)));
