import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_TRADE_SETTINGS, type PaperOrder, type PaperPosition, type TradeSettings, type TradingSnapshot } from '../../../../shared/trading.ts';
import type { ChartOrderDeps } from '../trading/chartOrders';
import { useTradeConfirm } from '../trading/confirmTrade';
import {
  endGesture,
  ladderMarkers,
  ladderOrder,
  layoutMarkers,
  markerAt,
  moveGesture,
  orderLabel,
  startGesture,
  type GestureRules,
  type LadderGeometry,
  type LadderMarker,
} from './ladderOrders';
import { ROW_HEIGHT, rowTop } from './ladderRows';
import { placeLadderOrder } from './placeLadderOrder';

const market = { provider: 'binance', symbol: 'BTCUSDT' };
const settings = (patch: Partial<TradeSettings> = {}): TradeSettings => ({ ...DEFAULT_TRADE_SETTINGS, ...patch });
const order = (id: string, patch: Partial<PaperOrder> = {}): PaperOrder => ({
  id, ...market, side: 'buy', type: 'limit', quantity: 0.5, price: 90, reduceOnly: false, status: 'open', createdAt: 1, updatedAt: 1, ...patch,
});
const position: PaperPosition = { ...market, quantity: 2, averageEntry: 100.4, cost: 200.8, realizedPnl: 0, unrealizedPnl: 0, lastPrice: 100, lastPriceAt: 1 };
const snapshot = (orders: PaperOrder[], positions: PaperPosition[] = []): TradingSnapshot => ({
  writable: true,
  account: { currency: 'USD', startingBalance: 1000, cash: 1000, feeRate: 0 },
  settings: DEFAULT_TRADE_SETTINGS,
  orders,
  fills: [],
  positions,
});

describe('ladderOrder', () => {
  const sent = (x: number, row: number, last: number | null) => {
    const o = ladderOrder(x, 200, row, 1, last);
    return `${o.side} ${o.type} ${o.price}`;
  };
  it('buys on the left half and sells on the right, never a limit through the market', () => {
    expect([sent(99, 99, 100), sent(99, 100, 100), sent(99, 101, 100)]).toEqual(['buy limit 99', 'buy limit 100', 'buy stop 101']);
    expect([sent(100, 99, 100), sent(100, 100, 100), sent(100, 101, 100)]).toEqual(['sell stop 99', 'sell limit 100', 'sell limit 101']);
  });
  it("tells by the last price itself, not by the row a grouped step puts it in", () => {
    // A buy trade at 101 sits in the ask row 102.5 of a 2.5 ladder: a buy limit there would be through the market.
    expect(ladderOrder(0, 200, 41, 2.5, 101)).toEqual({ side: 'buy', type: 'stop', price: 102.5 });
    expect(ladderOrder(150, 200, 41, 2.5, 101)).toEqual({ side: 'sell', type: 'limit', price: 102.5 });
  });
  it('takes the side from the half without a last price', () => {
    expect([sent(0, 5, null), sent(199, 5, null)]).toEqual(['buy limit 5', 'sell limit 5']);
  });
  it('is the exact price of the row, also with more than six figures', () => {
    expect(ladderOrder(0, 200, 4_970_001, 0.01, null).price).toBe(49700.01);
    expect(ladderOrder(0, 200, 9_712_345, 0.01, null).price).toBe(97123.45);
    expect(ladderOrder(0, 200, 39_881, 2.5, null).price).toBe(99702.5);
    expect(ladderOrder(0, 200, 3, 0.1, null).price).toBe(0.3);
  });
  it('is labelled with what it sends', () => {
    expect(orderLabel(ladderOrder(0, 200, 49700, 1, 50000))).toBe('Buy limit 49,700');
    expect(orderLabel(ladderOrder(150, 200, 49700, 1, 50000))).toBe('Sell stop 49,700');
  });
});

