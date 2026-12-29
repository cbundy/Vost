import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { handleMcp, isMcpPath, MAX_BODY_BYTES, readMcpToken } from './route.ts';
import { fakeToolDeps } from './testing.ts';

let server: http.Server;
let base = '';
let logged: string[] = [];

beforeAll(async () => {
  const tools = fakeToolDeps().deps;
  server = http.createServer((req, res) => void handleMcp(req, res, new URL(req.url!, 'http://x'), { version: '1', tools, log: (l) => logged.push(l) }));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((r) => server.close(() => r())));
beforeEach(() => {
  logged = [];
});

const PING = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' });

/** `http.request`, not `fetch`, so `Origin` and `Sec-Fetch-Site` go out as written. */
function call(method: string, headers: Record<string, string> = {}, body?: string, path = '/api/mcp'): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string }> {
  return new Promise((resolve, reject) => {
    const req = http.request(base + path, { method, headers }, (res) => {
      let text = '';
      res.on('data', (c) => (text += c));
      res.on('end', () => {
        expect(res.headers['access-control-allow-origin']).toBeUndefined();
        resolve({ status: res.statusCode!, headers: res.headers, body: text });
      });
    });
    req.on('error', reject);
    req.end(body);
  });
}

it('matches the endpoint and its sub-paths only', () => {
  expect(['/api/mcp', '/api/mcp/x', '/api/mcpx', '/api/history'].map(isMcpPath)).toEqual([true, true, false, false]);
});

it('answers a client without an Origin, and the Vost page itself', async () => {
  for (const headers of [{}, { origin: base, 'sec-fetch-site': 'same-origin' }] as Record<string, string>[]) {
    const r = await call('POST', headers, PING);
    expect(r.status).toBe(200);
    expect(JSON.parse(r.body)).toEqual({ jsonrpc: '2.0', id: 1, result: {} });
  }
  expect(logged).toEqual([]);
});

it('answers a notification with 202 and no body', async () => {
  const r = await call('POST', {}, JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }));
  expect(r).toMatchObject({ status: 202, body: '' });
});

describe('refusals', () => {
  it.each([
    ['a foreign Origin', { origin: 'http://evil.example' }, /origin http:\/\/evil\.example is not this server/],
    ['an opaque Origin', { origin: 'null' }, /origin null is not this server/],
    ['a cross-site fetch', { 'sec-fetch-site': 'cross-site' }, /cross-site request/],
  ] as Array<[string, Record<string, string>, RegExp]>)('refuses %s with 403 and one log line', async (_what, headers, reason) => {
    for (const method of ['POST', 'OPTIONS']) {
      logged = [];
      const r = await call(method, headers, method === 'POST' ? PING : undefined);
      expect(r.status).toBe(403);
      expect(logged).toHaveLength(1);
      expect(logged[0]).toMatch(new RegExp(`^\\[mcp\\] 403 ${method} /api/mcp: `));
      expect(logged[0]).toMatch(reason);
    }
  });

  it.each(['GET', 'DELETE', 'PUT', 'OPTIONS'])('answers %s with 405', async (method) => {
    const r = await call(method);
    expect(r.status).toBe(405);
    expect(r.headers.allow).toBe('POST');
  });

  it('answers 404 below the endpoint', async () => {
    expect((await call('POST', {}, PING, '/api/mcp/sse')).status).toBe(404);
  });

  it('answers 413 over the body cap, declared or streamed', async () => {
    const big = 'x'.repeat(MAX_BODY_BYTES + 1);
    expect((await call('POST', { 'content-length': String(big.length) }, big)).status).toBe(413);
    expect((await call('POST', { 'transfer-encoding': 'chunked' }, big)).status).toBe(413);
    expect(logged).toHaveLength(2);
  });

  it('refuses an unsupported protocol version header', async () => {
    expect((await call('POST', { 'mcp-protocol-version': '1999-01-01' }, PING)).status).toBe(400);
  });
});

