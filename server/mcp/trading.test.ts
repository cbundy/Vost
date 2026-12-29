import { beforeEach, describe, expect, it } from 'vitest';
import { NOT_WRITABLE } from '../../shared/trading.ts';
import { handleMessage } from './protocol.ts';
import { fakeToolDeps } from './testing.ts';
import { runTool, TOOLS } from './tools.ts';
import { HISTORY_ITEMS } from './trading.ts';

let world: ReturnType<typeof fakeToolDeps>;
let logged: string[];

beforeEach(() => {
  world = fakeToolDeps();
  world.world.prices = { BTCUSDT: 100, ETHUSDT: 10 };
  logged = [];
});

async function run(name: string, args: Record<string, unknown> = {}): Promise<{ isError: boolean; text: string; data: any }> {
  const out = await runTool(TOOLS.find((t) => t.name === name)!, world.deps, args, (line) => logged.push(line));
  return { ...out, data: out.isError ? undefined : JSON.parse(out.text) };
}

const BTC = { provider: 'binance', symbol: 'BTCUSDT' };
const buy = (extra: Record<string, unknown> = {}) => run('place_paper_order', { ...BTC, side: 'buy', type: 'market', quantity: 1, ...extra });
const account = async () => (await run('get_paper_account')).data;
const limit = (dailyAgentLimit: number) => world.paper.saveSettings({ dailyAgentLimit });

