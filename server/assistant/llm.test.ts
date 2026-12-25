import { describe, expect, it, vi } from 'vitest';
import { createLlmClient, IDLE_TIMEOUT_MS, LlmError, readLlmConfig, sseParser, type LlmConfig } from './llm.ts';
import { chunk, fakeModel, says, silent, sse, type Scripted } from './testing.ts';

const config: LlmConfig = { url: 'http://model.test/v1' };
const KEY = 'sk-secret-0123456789';
const chat = { model: 'llama', messages: [{ role: 'user' as const, content: 'hi' }], tools: [] };

async function ask(answer: Scripted, cfg: LlmConfig = config, timeouts?: { idleMs?: number }) {
  const fake = fakeModel(answer);
  const deltas: string[] = [];
  const reply = await createLlmClient(cfg, fake.fetch, timeouts).streamChat(chat, (d) => deltas.push(d));
  return { reply, deltas, fake };
}

const failureOf = async (answer: Scripted, cfg: LlmConfig = config): Promise<string> => {
  const err = await ask(answer, cfg).then(
    () => expect.fail('no error'),
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(LlmError);
  return (err as Error).message;
};

describe('readLlmConfig', () => {
  const read = (env: Record<string, string>) => {
    const warnings: string[] = [];
    return { config: readLlmConfig(env, (l) => warnings.push(l)), warnings };
  };

  it('is off, without a word, while the URL is unset or blank', () => {
    for (const env of [{}, { VOST_LLM_URL: '  ', VOST_LLM_MODEL: 'x' }] as Record<string, string>[]) {
      expect(read(env)).toEqual({ config: undefined, warnings: [] });
    }
  });

  it('reads the URL without its trailing slash, the model and the key', () => {
    expect(read({ VOST_LLM_URL: ' http://localhost:11434/v1/ ', VOST_LLM_MODEL: 'qwen', VOST_LLM_API_KEY: ` ${KEY} ` }).config).toEqual({ url: 'http://localhost:11434/v1', model: 'qwen', apiKey: KEY });
    expect(read({ VOST_LLM_URL: 'https://models.example' }).config).toEqual({ url: 'https://models.example', model: undefined, apiKey: undefined });
  });

  it.each(['ftp://host/v1', 'file:///etc/passwd', 'localhost:11434/v1', 'not a url', 'http://user:hunter2@host/v1', 'http://host/v1?key=hunter2'])('ignores %s with one warning that does not repeat it', (url) => {
    const out = read({ VOST_LLM_URL: url });
    expect(out.config).toBeUndefined();
    expect(out.warnings).toHaveLength(1);
    expect(out.warnings[0]).toMatch(/^\[assistant\] VOST_LLM_URL /);
    expect(out.warnings[0]).not.toContain('hunter2');
  });
});

describe('streaming', () => {
  it('reads a stream cut mid-line, mid-JSON and mid-character', async () => {
    const bytes = new TextEncoder().encode(`: hello\r\n\r\n${chunk({ role: 'assistant' })}${chunk({ content: 'Grüße ' })}${chunk({ content: '€5' })}${chunk({}, 'stop')}data: [DONE]\n\n`);
    for (const size of [1, 2, 7, 33]) {
      const pieces = Array.from({ length: Math.ceil(bytes.length / size) }, (_, i) => bytes.slice(i * size, (i + 1) * size));
      const { reply, deltas } = await ask((r) => sse(pieces, r.signal));
      expect(deltas).toEqual(['Grüße ', '€5']);
      expect(reply).toEqual({ content: 'Grüße €5', toolCalls: [] });
    }
  });

  it('sends the request as an OpenAI streaming chat completion', async () => {
    const { fake } = await ask(says('ok'));
    expect(fake.requests[0]).toMatchObject({ url: 'http://model.test/v1/chat/completions', method: 'POST', body: { model: 'llama', stream: true } });
    expect(fake.requests[0].headers).toEqual({ 'content-type': 'application/json' });
  });

  it('rebuilds two parallel tool calls whose arguments come in pieces', async () => {
    const part = (index: number, fn: Record<string, unknown>, id?: string) => chunk({ tool_calls: [{ index, ...(id ? { id } : {}), function: fn }] });
    const { reply } = await ask((r) =>
      sse(
        [
          part(0, { name: 'get_history', arguments: '' }, 'a'),
          part(1, { name: 'get_job', arguments: '{"i' }, 'b'),
          part(0, { arguments: '{"symbol":"BT' }),
          part(1, { arguments: 'd":"7"}' }),
          part(0, { arguments: 'CUSDT"}' }),
          chunk({}, 'tool_calls'),
          'data: [DONE]\n\n',
        ],
        r.signal,
      ),
    );
    expect(reply.toolCalls).toEqual([
      { id: 'a', name: 'get_history', arguments: '{"symbol":"BTCUSDT"}' },
      { id: 'b', name: 'get_job', arguments: '{"id":"7"}' },
    ]);
  });

  it('tells calls without an index apart by their ids, and gives an id to one without', async () => {
    const { reply } = await ask((r) => sse([chunk({ tool_calls: [{ id: 'a', function: { name: 'x', arguments: '{}' } }] }), chunk({ tool_calls: [{ id: 'b', function: { name: 'y', arguments: { n: 1 } } }] }), chunk({}, 'tool_calls')], r.signal));
    expect(reply.toolCalls.map((c) => [c.id, c.name, c.arguments])).toEqual([['a', 'x', '{}'], ['b', 'y', '{"n":1}']]);
    const bare = await ask((r) => sse([chunk({ tool_calls: [{ function: { name: 'x', arguments: '' } }] }, 'tool_calls')], r.signal));
    expect(bare.reply.toolCalls[0].id).toMatch(/^call_/);
  });

  it('takes [DONE] as the end, and a last line without a newline', async () => {
    const done = await ask((r) => sse([chunk({ content: 'a' }), 'data: [DONE]'], r.signal));
    expect(done.reply.content).toBe('a');
    const data: string[] = [];
    const parser = sseParser((d) => data.push(d));
    parser.push(new TextEncoder().encode('data: {"a":1}'));
    expect(data).toEqual([]);
    parser.end();
    expect(data).toEqual(['{"a":1}']);
  });

  it.each([
    ['ends early', [chunk({ content: 'half' })], 'The model server ended the stream early'],
    ['is not a stream', ['{"choices":[]}'], 'The model server ended the stream early'],
    ['holds broken JSON', ['data: {"choices":\n\n'], 'The model server sent a malformed stream'],
    ['holds something else than an object', ['data: 5\n\n'], 'The model server sent a malformed stream'],
    ['holds an error', ['data: {"error":{"message":"out of memory"}}\n\n'], 'The model server reported an error: out of memory'],
  ])('fails a stream that %s', async (_what, pieces, message) => {
    expect(await failureOf((r) => sse(pieces, r.signal))).toBe(message);
  });
});

describe('failures', () => {
  it('names the status and reason of a refusal', async () => {
    expect(await failureOf(() => Response.json({ error: { message: 'model "x" not found' } }, { status: 404 }))).toBe('The model server answered 404: model "x" not found');
    expect(await failureOf(() => Response.json({ error: 'no such model' }, { status: 404 }))).toBe('The model server answered 404: no such model');
    expect(await failureOf(() => new Response('', { status: 502 }))).toBe('The model server answered 502');
    expect((await failureOf(() => new Response('x'.repeat(5000), { status: 500 }))).length).toBeLessThan(250);
  });

  it('says when the server cannot be reached, for real', async () => {
    // Port 1 of loopback: nothing listens there.
    const client = createLlmClient({ url: 'http://127.0.0.1:1/v1', apiKey: KEY }, globalThis.fetch);
    await expect(client.listModels()).rejects.toThrow(/^Cannot reach the model server( \(\w+\))?$/);
  });

  it('keeps a key that fetch would quote out of the error', async () => {
    const client = createLlmClient({ url: 'http://127.0.0.1:1/v1', apiKey: `${KEY}\nx` }, globalThis.fetch);
    const err = (await client.listModels().catch((e: unknown) => e)) as Error;
    expect(err).toBeInstanceOf(LlmError);
    expect(err.message).not.toContain('sk-secret');
  });

  it('refuses a model list of another shape', async () => {
    const fake = fakeModel();
    fake.models = () => new Response('<html>');
    await expect(createLlmClient(config, fake.fetch).listModels()).rejects.toThrow('The model server sent no model list');
  });

  it('sends the key as bearer and never repeats it, even when the server echoes it', async () => {
    const withKey = { ...config, apiKey: KEY };
    const { fake } = await ask(says('ok'), withKey);
    expect(fake.requests[0].headers.authorization).toBe(`Bearer ${KEY}`);
    fake.requests.length = 0;
    await createLlmClient(withKey, fake.fetch).listModels();
    expect(fake.requests[0].headers.authorization).toBe(`Bearer ${KEY}`);

    const echoes: Scripted[] = [
      () => Response.json({ error: { message: `bad key ${KEY}` } }, { status: 401 }),
      // Where the cut of a long reason would leave half a key.
      () => new Response(`${'x'.repeat(190)} ${KEY}`, { status: 401 }),
      (r) => sse([`data: ${JSON.stringify({ error: `key ${KEY} expired` })}\n\n`], r.signal),
    ];
    for (const echo of echoes) expect(await failureOf(echo, withKey)).not.toContain('sk-s');
  });

  it('ends a request after the idle time without a byte, before and during the answer', async () => {
    for (const answer of [silent, ((r) => sse([chunk({ content: 'a' })], r.signal, true)) as Scripted]) {
      vi.useFakeTimers();
      try {
        const failed = expect(ask(answer)).rejects.toThrow('The model server sent nothing for 120 s');
        await vi.advanceTimersByTimeAsync(IDLE_TIMEOUT_MS);
        await failed;
      } finally {
        vi.useRealTimers();
      }
    }
  });

  it('counts the idle time from the last byte, not from the start', async () => {
    vi.useFakeTimers();
    try {
      let stream!: ReadableStreamDefaultController<Uint8Array>;
      const done = ask(() => new Response(new ReadableStream({ start: (c) => void (stream = c) })));
      for (let i = 0; i < 3; i++) {
        await vi.advanceTimersByTimeAsync(IDLE_TIMEOUT_MS - 1000);
        stream.enqueue(new TextEncoder().encode(chunk({ content: '.' })));
      }
      stream.enqueue(new TextEncoder().encode('data: [DONE]\n\n'));
      stream.close();
      expect((await done).reply.content).toBe('...');
    } finally {
      vi.useRealTimers();
    }
  });

  it('passes the caller’s abort to the request', async () => {
    const fake = fakeModel(silent);
    const controller = new AbortController();
    const failed = expect(createLlmClient(config, fake.fetch).streamChat(chat, () => undefined, controller.signal)).rejects.toThrow(/abort/i);
    controller.abort();
    await failed;
    expect(fake.requests[0].signal.aborted).toBe(true);
  });
});
