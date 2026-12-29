import { describe, expect, it } from 'vitest';
import { DEFAULT_TRADE_SETTINGS, type PaperFill, type PaperOrder, type PaperPosition, type TradeSettings, type TradingSnapshot } from '../../../../shared/trading.ts';
import { chartLines, dragPrice, fillBar, hitLine, LABEL_HEIGHT, layoutLines, tradeMenuItems, type ChartLine, type LaidLine } from './tradingLines';

const order = (id: string, patch: Partial<PaperOrder> = {}): PaperOrder => ({
  id, provider: 'binance', symbol: 'BTCUSDT', side: 'buy', type: 'limit', quantity: 0.5, price: 90, reduceOnly: false, status: 'open', createdAt: 1, updatedAt: 1, ...patch,
});
const position: PaperPosition = { provider: 'binance', symbol: 'BTCUSDT', quantity: 2, averageEntry: 100, cost: 200, realizedPnl: 0, unrealizedPnl: 7, lastPrice: 103.5, lastPriceAt: 1 };
const fill: PaperFill = { id: 'f', orderId: 'x', provider: 'binance', symbol: 'BTCUSDT', side: 'buy', quantity: 2, price: 100, value: 200, fee: 0, realizedPnl: 0, time: 120_000 };

const snapshot = (patch: Partial<TradingSnapshot> = {}): TradingSnapshot => ({
  writable: true,
  account: { currency: 'USD', startingBalance: 1000, cash: 1000, feeRate: 0 },
  settings: DEFAULT_TRADE_SETTINGS,
  orders: [order('a')],
  fills: [fill],
  positions: [position],
  ...patch,
});
const market = { provider: 'binance', symbol: 'BTCUSDT' };
const draw = (s: TradingSnapshot, settings: Partial<TradeSettings> = {}, last: number | null = 110, historic = false, m = market) =>
  chartLines(s, m, { ...DEFAULT_TRADE_SETTINGS, ...settings }, last, historic);
const text = (l: ChartLine) => l.segments.map((s) => s.text).join(' ');

describe('chartLines', () => {
  it("draws only the chart's (provider, symbol), ignoring case", () => {
    const rows = snapshot({
      orders: [order('a', { symbol: 'btcusdt' }), order('other-symbol', { symbol: 'ETHUSDT' }), order('other-provider', { provider: 'kraken' }), order('done', { status: 'filled' })],
      fills: [fill, { ...fill, symbol: 'ETHUSDT' }, { ...fill, provider: 'kraken' }],
      positions: [{ ...position, provider: 'kraken' }],
    });
    const got = draw(rows);
    expect(got.lines.map((l) => l.key)).toEqual(['a:price']);
    expect(got.fills).toHaveLength(1);
    expect(draw(rows, {}, 110, false, { provider: 'binance', symbol: 'btcusdt' }).lines).toHaveLength(1);
    expect(chartLines(rows, null, DEFAULT_TRADE_SETTINGS, 110, false)).toEqual({ lines: [], fills: [] });
  });

  it('draws the position, the orders, their tags and no flat position', () => {
    const got = draw(snapshot({ orders: [order('a', { side: 'sell', placedBy: 'agent' })] }));
    expect(got.lines.map(text)).toEqual(['Long 2 +20.00', 'Sell Limit 0.5 Agent']);
    expect(got.lines.map((l) => l.tone)).toEqual(['up', 'down']);
    expect(got.lines[0].price).toBe(100);
    expect(draw(snapshot({ positions: [{ ...position, quantity: -2 }] })).lines.map(text)[0]).toBe('Short 2 -20.00');
    expect(draw(snapshot({ positions: [{ ...position, quantity: 0 }], orders: [] })).lines).toEqual([]);
  });

  it('hides each kind by its Show on chart toggle, and showPnl only the PnL', () => {
    const all = snapshot();
    expect(draw(all, { showOrders: false }).lines.map((l) => l.key)).toEqual(['position']);
    expect(draw(all, { showPositions: false }).lines.map((l) => l.key)).toEqual(['a:price']);
    expect(draw(all, { showFills: false }).fills).toEqual([]);
    expect(draw(all, { showFills: false }).lines).toHaveLength(2);
    expect(draw(all, { showPnl: false }).lines.map(text)[0]).toBe('Long 2');
  });

  it('draws two lines for a stop-limit until it triggers, each with its own field', () => {
    const stopLimit = order('s', { type: 'stop-limit', price: 111, stopPrice: 110 });
    const lines = (o: PaperOrder) => draw(snapshot({ orders: [o], positions: [] })).lines.map((l) => [l.order!.field, l.price]);
    expect(lines(stopLimit)).toEqual([['stopPrice', 110], ['price', 111]]);
    expect(lines({ ...stopLimit, triggeredAt: 5 })).toEqual([['price', 111]]);
    expect(lines(order('t', { type: 'stop', price: undefined, stopPrice: 95 }))).toEqual([['stopPrice', 95]]);
  });

  it("works the PnL out from the last close, and takes the server's in replay or without bars", () => {
    const pnl = (last: number | null, historic: boolean) => text(draw(snapshot(), {}, last, historic).lines[0]);
    expect(pnl(110, false)).toBe('Long 2 +20.00');
    expect(pnl(110, true)).toBe('Long 2 +7.00');
    expect(pnl(null, false)).toBe('Long 2 +7.00');
  });
});