describe('placeLadderOrder', () => {
  const deps = (latest: number | null = 100) =>
    ({
      place: vi.fn(async (input) => ({ ...order('n'), ...input }) as PaperOrder),
      edit: vi.fn(),
      cancel: vi.fn(),
      latest: vi.fn(async () => latest),
      toast: vi.fn(),
    }) satisfies ChartOrderDeps;
  const place = (patch: Partial<TradeSettings>, d: ChartOrderDeps, lastPrice: number | null = 100, usd = 99) =>
    placeLadderOrder(ladderOrder(0, 200, 99, 1, lastPrice), usd, market, lastPrice, settings(patch), `$${usd}`, d);
  /** The question posted, declined; null when the order went without one. */
  const question = async (sending: Promise<void>): Promise<string | null> => {
    let text: string | null = null;
    const stop = useTradeConfirm.subscribe(({ pending }) => {
      if (!pending) return;
      text = pending.text;
      queueMicrotask(() => pending.answer(false));
    });
    await sending;
    stop();
    return text;
  };
  afterEach(() => useTradeConfirm.setState({ pending: null }));

  it('sends at once only with One-click ladder orders on and New orders off', async () => {
    const d = deps();
    expect(await question(place({ oneClickLadder: true, askNewOrders: false }, d))).toBeNull();
    expect(d.place).toHaveBeenCalledWith({ ...market, side: 'buy', type: 'limit', quantity: 1, price: 99 });
  });
  it.each([
    [true, true],
    [false, false],
    [false, true],
  ])('asks with One-click ladder orders %s and New orders %s', async (oneClickLadder, askNewOrders) => {
    const d = deps();
    expect(await question(place({ oneClickLadder, askNewOrders }, d))).toContain('at 99 or better');
    expect(d.place).not.toHaveBeenCalled();
  });
  it('always asks when the ladder has no last price, though the server has one', async () => {
    const d = deps(100);
    expect(await question(place({ oneClickLadder: true, askNewOrders: false }, d, null))).toContain('no latest price');
    expect(d.place).not.toHaveBeenCalled();
  });
  it('places nothing and says why when the size gives no quantity', async () => {
    const d = deps();
    await placeLadderOrder({ side: 'buy', type: 'limit', price: 1e12 }, 25, market, 100, settings({ askNewOrders: false }), '$25', d);
    expect(d.place).not.toHaveBeenCalled();
    expect(d.toast).toHaveBeenCalledWith('error', 'Could not place the order: $25 gives no quantity at this price.');
  });
});

describe('ladderMarkers', () => {
  const orders = [
    order('stopLimit', { type: 'stop-limit', stopPrice: 110, price: 112.4, createdAt: 3 }),
    order('stop', { side: 'sell', type: 'stop', price: undefined, stopPrice: 94.9, createdAt: 2 }),
    order('limit', { symbol: 'btcusdt', price: 94.9 }),
    order('elsewhere', { symbol: 'ETHUSDT' }),
    order('other', { provider: 'kraken' }),
    order('done', { status: 'filled' }),
    order('gone', { status: 'cancelled' }),
  ];
  const rows = (step: number, s = snapshot(orders, [position])) => ladderMarkers(s, market, step).map((m) => `${m.key} ${m.row} ${m.label}`);

  it("puts this market's open orders and position on their rows", () => {
    expect(rows(1)).toEqual([
      'position 100 Long 2',
      'limit:price 94 Limit 0.5',
      'stop:stopPrice 95 Stop 0.5',
      'stopLimit:stopPrice 110 Stop limit 0.5',
      'stopLimit:price 112 Stop limit 0.5',
    ]);
  });
  it('groups them as the book is grouped: bids down, asks up', () => {
    expect(rows(5)).toEqual([
      'position 20 Long 2',
      'limit:price 18 Limit 0.5',
      'stop:stopPrice 19 Stop 0.5',
      'stopLimit:stopPrice 22 Stop limit 0.5',
      'stopLimit:price 22 Stop limit 0.5',
    ]);
  });
  it('shows a triggered stop-limit at its limit only, and a short as Short', () => {
    const short = { ...position, quantity: -1 };
    expect(rows(1, snapshot([order('a', { type: 'stop-limit', stopPrice: 110, price: 112, triggeredAt: 2 })], [short]))).toEqual(['position 101 Short 1', 'a:price 112 Stop limit 0.5']);
    expect(ladderMarkers(null, market, 1)).toEqual([]);
  });
});

const WIDTH = 400;
const HEIGHT = 300;
const CENTER = 100;
const marker = (key: string, row: number, pressable = true): LadderMarker => ({ key, row, tone: 'up', label: 'Limit 0.5', ...(pressable ? { order: { id: key, field: 'price' as const } } : {}) });
const lay = (markers: LadderMarker[], width = WIDTH, canCancel = true) => layoutMarkers(markers, CENTER, width, HEIGHT, (t) => t.length * 6, canCancel);
const midY = (row: number) => rowTop(row, CENTER, HEIGHT) + ROW_HEIGHT / 2;

describe('marker layout and hit test', () => {
  it('stacks the markers of a row side by side from the right, clear of the price tag', () => {
    const [a, b] = lay([marker('a', 100), marker('b', 100)]);
    expect(a.x + a.width).toBeLessThanOrEqual(WIDTH);
    expect(b.x + b.width).toBeLessThan(a.x);
    const many = lay(Array.from({ length: 6 }, (_, i) => marker(`m${i}`, 100)));
    expect(Math.min(...many.map((m) => m.x))).toBeGreaterThanOrEqual(76);
    for (const [i, m] of many.entries()) expect(markerAt(many, m.cancel!.x + 1, midY(100))).toMatchObject({ part: 'cancel', marker: { key: `m${i}` } });
  });
  it('hits the "x" and the body and misses elsewhere', () => {
    const laid = lay([marker('a', 100)]);
    const [a] = laid;
    expect(markerAt(laid, a.cancel!.x + 2, midY(100))).toMatchObject({ part: 'cancel' });
    expect(markerAt(laid, a.x + 2, midY(100))).toMatchObject({ part: 'body' });
    expect(markerAt(laid, a.x - 1, midY(100))).toBeNull();
    expect(markerAt(laid, a.x + 2, midY(101))).toBeNull();
  });
  it('has no "x" on the position or while nothing can change, and leaves out rows off screen', () => {
    expect(lay([marker('p', 100, false)])[0].cancel).toBeNull();
    expect(lay([marker('a', 100)], WIDTH, false)[0].cancel).toBeNull();
    expect(lay([marker('far', 500)])).toEqual([]);
  });
});

