import { beforeEach, describe, expect, it } from 'vitest';
import { handleMessage, type Handled, type McpContext } from './protocol.ts';
import { fakeToolDeps } from './testing.ts';
import { TOOLS } from './tools.ts';

let ctx: McpContext;
beforeEach(() => {
  ctx = { version: '9.9.9', tools: fakeToolDeps().deps, log: () => undefined, access: 'granted' };
});

const send = (message: unknown, header?: string): Promise<Handled> => handleMessage(typeof message === 'string' ? message : JSON.stringify(message), ctx, header);
const request = (method: string, params?: unknown, header?: string) => send({ jsonrpc: '2.0', id: 1, method, ...(params === undefined ? {} : { params }) }, header);
const result = async (method: string, params?: unknown): Promise<any> => {
  const out = await request(method, params);
  if (out.status === 202 || !('result' in out.reply)) throw new Error(`no result: ${JSON.stringify(out)}`);
  return out.reply.result;
};

it.each([
  ['2025-06-18', '2025-06-18'],
  ['2025-03-26', '2025-03-26'],
  ['2024-11-05', '2025-06-18'],
  ['2099-01-01', '2025-06-18'],
])('initialize with %s answers %s', async (asked, answered) => {
  expect(await result('initialize', { protocolVersion: asked, capabilities: {}, clientInfo: { name: 'c', version: '1' } })).toMatchObject({
    protocolVersion: answered,
    capabilities: { tools: {} },
    serverInfo: { name: 'vost', version: '9.9.9' },
  });
});

it('answers ping', async () => {
  expect(await result('ping')).toEqual({});
});

it('tools/list gives each tool with its schema', async () => {
  const { tools } = await result('tools/list');
  expect(tools.map((t: { name: string }) => t.name)).toEqual(TOOLS.map((t) => t.name));
  for (const t of tools) expect(t).toMatchObject({ description: expect.any(String), inputSchema: { type: 'object' } });
  const actions = ['run_backtest', 'create_alert', 'edit_alert', 'delete_alert', 'create_watchlist', 'add_to_watchlist', 'remove_from_watchlist', 'place_paper_order', 'modify_paper_order', 'cancel_paper_order', 'flatten_paper_position'];
  for (const t of tools) expect(t.annotations).toEqual({ readOnlyHint: !actions.includes(t.name), destructiveHint: ['delete_alert', 'remove_from_watchlist', 'cancel_paper_order', 'flatten_paper_position'].includes(t.name) });
});

it.each(['off', 'denied'] as const)('with access %s, tools/list gives the read tools only and the instructions say they change nothing', async (access) => {
  const init = { protocolVersion: '2025-06-18' };
  const acting = (await result('initialize', init)).instructions;
  expect(acting).toContain('price alerts');
  expect(acting).not.toContain('change nothing');
  ctx.access = access;
  const { tools } = await result('tools/list');
  expect(tools.map((t: { name: string }) => t.name)).toEqual(TOOLS.filter((t) => t.readOnly).map((t) => t.name));
  expect((await result('initialize', init)).instructions).toContain('they change nothing');
});

it('tools/call returns the tool result as text, and a tool failure as isError', async () => {
  expect(await result('tools/call', { name: 'list_alerts' })).toEqual({ content: [{ type: 'text', text: '{"alerts":[]}' }], isError: false });
  expect(await result('tools/call', { name: 'get_job', arguments: { id: 'x' } })).toEqual({ content: [{ type: 'text', text: 'No job x' }], isError: true });
});

describe('errors', () => {
  it.each([
    ['malformed JSON', '{nope', -32700, null],
    ['a batch', [{ jsonrpc: '2.0', id: 1, method: 'ping' }], -32600, null],
    ['a non-object', '42', -32600, null],
    ['a wrong jsonrpc version', { jsonrpc: '1.0', id: 1, method: 'ping' }, -32600, null],
    ['a message without method, result or error', { jsonrpc: '2.0', id: 1 }, -32600, 1],
    ['a null id', { jsonrpc: '2.0', id: null, method: 'ping' }, -32600, null],
  ])('refuses %s', async (_what, message, code, id) => {
    expect(await send(message)).toMatchObject({ status: 400, reply: { jsonrpc: '2.0', id, error: { code } } });
  });

  it.each([
    ['an unknown method', 'resources/list', undefined, -32601],
    ['an unknown tool', 'tools/call', { name: 'delete_everything' }, -32602],
    ['a tool call without a name', 'tools/call', {}, -32602],
    ['arguments that are not an object', 'tools/call', { name: 'list_alerts', arguments: [1] }, -32602],
    ['params that are not an object', 'tools/list', [1], -32602],
    ['initialize without a version', 'initialize', {}, -32602],
  ])('answers %s', async (_what, method, params, code) => {
    expect(await request(method, params)).toMatchObject({ status: 200, reply: { id: 1, error: { code } } });
  });

  it('refuses an unsupported MCP-Protocol-Version header, except on initialize', async () => {
    expect(await request('ping', undefined, '1999-01-01')).toMatchObject({ status: 400, reply: { error: { code: -32600 } } });
    expect(await request('ping', undefined, '2025-03-26')).toMatchObject({ status: 200 });
    expect(await request('initialize', { protocolVersion: '2025-06-18' }, '1999-01-01')).toMatchObject({ status: 200 });
  });
});

it.each([
  ['a notification', { jsonrpc: '2.0', method: 'notifications/initialized' }],
  ['an unknown notification', { jsonrpc: '2.0', method: 'notifications/whatever' }],
  ['a response', { jsonrpc: '2.0', id: 3, result: {} }],
  ['an error response', { jsonrpc: '2.0', id: 3, error: { code: 1, message: 'x' } }],
])('takes %s without a reply', async (_what, message) => {
  expect(await send(message)).toEqual({ status: 202 });
});
