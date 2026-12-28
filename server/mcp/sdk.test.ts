/** The endpoint and the stdio bridge as the official MCP client library sees them. */
import { spawn } from 'node:child_process';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { handleMcp } from './route.ts';
import { fakeToolDeps, kline } from './testing.ts';
import { TOOLS } from './tools.ts';

const ROOT = path.resolve(import.meta.dirname, '../..');
const BRIDGE = 'server/mcp/stdio.ts';
const TOKEN = 'sdk-test-token-0123456789';

let server: http.Server;
let base = '';
const clients: Client[] = [];

beforeAll(async () => {
  const fake = fakeToolDeps();
  fake.world.upstream = () => [kline(0), kline(3_600_000)];
  server = http.createServer((req, res) => void handleMcp(req, res, new URL(req.url!, 'http://x'), { version: '1.2.3', token: TOKEN, tools: fake.deps, log: () => undefined }));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  await Promise.all(clients.map((c) => c.close())); // closes the bridge's child process too
  await new Promise<void>((r) => server.close(() => r()));
});

async function connect(transport: Transport): Promise<Client> {
  const client = new Client({ name: 'test', version: '1' });
  await client.connect(transport);
  clients.push(client);
  return client;
}

const overHttp = (token?: string): Transport =>
  new StreamableHTTPClientTransport(new URL(`${base}/api/mcp`), token ? { requestInit: { headers: { authorization: `Bearer ${token}` } } } : {});
const stdio = (token?: string): Transport =>
  new StdioClientTransport({ command: process.execPath, args: [BRIDGE], cwd: ROOT, env: { VOST_URL: `${base}/`, ...(token ? { VOST_MCP_TOKEN: token } : {}) } });

describe.each([
  ['Streamable HTTP', overHttp],
  ['the stdio bridge', stdio],
] as Array<[string, (token?: string) => Transport]>)('the MCP client over %s', (_name, transport) => {
  it('connects, lists the tools and calls get_history', async () => {
    const client = await connect(transport(TOKEN));
    expect(client.getServerVersion()).toMatchObject({ name: 'vost', version: '1.2.3' });
    await client.ping();
    expect((await client.listTools()).tools.map((t) => t.name)).toEqual(TOOLS.map((t) => t.name));
    const out = await client.callTool({ name: 'get_history', arguments: { provider: 'binance', symbol: 'BTCUSDT', timeframe: '1h', bars: 2 } });
    expect(out.isError).toBe(false);
    expect(JSON.parse((out.content as Array<{ text: string }>)[0].text).rows).toEqual([[0, 1, 3, 0.5, 2, 9], [3600, 1, 3, 0.5, 2, 9]]);
  });

  it('with the token, creates an alert', async () => {
    const client = await connect(transport(TOKEN));
    const out = await client.callTool({ name: 'create_alert', arguments: { provider: 'binance', symbol: 'BTCUSDT', condition: 'crossing', level: 5 } });
    expect(out.isError).toBe(false);
    expect(JSON.parse((out.content as Array<{ text: string }>)[0].text).alert).toMatchObject({ symbol: 'BTCUSDT', conditions: [{ kind: 'crossing', level: 5 }] });
  });

  it('without the token, has the read tools only', async () => {
    const client = await connect(transport());
    expect((await client.listTools()).tools.map((t) => t.name)).toEqual(TOOLS.filter((t) => t.readOnly).map((t) => t.name));
    const out = await client.callTool({ name: 'create_alert', arguments: {} });
    expect(out.isError).toBe(true);
  });

  it('calls every tool', async () => {
    const client = await connect(transport(TOKEN));
    for (const tool of TOOLS) {
      const out = await client.callTool({ name: tool.name, arguments: {} });
      expect(out.content).toMatchObject([{ type: 'text' }]);
    }
  });
});

/** Feeds the bridge raw stdin and returns what it wrote, once it exits. */
function bridge(url: string, input: string, env: Record<string, string> = {}): Promise<{ lines: unknown[]; stderr: string; code: number | null }> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [BRIDGE], { cwd: ROOT, env: { ...process.env, VOST_MCP_TOKEN: '', VOST_URL: url, ...env }, timeout: 20_000 });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (c) => (stdout += c));
    child.stderr.on('data', (c) => (stderr += c));
    child.on('error', reject);
    child.on('close', (code) => resolve({ lines: stdout.split('\n').filter(Boolean).map((l) => JSON.parse(l)), stderr, code }));
    child.stdin.end(input);
  });
}

describe('the stdio bridge', () => {
  it('sends the bearer header only when VOST_MCP_TOKEN is set', async () => {
    const seen: Array<string | undefined> = [];
    const spy = http.createServer((req, res) => {
      seen.push(req.headers.authorization);
      req.resume();
      res.end(JSON.stringify({ jsonrpc: '2.0', id: 1, result: {} }));
    });
    await new Promise<void>((r) => spy.listen(0, '127.0.0.1', r));
    const url = `http://127.0.0.1:${(spy.address() as AddressInfo).port}`;
    const ping = `${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' })}\n`;
    try {
      await bridge(url, ping);
      await bridge(url, ping, { VOST_MCP_TOKEN: ` ${TOKEN} ` });
      expect((await bridge(url, ping, { VOST_MCP_TOKEN: 'bad\ntoken-0123456789' })).stderr).not.toContain('token-0123456789');
    } finally {
      await new Promise<void>((r) => spy.close(() => r()));
    }
    expect(seen).toEqual([undefined, `Bearer ${TOKEN}`, undefined]);
  });

  const notification = JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' });

  it('writes one line per reply and nothing for a notification', async () => {
    const out = await bridge(base, `${notification}\n\n${JSON.stringify({ jsonrpc: '2.0', id: 'a', method: 'ping' })}`);
    expect(out).toEqual({ lines: [{ jsonrpc: '2.0', id: 'a', result: {} }], stderr: '', code: 0 });
  });

  it('answers with the request id when Vost cannot be reached, and logs to stderr', async () => {
    const free = http.createServer();
    await new Promise<void>((r) => free.listen(0, '127.0.0.1', r));
    const url = `http://127.0.0.1:${(free.address() as AddressInfo).port}`;
    await new Promise<void>((r) => free.close(() => r()));
    const out = await bridge(url, `${notification}\n${JSON.stringify({ jsonrpc: '2.0', id: 7, method: 'ping' })}\n`);
    expect(out.lines).toEqual([{ jsonrpc: '2.0', id: 7, error: { code: -32000, message: expect.stringContaining(`Cannot reach Vost at ${url}/api/mcp`) } }]);
    expect(out.stderr).toContain('[vost-mcp] Cannot reach Vost');
    expect(out.code).toBe(0);
  });

  it('answers with the request id when the address is not Vost’s MCP endpoint', async () => {
    const out = await bridge(`${base}/elsewhere`, `${JSON.stringify({ jsonrpc: '2.0', id: 9, method: 'ping' })}\n`);
    expect(out.lines).toEqual([{ jsonrpc: '2.0', id: 9, error: { code: -32000, message: expect.stringContaining('HTTP') } }]);
  });
});