describe('gestures', () => {
  const geometry = (patch: Partial<LadderGeometry> = {}): LadderGeometry => ({
    width: WIDTH, height: HEIGHT, center: CENTER, step: 1, lastPrice: 100, markers: lay([marker('a', 98), marker('p', 102, false)]), ...patch,
  });
  const g = geometry();
  const rules = (patch: Partial<GestureRules> = {}): GestureRules => ({ armed: true, canTrade: true, canDrag: true, ...patch });
  const left = { x: 100, y: midY(99) };
  const body = () => ({ x: g.markers[0].x + 3, y: midY(98) });
  const cross = () => ({ x: g.markers[0].cancel!.x + 3, y: midY(98) });

  it('sends the order of the pressed half and row on release', () => {
    const press = startGesture(g, left, false, rules())!;
    expect(endGesture(press, g, left, rules())).toEqual({ type: 'place', order: { side: 'buy', type: 'limit', price: 99 } });
    const right = startGesture(g, { x: 300, y: left.y }, true, rules())!;
    expect(endGesture(right, g, { x: 300, y: left.y }, rules())).toEqual({ type: 'place', order: { side: 'sell', type: 'stop', price: 99 } });
  });
  it('sends nothing with Trade off, or once it has turned off before the release', () => {
    expect(startGesture(g, left, false, rules({ armed: false }))).toBeNull();
    expect(endGesture(startGesture(g, left, false, rules())!, g, left, rules({ armed: false }))).toBeNull();
  });
  it('is no click after more than 3px, another row or another price step', () => {
    const press = startGesture(g, left, false, rules())!;
    expect(moveGesture(press, g, { x: left.x + 3, y: left.y }, rules())).toBe(press);
    expect(moveGesture(press, g, { x: left.x + 4, y: left.y }, rules())).toBeNull();
    expect(endGesture(press, g, { x: left.x, y: left.y + ROW_HEIGHT }, rules())).toBeNull();
    expect(endGesture(press, geometry({ center: CENTER + 2 }), left, rules())).toBeNull();
    expect(endGesture(press, geometry({ step: 5 }), left, rules())).toBeNull();
  });
  it('lets a finger wobble short of a row', () => {
    const tap = startGesture(g, left, true, rules())!;
    expect(moveGesture(tap, g, { x: left.x + 8, y: left.y }, rules())).toBe(tap);
    expect(moveGesture(tap, g, { x: left.x + ROW_HEIGHT, y: left.y }, rules())).toBeNull();
  });
  it('cancels from the "x" or a click on the marker, with Trade on or off, and never sends an order there', () => {
    for (const at of [body(), cross()]) {
      const press = startGesture(g, at, false, rules({ armed: false }))!;
      expect(endGesture(press, g, at, rules({ armed: false }))).toEqual({ type: 'cancel', orderId: 'a' });
    }
    expect(startGesture(g, body(), false, rules({ canTrade: false, armed: false }))).toBeNull();
  });
  it('takes a press on the position marker to nothing', () => {
    const at = { x: g.markers[1].x + 3, y: midY(102) };
    expect(endGesture(startGesture(g, at, false, rules())!, g, at, rules())).toBeNull();
  });
  it('moves an order dragged to another row, and not one put back', () => {
    const press = startGesture(g, body(), false, rules())!;
    const to = { x: body().x, y: midY(96) };
    const dragged = moveGesture(press, g, to, rules())!;
    expect(dragged).toMatchObject({ toRow: 96 });
    expect(endGesture(dragged, g, to, rules())).toEqual({ type: 'move', orderId: 'a', field: 'price', price: 96 });
    const back = moveGesture(dragged, g, body(), rules())!;
    expect(endGesture(back, g, body(), rules())).toBeNull();
  });
  it('drags nothing with dragging off or from the "x"', () => {
    const to = { x: body().x, y: midY(96) };
    const off = moveGesture(startGesture(g, body(), false, rules())!, g, to, rules({ canDrag: false }))!;
    expect(off).toMatchObject({ toRow: null });
    expect(endGesture(off, g, to, rules({ canDrag: false }))).toBeNull();
    const fromX = moveGesture(startGesture(g, cross(), false, rules())!, g, to, rules())!;
    expect(endGesture(fromX, g, to, rules())).toBeNull();
  });
});
