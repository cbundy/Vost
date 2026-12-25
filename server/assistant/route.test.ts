import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeToolDeps } from '../mcp/testing.ts';
import { createAssistant, handleAssistant, isAssistantPath, MAX_BODY_BYTES, type AssistantDeps } from './route.ts';
import { calls, chunk, fakeModel, says, silent, sse, type FakeModel } from './testing.ts';

const KEY = 'sk-secret-0123456789';
const servers: http.Server[] = [];

afterEach(async () => {
  await Promise.all(servers.splice(0).map((s) => new Promise<void>((r) => void (s.closeAllConnections(), s.close(() => r())))));
});

async function serve(options: { model?: FakeModel; defaultModel?: string; heartbeatMs?: number } = {}) {
  const tools = fakeToolDeps();
  const logged: string[] = [];
  const model = options.model;
  const deps: AssistantDeps = {
    ...createAssistant({
      config: model && { url: 'http://model.test/v1', apiKey: KEY, model: options.defaultModel },
      tools: tools.deps,
      fetch: (model ?? fakeModel()).fetch,
      log: (l) => logged.push(l),
    }),
    heartbeatMs: options.heartbeatMs,
  };
  const server = http.createServer((req, res) => void handleAssistant(req, res, new URL(req.url!, 'http://x'), deps));
  servers.push(server);
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  /** `http.request`, not `fetch`, so `Origin` and `Sec-Fetch-Site` go out as written. */
  const call = (method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string; json: () => unknown }> =>
    new Promise((resolve, reject) => {
      const payload = body === undefined || typeof body === 'string' ? body : JSON.stringify(body);
      const req = http.request(base + path, { method, headers: { ...(method === 'POST' ? { 'content-type': 'application/json' } : {}), ...headers } }, (res) => {
        let text = '';
        res.on('data', (c) => (text += c));
        res.on('end', () => {
          expect(res.headers['access-control-allow-origin']).toBeUndefined();
          expect(text).not.toContain(KEY);
          resolve({ status: res.statusCode!, headers: res.headers, body: text, json: () => JSON.parse(text) });
        });
      });
      req.on('error', reject);
      req.end(payload);
    });

  return { base, call, logged, world: tools.world };
}

const events = (body: string): Array<[string, any]> =>
  body
    .split('\n\n')
    .filter((block) => block.startsWith('event: '))
    .map((block) => {
      const [event, data] = block.split('\n');
      return [event.slice('event: '.length), JSON.parse(data.slice('data: '.length))];
    });

const HI = { messages: [{ role: 'user', content: 'hi' }] };
const ALERT = { provider: 'binance', symbol: 'BTCUSDT', condition: 'crossing-up', level: 100000 };

it('matches the endpoint and its sub-paths only', () => {
  expect(['/api/assistant', '/api/assistant/chat', '/api/assistantx', '/api/mcp'].map(isAssistantPath)).toEqual([true, true, false, false]);
});

it('says how to turn the assistant on while no model server is set', async () => {
  const { call } = await serve();
  const get = await call('GET', '/api/assistant');
  expect([get.status, get.json()]).toEqual([200, { configured: false, models: [], defaultModel: null }]);
  for (const path of ['/api/assistant/chat', '/api/assistant/confirm', '/api/assistant']) {
    const post = await call('POST', path, HI);
    expect(post.status).toBe(503);
    expect((post.json() as { error: string }).error).toContain('VOST_LLM_URL');
  }
});

it('lists the models, the default being the configured one or else the first', async () => {
  const first = await serve({ model: fakeModel() });
  expect((await first.call('GET', '/api/assistant')).json()).toEqual({ configured: true, models: ['llama', 'qwen'], defaultModel: 'llama' });
  const set = await serve({ model: fakeModel(), defaultModel: 'qwen' });
  expect((await set.call('GET', '/api/assistant')).json()).toMatchObject({ defaultModel: 'qwen' });
});