describe('the access token', () => {
  const TOKEN = 'unit-test-token-0123456789';
  const world = fakeToolDeps();
  const servers: http.Server[] = [];
  let open = '';
  let guarded = '';

  beforeAll(async () => {
    const listen = async (token?: string): Promise<string> => {
      const s = http.createServer((req, res) => void handleMcp(req, res, new URL(req.url!, 'http://x'), { version: '1', token, tools: world.deps, log: (l) => logged.push(l) }));
      servers.push(s);
      await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
      return `http://127.0.0.1:${(s.address() as AddressInfo).port}/api/mcp`;
    };
    open = await listen();
    guarded = await listen(TOKEN);
  });
  afterAll(async () => void (await Promise.all(servers.map((s) => new Promise<void>((r) => s.close(() => r()))))));

  async function rpc(url: string, authorization: string | undefined, method: string, params?: unknown): Promise<any> {
    const res = await fetch(url, { method: 'POST', headers: authorization ? { authorization } : {}, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
    expect(res.status).toBe(200);
    return ((await res.json()) as { result: unknown }).result;
  }
  const names = async (url: string, authorization?: string): Promise<string[]> => (await rpc(url, authorization, 'tools/list')).tools.map((t: { name: string }) => t.name);
  const create = (url: string, authorization?: string) =>
    rpc(url, authorization, 'tools/call', { name: 'create_alert', arguments: { provider: 'binance', symbol: 'BTCUSDT', condition: 'crossing-up', level: 1 } });
  const ACTIONS = ['run_backtest', 'create_alert', 'edit_alert', 'delete_alert', 'create_watchlist', 'add_to_watchlist', 'remove_from_watchlist', 'place_paper_order', 'modify_paper_order', 'cancel_paper_order', 'flatten_paper_position'];

  it('unset: lists no action tool and runs none, whatever is sent', async () => {
    for (const authorization of [undefined, `Bearer ${TOKEN}`]) {
      logged = [];
      expect((await names(open, authorization)).filter((n) => ACTIONS.includes(n))).toEqual([]);
      expect(await names(open, authorization)).toContain('get_paper_account');
      for (const name of ACTIONS) {
        expect(await rpc(open, authorization, 'tools/call', { name })).toMatchObject({ isError: true, content: [{ text: 'MCP actions are off on this server (set VOST_MCP_TOKEN)' }] });
      }
      logged = [];
      expect(await create(open, authorization)).toEqual({ isError: true, content: [{ type: 'text', text: 'MCP actions are off on this server (set VOST_MCP_TOKEN)' }] });
      expect(logged).toEqual(['[mcp] create_alert refused-off (provider=binance symbol=BTCUSDT)']);
    }
    expect(world.world.alerts).toEqual([]);
  });

  it.each([
    ['no header', undefined],
    ['a wrong token', 'Bearer unit-test-token-9999999999'],
    ['a shorter token', 'Bearer unit'],
    ['the token as Basic', `Basic ${TOKEN}`],
    ['the token without a scheme', TOKEN],
  ])('set, with %s: hides the actions and refuses a call', async (_what, authorization) => {
    expect((await names(guarded, authorization)).filter((n) => ACTIONS.includes(n))).toEqual([]);
    for (const name of ACTIONS) {
      logged = [];
      const out = await rpc(guarded, authorization, 'tools/call', { name, arguments: {} });
      expect(out).toEqual({ isError: true, content: [{ type: 'text', text: 'This tool needs the MCP access token (send Authorization: Bearer <token>)' }] });
      expect(logged).toEqual([`[mcp] ${name} refused-token ()`]);
    }
    expect(world.world.alerts).toEqual([]);
    expect(world.world.created).toEqual([]);
    expect(world.world.settings).toEqual({});
    expect(world.world.changes).toEqual([]);
  });

  it('set, with the token: lists the actions and runs them, and never logs it', async () => {
    expect((await names(guarded, `Bearer ${TOKEN}`)).filter((n) => ACTIONS.includes(n))).toEqual(ACTIONS);
    const out = await create(guarded, `bearer ${TOKEN}`);
    expect(out.isError).toBe(false);
    expect(world.world.alerts).toHaveLength(1);
    await create(guarded, 'Bearer unit-test-token-9999999999');
    expect(logged).toHaveLength(2);
    expect(logged.join('\n')).not.toContain('unit-test-token');
    expect(out.content[0].text).not.toContain(TOKEN);
  });

  it('read tools answer the same in all cases', async () => {
    const answers = await Promise.all(
      [[open, undefined], [guarded, undefined], [guarded, 'Bearer nope'], [guarded, `Bearer ${TOKEN}`]].map(([url, auth]) => rpc(url!, auth, 'tools/call', { name: 'list_alerts' })),
    );
    expect(answers[0].isError).toBe(false);
    for (const a of answers) expect(a).toEqual(answers[0]);
  });
});

describe('VOST_MCP_TOKEN', () => {
  it('is trimmed, and ignored with one warning when shorter than 16 characters', () => {
    const warned: string[] = [];
    const read = (VOST_MCP_TOKEN?: string) => readMcpToken({ VOST_MCP_TOKEN }, (l) => warned.push(l));
    expect([read(), read(''), read('   ')]).toEqual([undefined, undefined, undefined]);
    expect(read(' 0123456789abcdef\n')).toBe('0123456789abcdef');
    expect(warned).toEqual([]);
    expect(read('  0123456789abcde  ')).toBeUndefined();
    expect(warned).toEqual(['[mcp] VOST_MCP_TOKEN is shorter than 16 characters: MCP actions stay off']);
  });
});
