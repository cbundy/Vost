/** `GET /api/trades?provider=&symbol=&before=<ms>|cursor=<next>`: one page of past trades as compact JSON (see `shared/tradeHistory.ts`). */
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { ApiError } from '../../shared/market.ts';
import { InputError } from '../providers/errors.ts';
import { sendApiError, sendJson } from '../respond.ts';
import { loadTradeHistory, type TradeHistory, type TradeHistoryStart } from './tradeHistory.ts';

function parseStart(url: URL): TradeHistoryStart {
  const before = url.searchParams.get('before');
  const cursor = url.searchParams.get('cursor');
  if ((before === null) === (cursor === null)) throw new InputError('Give exactly one of before and cursor');
  if (cursor !== null) return { cursor };
  if (!/^\d+$/.test(before!)) throw new InputError('before must be a non-negative integer (UNIX time in ms)');
  return { before: Number(before) };
}

export async function handleTrades(req: IncomingMessage, res: ServerResponse, url: URL, history: TradeHistory): Promise<void> {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return sendJson(res, 405, { error: 'Only GET is supported' } satisfies ApiError);
  }
  try {
    const symbol = (url.searchParams.get('symbol') ?? '').trim().toUpperCase();
    if (!symbol) throw new InputError('symbol is required');
    const page = await loadTradeHistory(history, url.searchParams.get('provider') ?? '', symbol, parseStart(url));
    if (!res.destroyed) sendJson(res, 200, page, true);
  } catch (err) {
    if (!res.destroyed) sendApiError(res, url, err);
  }
}