it('answers 200 with the reason when the models cannot be listed, without the key', async () => {
  const model = fakeModel();
  model.models = () => Response.json({ error: { message: `Incorrect API key: ${KEY}` } }, { status: 401 });
  const { call } = await serve({ model });
  const get = await call('GET', '/api/assistant');
  expect([get.status, get.json()]).toEqual([200, { configured: true, models: [], defaultModel: null, error: 'The model server answered 401: Incorrect API key: [key]' }]);
  expect(events((await call('POST', '/api/assistant/chat', HI)).body)).toEqual([['error', { message: 'The model server answered 401: Incorrect API key: [key]' }]]);
});

it('streams a chat turn with the request’s model, context and history', async () => {
  const model = fakeModel(says('Hel', 'lo'), says('again'));
  const { call } = await serve({ model });
  const r = await call('POST', '/api/assistant/chat', { ...HI, context: { symbol: 'ETHUSDT' } });
  expect(r.status).toBe(200);
  expect(r.headers['content-type']).toBe('text/event-stream');
  expect(r.headers['x-accel-buffering']).toBe('no');
  expect(events(r.body)).toEqual([['text', { delta: 'Hel' }], ['text', { delta: 'lo' }], ['done', { reason: 'stop' }]]);
  const sent = model.requests.at(-1)!.body!;
  expect(sent.model).toBe('llama');
  expect(sent.messages[0]).toMatchObject({ role: 'system', content: expect.stringContaining('Symbol: ETHUSDT') });
  expect(sent.messages.slice(1)).toEqual(HI.messages);

  await call('POST', '/api/assistant/chat', { ...HI, model: 'qwen' });
  expect(model.requests.at(-1)!.body!.model).toBe('qwen');
});

it('confirms an action once, then answers 404', async () => {
  const model = fakeModel(calls(['create_alert', ALERT]), says('created'));
  const { call, world } = await serve({ model, defaultModel: 'llama' });
  const asked = events((await call('POST', '/api/assistant/chat', HI)).body);
  expect(asked.map((e) => e[0])).toEqual(['confirm', 'done']);
  const { id } = asked[0][1];
  expect(world.alerts).toEqual([]);

  // A bad answer does not use the id up.
  expect((await call('POST', '/api/assistant/confirm', { id, approve: 'yes' })).status).toBe(400);
  const [one, two] = await Promise.all([call('POST', '/api/assistant/confirm', { id, approve: true }), call('POST', '/api/assistant/confirm', { id, approve: true })]);
  expect([one.status, two.status].sort()).toEqual([200, 404]);
  const ran = one.status === 200 ? one : two;
  expect(events(ran.body).map((e) => e[0])).toEqual(['tool', 'text', 'done']);
  expect(world.alerts).toHaveLength(1);
  expect((await call('POST', '/api/assistant/confirm', { id: 'nope', approve: true })).status).toBe(404);
});

