/**
 * `/api/trading`: read the Paper account, place, change and cancel orders,
 * close positions, reset, trade settings, and the `/api/trading/events` stream.
 * Same-origin only: no CORS header on any reply, and every write must be JSON
 * from the Vost page itself.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { ApiError } from '../../shared/market.ts';
import { crossSiteReason } from '../alerts/route.ts';
import { readBody } from '../body.ts';
import { HEARTBEAT_MS } from '../live/route.ts';
import { InputError } from '../providers/errors.ts';
import type { TradingService } from './index.ts';

export const MAX_BODY_BYTES = 16 * 1024;

export const isTradingPath = (pathname: string): boolean => pathname === '/api/trading' || pathname.startsWith('/api/trading/');

/** JSON reply without any CORS grant. */
function reply(res: ServerResponse, status: number, body?: unknown): void {
  if (body === undefined) {
    res.writeHead(status, { 'cache-control': 'no-store' });
    res.end();
    return;
  }
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body, null, 2));
}

export const NOT_WRITABLE = 'The Paper account cannot be saved: the data folder is not writable. Check VOST_DATA_DIR.';
export const saveFailed = (reason: string): string => `The Paper account could not be saved (${reason}). Check VOST_DATA_DIR.`;

type Action = (body: unknown) => Promise<{ status: number; body: unknown }>;

/** The methods of a path and what each does, or null for a path there is nothing at. */
function actionsAt(path: string, trading: TradingService): Record<string, Action> | null {
  const ok = async (body: unknown, status = 200) => ({ status, body });
  const post = (run: (body: unknown) => Promise<unknown>, status = 200): Record<string, Action> => ({ POST: async (body) => ok(await run(body), status) });
  switch (path) {
    case '':
      return { GET: async () => ok(trading.state()) };
    case '/orders':
      return post((b) => trading.place(b), 201);
    case '/cancel-all':
      return post(async (b) => ({ cancelled: await trading.cancelAll(b) }));
    case '/flatten':
      return post((b) => trading.flatten(b), 201);
    case '/reverse':
      return post((b) => trading.reverse(b), 201);
    case '/reset':
      return post((b) => trading.reset(b));
    case '/settings':
      return { GET: async () => ok(trading.state().settings), PUT: async (b) => ok(await trading.saveSettings(b)) };
  }
  const order = /^\/orders\/([^/]+)$/.exec(path);
  if (!order) return null;
  const id = order[1];
  return { PUT: async (b) => ok(await trading.modify(id, b)), DELETE: async () => ok(await trading.cancel(id)) };
}

export async function handleTrading(req: IncomingMessage, res: ServerResponse, url: URL, trading: TradingService, log: (line: string) => void, heartbeatMs = HEARTBEAT_MS): Promise<void> {
  const method = req.method ?? 'GET';
  const refuse = (status: number, reason: string): void => {
    if (status === 403 || status === 503) log(`[trading] ${status} ${method} ${url.pathname}: ${reason}`);
    reply(res, status, { error: reason } satisfies ApiError);
  };

  if (method === 'OPTIONS') return reply(res, 204);

  if (url.pathname === '/api/trading/events') {
    if (method !== 'GET') return refuse(405, 'Only GET is supported');
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', 'x-accel-buffering': 'no', connection: 'keep-alive' });
    res.flushHeaders();
    const off = trading.subscribe({
      onState: (state) => {
        if (!res.writableEnded && !res.destroyed) res.write(`event: state\ndata: ${JSON.stringify(state)}\n\n`);
      },
      onEnd: () => res.end(),
    });
    const heartbeat = setInterval(() => {
      if (!res.writableEnded && !res.destroyed) res.write(': ping\n\n');
    }, heartbeatMs);
    res.on('close', () => {
      clearInterval(heartbeat);
      off();
    });
    return;
  }

  const actions = actionsAt(url.pathname.slice('/api/trading'.length), trading);
  if (!actions) return refuse(404, 'Not found');
  if (!Object.hasOwn(actions, method)) {
    const allowed = Object.keys(actions);
    res.setHeader('allow', allowed.join(', '));
    return refuse(405, `Use ${allowed.join(' or ')}`);
  }

  if (method !== 'GET') {
    const reason = crossSiteReason(req);
    if (reason) return refuse(403, `Trading changes are only accepted from the Vost page itself (${reason})`);
    if (!/^application\/json\s*(;|$)/i.test(req.headers['content-type'] ?? '')) return refuse(415, 'Send content-type: application/json');
    if (!trading.writable) return refuse(503, NOT_WRITABLE);
  }

  try {
    let body: unknown = {};
    if (method === 'POST' || method === 'PUT') {
      const raw = await readBody(req, MAX_BODY_BYTES);
      if (raw === 'too-large') return refuse(413, `Body must be at most ${MAX_BODY_BYTES} bytes`);
      try {
        body = JSON.parse(raw);
      } catch {
        throw new InputError('Body is not valid JSON');
      }
    } else req.resume();
    const answer = await actions[method](body);
    return reply(res, answer.status, answer.body);
  } catch (err) {
    if (err instanceof InputError) return refuse(400, err.message);
    const { name, message } = err as Error;
    if (name === 'NotFoundOrderError') return refuse(404, message);
    if (name === 'RefusedError') return refuse(422, message);
    if (name === 'StoreError') return refuse(503, saveFailed(message));
    log(`[trading] ${method} ${url.pathname}: ${err instanceof Error ? err.message : String(err)}`);
    return refuse(500, 'Internal error');
  }
}
