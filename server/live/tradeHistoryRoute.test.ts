import type { IncomingMessage, ServerResponse } from 'node:http';
import { describe, expect, it, vi } from 'vitest';
import { decodeTradeHistory } from '../../shared/tradeHistory.ts';
import { createTradeHistory } from './tradeHistory.ts';
import { handleTrades } from './tradeHistoryRoute.ts';

const NOW = Date.parse('2026-12-29T12:00:00Z');
const rows = [
  { a: 7, p: '10.5', q: '2', T: NOW - 2000, m: false },
  { a: 8, p: '10.4', q: '1', T: NOW - 2000, m: true },
];

async function get(query: string, { method = 'GET', status = 200, body = rows as unknown } = {}) {
  const fetch = vi.fn(async () => new Response(JSON.stringify(body), { status }));
  const history = createTradeHistory({ fetch, now: () => NOW });
  const sent = { status: 0, text: '' };
  const res = {
    destroyed: false,
    writeHead(code: number) {
      sent.status = code;
    },
    end(text: string) {
      sent.text = text;
    },
  };
  await handleTrades({ method } as IncomingMessage, res as unknown as ServerResponse, new URL(`/api/trades?${query}`, 'http://localhost'), history);
  return { ...sent, json: JSON.parse(sent.text), fetch };
}

describe('GET /api/trades', () => {
  it('sends compact JSON that decodes to order flow trades', async () => {
    const reply = await get('provider=binance&symbol=%20btcusdt%20&before=' + NOW);
    expect(reply.status).toBe(200);
    expect(reply.text).toBe(JSON.stringify(reply.json));
    expect(reply.fetch.mock.calls).toHaveLength(2); // the latest two, then the ids below them
    expect(String((reply.fetch.mock.calls[0] as unknown[])[0])).toContain('symbol=BTCUSDT&');
    expect(decodeTradeHistory(reply.json).slice(-2)).toEqual([
      { time: NOW - 2000, price: 10.5, size: 2, side: 'buy' },
      { time: NOW - 2000, price: 10.4, size: 1, side: 'sell' },
    ]);
  });

  it('answers HEAD', async () => {
    expect((await get(`provider=binance&symbol=BTCUSDT&before=${NOW}`, { method: 'HEAD' })).status).toBe(200);
  });

  it.each([
    ['provider=nope&symbol=X&before=1', 'Unknown provider'],
    ['symbol=X&before=1', 'Unknown provider'],
    ['provider=binance&before=1', 'symbol is required'],
    ['provider=binance&symbol=%20&before=1', 'symbol is required'],
    ['provider=binance&symbol=X', 'exactly one'],
    ['provider=binance&symbol=X&before=1&cursor=a', 'exactly one'],
    ['provider=binance&symbol=X&before=-1', 'non-negative integer'],
    ['provider=binance&symbol=X&before=1.5', 'non-negative integer'],
    ['provider=binance&symbol=X&before=', 'non-negative integer'],
    ['provider=binance&symbol=X&cursor=nonsense', 'cursor'],
  ])('400 for %s', async (query, message) => {
    const reply = await get(query);
    expect(reply.status).toBe(400);
    expect(reply.json.error).toContain(message);
    expect(reply.fetch).not.toHaveBeenCalled();
  });

  it('404 for a provider without history and for an unknown symbol', async () => {
    expect((await get(`provider=bybit&symbol=X&before=${NOW}`)).status).toBe(404);
    expect((await get(`provider=yahoo&symbol=X&before=${NOW}`)).status).toBe(404);
    expect((await get(`provider=binance&symbol=X&before=${NOW}`, { status: 400, body: { code: -1121 } })).status).toBe(404);
  });

  it('502 naming the provider for an upstream failure', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const reply = await get(`provider=coinbase&symbol=BTC-USD&before=${NOW}`, { status: 403, body: 'no' });
    warn.mockRestore();
    expect(reply.status).toBe(502);
    expect(reply.json.error).toContain('Coinbase: HTTP 403');
  });

  it('405 for any other method', async () => {
    const reply = await get(`provider=binance&symbol=X&before=${NOW}`, { method: 'POST' });
    expect(reply.status).toBe(405);
    expect(reply.fetch).not.toHaveBeenCalled();
  });
});