describe('refusals', () => {
  it.each([
    ['a foreign Origin', { origin: 'http://evil.example' }],
    ['an opaque Origin', { origin: 'null' }],
    ['a cross-site fetch', { 'sec-fetch-site': 'cross-site' }],
  ] as Array<[string, Record<string, string>]>)('refuses %s with 403, without a CORS header', async (_what, headers) => {
    const model = fakeModel();
    const { call, logged } = await serve({ model });
    for (const [method, path] of [['GET', '/api/assistant'], ['OPTIONS', '/api/assistant/chat'], ['POST', '/api/assistant/chat'], ['POST', '/api/assistant/confirm']]) {
      expect((await call(method, path, method === 'POST' ? HI : undefined, headers)).status).toBe(403);
    }
    expect(model.requests).toEqual([]);
    expect(logged).toHaveLength(4);
  });

  it('takes the Vost page itself', async () => {
    const { base, call } = await serve({ model: fakeModel() });
    expect((await call('GET', '/api/assistant', undefined, { origin: base, 'sec-fetch-site': 'same-origin' })).status).toBe(200);
  });

  it('answers 415 without a JSON content type', async () => {
    const { call } = await serve({ model: fakeModel() });
    for (const path of ['/api/assistant/chat', '/api/assistant/confirm']) expect((await call('POST', path, HI, { 'content-type': 'text/plain' })).status).toBe(415);
  });

  it('answers 413 over the body cap, declared or streamed', async () => {
    const { call } = await serve({ model: fakeModel() });
    const big = 'x'.repeat(MAX_BODY_BYTES + 1);
    expect((await call('POST', '/api/assistant/chat', big, { 'content-length': String(big.length) })).status).toBe(413);
    expect((await call('POST', '/api/assistant/chat', big, { 'transfer-encoding': 'chunked' })).status).toBe(413);
  });

  it.each([
    'not json',
    [],
    {},
    { messages: [] },
    { messages: [{ role: 'system', content: 'x' }] },
    { messages: [{ role: 'user', content: 1 }] },
    { ...HI, model: '' },
    { ...HI, model: 7 },
    { ...HI, context: 'BTC' },
  ])('answers 400 to %j', async (body) => {
    const model = fakeModel();
    const { call } = await serve({ model });
    expect((await call('POST', '/api/assistant/chat', body)).status).toBe(400);
    expect(model.requests).toEqual([]);
  });

  it('answers 404 to another path and 405 to another method', async () => {
    const { call } = await serve({ model: fakeModel() });
    expect((await call('GET', '/api/assistant/nope')).status).toBe(404);
    const get = await call('GET', '/api/assistant/chat');
    expect([get.status, get.headers.allow]).toEqual([405, 'POST']);
    expect((await call('POST', '/api/assistant', HI)).status).toBe(405);
  });
});

/** Opens a request and leaves it once `seen` shows up in the answer. */
function leaveAfter(base: string, path: string, body: unknown, seen: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const req = http.request(base + path, { method: body === undefined ? 'GET' : 'POST', headers: { 'content-type': 'application/json' } }, (res) => {
      let text = '';
      res.on('data', (c) => {
        text += c;
        if (!text.includes(seen)) return;
        req.destroy();
        resolve();
      });
    });
    req.on('error', reject);
    req.end(body === undefined ? undefined : JSON.stringify(body));
  });
}

describe('a client that goes away', () => {
  it('aborts the model request', async () => {
    const model = fakeModel((r) => sse([chunk({ content: 'a' })], r.signal, true));
    const { base, logged } = await serve({ model, defaultModel: 'llama' });
    await leaveAfter(base, '/api/assistant/chat', HI, 'event: text');
    await vi.waitFor(() => expect(model.requests[0].signal.aborted).toBe(true));
    expect(logged).toEqual([]);
  });

  it('aborts the model listing', async () => {
    const model = fakeModel();
    model.models = silent;
    const { base } = await serve({ model });
    const req = http.get(`${base}/api/assistant`);
    req.on('error', () => undefined);
    await vi.waitFor(() => expect(model.requests).toHaveLength(1));
    req.destroy();
    await vi.waitFor(() => expect(model.requests[0].signal.aborted).toBe(true));
  });

  it('aborts the running tool', async () => {
    const model = fakeModel(calls(['run_backtest', { provider: 'binance', symbol: 'BTCUSDT', timeframe: '1h', strategyId: 'sma_cross' }]));
    const { base, call, world } = await serve({ model, defaultModel: 'llama' });
    world.upstream = () => [[0, '1', '3', '0.5', '2', '9']];
    const { id } = events((await call('POST', '/api/assistant/chat', HI)).body)[0][1];
    // The job never ends, so the tool waits until it is stopped.
    const req = http.request(`${base}/api/assistant/confirm`, { method: 'POST', headers: { 'content-type': 'application/json' } });
    req.on('error', () => undefined);
    req.end(JSON.stringify({ id, approve: true }));
    await vi.waitFor(() => expect(world.listeners.size).toBe(1));
    req.destroy();
    await vi.waitFor(() => expect(world.listeners.size).toBe(0));
    expect(model.requests).toHaveLength(1);
  });
});

it('keeps a quiet stream alive with comments', async () => {
  const model = fakeModel(silent);
  const { base } = await serve({ model, defaultModel: 'llama', heartbeatMs: 5 });
  await leaveAfter(base, '/api/assistant/chat', HI, ': ping\n\n');
});
