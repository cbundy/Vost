import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { handleMcp, isMcpPath, MAX_BODY_BYTES } from './route.ts';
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