describe('paper tools', () => {
  it('get_paper_account gives the account and what is left of the agent limit', async () => {
    expect(await account()).toEqual({
      account: { currency: 'USD', startingBalance: 100000, cash: 100000, feeRate: 0 },
      orders: [],
      positions: [],
      fills: [],
      writable: true,
      agentLimit: { limit: 20000, usedToday: 0, left: 20000, day: '2026-01-05' },
    });
  });

  it('places, changes, cancels and closes as an agent, with numbers sent as strings', async () => {
    const bought = (await buy({ quantity: '2', takeProfit: '150' })).data.order;
    expect(bought).toMatchObject({ status: 'filled', quantity: 2, fillPrice: 100, placedBy: 'agent' });

    const resting = (await run('place_paper_order', { symbol: 'BINANCE:ethusdt', side: 'buy', type: 'limit', quantity: 1, price: '9' })).data.order;
    expect(resting).toMatchObject({ provider: 'binance', symbol: 'ETHUSDT', status: 'open', price: 9, placedBy: 'agent' });

    const moved = (await run('modify_paper_order', { id: resting.id, price: '9.5', quantity: 2 })).data.order;
    expect(moved).toMatchObject({ status: 'open', price: 9.5, quantity: 2 });
    expect((await run('cancel_paper_order', { id: resting.id })).data.order).toMatchObject({ id: resting.id, status: 'cancelled' });

    const closed = (await run('flatten_paper_position', BTC)).data.order;
    expect(closed).toMatchObject({ side: 'sell', quantity: 2, status: 'filled', placedBy: 'agent' });

    const state = await account();
    // 200 bought, 9 resting plus 10 of rise, 200 closed; the cancel gives nothing back.
    expect(state.agentLimit).toMatchObject({ usedToday: 419, left: 19581 });
    expect(state.positions).toMatchObject([{ symbol: 'BTCUSDT', quantity: 0 }]);
    expect(state.orders.every((o: { placedBy?: string }) => o.placedBy === 'agent')).toBe(true);
  });

  it('logs provider, symbol, id, status and the amount used', async () => {
    const { id } = (await run('place_paper_order', { ...BTC, side: 'buy', type: 'limit', quantity: 1, price: 90 })).data.order;
    await run('modify_paper_order', { id, price: 95 });
    await run('cancel_paper_order', { id });
    expect(logged).toEqual([
      `[mcp] place_paper_order ok (provider=binance symbol=BTCUSDT id=${id} status=open usedToday=90)`,
      `[mcp] modify_paper_order ok (id=${id} provider=binance symbol=BTCUSDT status=open usedToday=95)`,
      `[mcp] cancel_paper_order ok (id=${id} provider=binance symbol=BTCUSDT status=cancelled usedToday=95)`,
    ]);
  });

  it('returns an order over the daily limit as rejected, not as a tool error', async () => {
    await limit(150);
    await buy();
    const out = await buy();
    expect(out.isError).toBe(false);
    expect(out.data.order).toMatchObject({ status: 'rejected', rejectReason: 'order value $100 is above what is left of the daily agent limit: $100 of $150 is used today' });
    expect(logged.at(-1)).toContain('status=rejected usedToday=100');
    // A new UTC day starts from nothing.
    world.world.now += 24 * 60 * 60 * 1000;
    expect((await buy()).data.order.status).toBe('filled');
  });

  it('gives the engine’s messages for bad arguments', async () => {
    expect(await buy({ quantity: 'lots' })).toMatchObject({ isError: true, text: 'quantity must be a number above 0' });
    expect(await buy({ side: 'long' })).toMatchObject({ isError: true, text: 'side must be one of: buy, sell' });
    expect(await run('modify_paper_order', { id: 'x' })).toMatchObject({ isError: true, text: 'Nothing to change: send price, stopPrice or quantity' });
    for (const name of ['modify_paper_order', 'cancel_paper_order']) expect(await run(name)).toMatchObject({ isError: true, text: 'Missing id' });
    expect(await run('flatten_paper_position', { provider: 'binance' })).toMatchObject({ isError: true, text: 'Missing symbol' });
  });

  it('gives readable errors for an unknown id, a refused change and a save that fails', async () => {
    expect(await run('modify_paper_order', { id: 'nope', price: 1 })).toMatchObject({ isError: true, text: 'No order nope' });
    expect(await run('cancel_paper_order', { id: 'nope' })).toMatchObject({ isError: true, text: 'No order nope' });
    expect(await run('flatten_paper_position', BTC)).toMatchObject({ isError: true, text: 'No open position in BTCUSDT' });

    const { id } = (await run('place_paper_order', { ...BTC, side: 'buy', type: 'limit', quantity: 1, price: 90 })).data.order;
    expect(await run('modify_paper_order', { id, quantity: 500 })).toMatchObject({ isError: true, text: 'quantity 500 is above the max contracts per order (50)' });

    world.world.paperSaveError = 'disk full';
    expect(await run('cancel_paper_order', { id })).toMatchObject({ isError: true, text: 'The Paper account could not be saved (disk full). Check VOST_DATA_DIR.' });
    world.world.paperWritable = false;
    expect(await buy()).toMatchObject({ isError: true, text: NOT_WRITABLE });
    expect((await account()).writable).toBe(false);
  });

  it('cuts a long history to its newest entries and says so', async () => {
    await limit(1_000_000);
    for (let i = 0; i < HISTORY_ITEMS + 2; i++) {
      world.world.now += 1;
      await buy({ quantity: 0.01 });
    }
    const resting = (await run('place_paper_order', { ...BTC, side: 'buy', type: 'limit', quantity: 1, price: 90 })).data.order;
    const state = await account();
    expect(state.orders).toHaveLength(HISTORY_ITEMS + 1);
    expect(state.orders.at(-1).id).toBe(resting.id);
    expect(state.fills).toHaveLength(HISTORY_ITEMS);
    expect(state.shortened).toEqual(['orders: the newest 50 of 52 closed ones', 'fills: the newest 50 of 52']);
    const all = world.deps.trading.state();
    expect(state.fills.at(-1)).toEqual(all.fills.at(-1));
    expect(state.orders.map((o: { id: string }) => o.id)).not.toContain(all.orders[0]!.id);
  });

  it('runs over MCP only with the token', async () => {
    const call = async (access: 'granted' | 'denied') => {
      const raw = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'place_paper_order', arguments: { ...BTC, side: 'buy', type: 'market', quantity: 1 } } });
      const out = await handleMessage(raw, { version: '1', tools: world.deps, log: () => undefined, access });
      return (out as { reply: { result: { isError: boolean } } }).reply.result;
    };
    expect((await call('denied')).isError).toBe(true);
    expect(world.deps.trading.state().orders).toEqual([]);
    expect((await call('granted')).isError).toBe(false);
    expect(world.deps.trading.state().orders).toHaveLength(1);
  });
});
