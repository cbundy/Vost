/**
 * `GET /api/orderflow?sub=<key>&sub=<key>...`: a server-sent-events stream of
 * `status`, `trades`, `liquidations`, `book` and `bookDelta` events (wire types in
 * shared/orderFlow.ts), each tagged `sub: <key>`, fed by the shared order flow
 * relay. A key that cannot be served gets one fatal status and the others keep
 * streaming. A `: ping` comment every 15 s keeps proxies from closing it.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { ApiError } from '../../shared/market.ts';
import { MAX_ORDER_FLOW_SUBS, parseOrderFlowKey } from '../../shared/orderFlow.ts';
import { sendJson } from '../respond.ts';
import type { OrderFlowRelay } from './orderFlowRelay.ts';
import { HEARTBEAT_MS } from './route.ts';

export function handleOrderFlow(req: IncomingMessage, res: ServerResponse, url: URL, relay: OrderFlowRelay, heartbeatMs = HEARTBEAT_MS): void {
  if (req.method !== 'GET') {
    return sendJson(res, 405, { error: 'Only GET is supported' } satisfies ApiError);
  }
  const keys = [...new Set(url.searchParams.getAll('sub'))];
  if (keys.length === 0) {
    return sendJson(res, 400, { error: 'Missing sub' } satisfies ApiError);
  }
  if (keys.length > MAX_ORDER_FLOW_SUBS) {
    return sendJson(res, 400, { error: `At most ${MAX_ORDER_FLOW_SUBS} subscriptions per stream` } satisfies ApiError);
  }
  res.writeHead(200, {
    'content-type': 'text/event-stream',
    'cache-control': 'no-store',
    'x-accel-buffering': 'no',
    connection: 'keep-alive',
  });
  res.flushHeaders();

  const send = (event: string, data: object): void => {
    if (res.writableEnded || res.destroyed) return;
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  const unsubs: Array<() => void> = [];
  const fail = (sub: string, detail: string): void => {
    send('status', { status: 'error', detail, fatal: true, sub });
  };
  for (const sub of keys) {
    const parsed = parseOrderFlowKey(sub);
    if (!parsed) {
      fail(sub, 'Malformed order flow subscription');
      continue;
    }
    // Events are copied with the tag: the relay shares one object between subscribers.
    const result = relay.subscribe(parsed.provider, parsed.symbol, {
      onStatus: (ev) => send('status', { ...ev, sub }),
      onTrades: (trades) => send('trades', { trades, sub }),
      onLiquidations: (liquidations) => send('liquidations', { liquidations, sub }),
      onBook: (book) => send('book', { ...book, sub }),
      onBookDelta: (delta) => send('bookDelta', { ...delta, sub }),
      onEnd: () => res.end(),
    });
    if ('error' in result) {
      fail(sub, result.error);
      continue;
    }
    unsubs.push(() => result.unsubscribe());
  }
  if (unsubs.length === 0) {
    res.end();
    return;
  }

  const heartbeat = setInterval(() => {
    if (!res.writableEnded && !res.destroyed) res.write(': ping\n\n');
  }, heartbeatMs);
  res.on('close', () => {
    clearInterval(heartbeat);
    for (const u of unsubs) u();
  });
}