/** A linear scale: price 100 at y 100, one pixel a unit, upwards. */
const toY = (price: number) => 200 - price;
const measure = (t: string) => t.length * 6;
const lay = (lines: ChartLine[], canCancel = true) => layoutLines(lines, toY, 800, measure, canCancel);

describe('layoutLines and hitLine', () => {
  const lines = draw(snapshot({ orders: [order('a', { price: 40 })] })).lines;
  const laid = lay(lines);
  const orderLine = laid[1];
  const at = (x: number, y: number, l: LaidLine[] = laid) => hitLine(l, x, y, 800);

  it('puts each line at its price with its label and, on orders only, a cancel box', () => {
    expect(laid.map((l) => l.y)).toEqual([100, 160]);
    expect(orderLine.label).toMatchObject({ x: 8, y: 160 - LABEL_HEIGHT / 2, height: LABEL_HEIGHT });
    expect(laid[0].cancel).toBeNull();
    expect(orderLine.cancel!.x + orderLine.cancel!.width).toBe(orderLine.label.x + orderLine.label.width);
    expect(lay(lines, false)[1].cancel).toBeNull();
    expect(layoutLines(lines, () => null, 800, measure)).toEqual([]);
  });

  it('hits a line within 4 px, not at 5', () => {
    expect(at(500, 164)).toEqual({ orderId: 'a', field: 'price', part: 'line' });
    expect(at(500, 156)).toEqual({ orderId: 'a', field: 'price', part: 'line' });
    expect(at(500, 165)).toBeNull();
    expect(at(500, 155)).toBeNull();
    expect(at(-1, 160)).toBeNull();
    expect(at(800, 160)).toBeNull();
  });

  it('takes the whole label, and tells the cancel box from the line', () => {
    expect(at(orderLine.label.x + 2, 168)?.part).toBe('line');
    const c = orderLine.cancel!;
    expect(at(c.x + c.width / 2, c.y + c.height / 2)?.part).toBe('cancel');
    expect(at(c.x + c.width / 2, c.y + 1)?.part).toBe('cancel');
    expect(at(c.x + c.width / 2, c.y + c.height / 2, lay(lines, false))?.part).toBe('line');
  });

  it('never takes the position line, nor a line that is hidden', () => {
    expect(at(500, 100)).toBeNull();
    expect(at(20, 100)).toBeNull();
    expect(at(500, 160, lay(draw(snapshot({ orders: [order('a', { price: 40 })] }), { showOrders: false }).lines))).toBeNull();
  });

  it('takes the nearer of two close lines and keeps their labels apart', () => {
    const two = lay(draw(snapshot({ positions: [], orders: [order('a', { price: 40 }), order('b', { price: 45, createdAt: 2 })] })).lines);
    expect(hitLine(two, 500, 159, 800)?.orderId).toBe('a');
    expect(hitLine(two, 500, 156, 800)?.orderId).toBe('b');
    const [x, y] = two.map((l) => l.label);
    expect(x.x + x.width < y.x || y.x + y.width < x.x).toBe(true);
    // No room beside: back at the left.
    const narrow = layoutLines(two.map((l) => l.line), toY, 150, measure);
    expect(narrow.map((l) => l.label.x)).toEqual([8, 8]);
  });
});

describe('dragPrice', () => {
  const fromY = (y: number) => 200 - y + 0.123456;
  it("rounds to the chart's precision", () => {
    expect(dragPrice(50, fromY, 2, 400)).toBe(150.12);
    expect(dragPrice(50, fromY, 4, 400)).toBe(150.1235);
  });
  it('is null off the pane, without a price and at or below zero', () => {
    expect(dragPrice(-1, fromY, 2, 400)).toBeNull();
    expect(dragPrice(401, fromY, 2, 400)).toBeNull();
    expect(dragPrice(50, () => null, 2, 400)).toBeNull();
    expect(dragPrice(300, fromY, 2, 400)).toBeNull();
  });
});

describe('fillBar', () => {
  const times = [60, 120, 180];
  it('gives the bar that holds the fill', () => {
    expect(fillBar(60_000, times, 240_000)).toBe(60);
    expect(fillBar(179_999, times, 240_000)).toBe(120);
    expect(fillBar(239_999, times, 240_000)).toBe(180);
  });
  it('is null before the first bar, after the end of the last and without bars', () => {
    expect(fillBar(59_999, times, 240_000)).toBeNull();
    expect(fillBar(240_000, times, 240_000)).toBeNull();
    expect(fillBar(100_000, [], 0)).toBeNull();
  });
});

describe('tradeMenuItems', () => {
  const names = (price: number, last: number | null) => tradeMenuItems(price, last).map((i) => `${i.side} ${i.type}`);
  it('offers the two orders that would wait at the price', () => {
    expect(names(90, 100)).toEqual(['buy limit', 'sell stop']);
    expect(names(110, 100)).toEqual(['sell limit', 'buy stop']);
  });
  it('offers all four without a last close', () => {
    expect(names(90, null)).toEqual(['buy limit', 'sell limit', 'buy stop', 'sell stop']);
  });
});
