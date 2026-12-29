/**
 * The Paper account engine: validation, guards, fills and the money arithmetic.
 * Pure: no I/O and no clock. Every function returns a new state and never
 * changes the objects of the one it was given.
 */
import {
  CLOSE_SLIPPAGE_CAP_PCT,
  DEFAULT_STARTING_BALANCE,
  DEFAULT_TRADE_SETTINGS,
  farThrough,
  FILL_SOUNDS,
  ORDER_SIDES,
  ORDER_TYPES,
  THROUGH_LIMIT_PCT,
  type OrderOrigin,
  type OrderSide,
  type OrderType,
  type PaperOrder,
  type PaperOrderEdit,
  type PaperOrderInput,
  type PaperPosition,
  type TradeSettings,
  type TradingState,
} from '../../shared/trading.ts';
import { InputError } from '../providers/errors.ts';

export { InputError };

/** Closed orders and fills kept, newest first to go last. */
export const MAX_HISTORY = 1000;
export const MAX_OPEN_ORDERS = 500;
/** How old a price may be and still fill a market order. */
export const FRESH_MS = 30_000;
/** Above this a double no longer holds 8 decimals reliably. */
export const MAX_STARTING_BALANCE = 10_000_000;
const MAX_SYMBOL = 40;

export class NotFoundOrderError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NotFoundOrderError';
  }
}

/** The change is understood but the account or its settings forbid it. */
export class RefusedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RefusedError';
  }
}

/** The one rounding of money and quantities: 8 decimals, never -0. */
export const money = (n: number): number => Number(n.toFixed(8)) || 0;

export interface Quote {
  price: number;
  time: number;
}

export interface Env {
  now: number;
  newId: () => string;
}

export interface OrderEnv extends Env {
  /** The latest price of the order's market, however old; null when none. */
  quote: Quote | null;
  /** Set when an agent asks: the order is marked and counts against the daily agent limit. */
  origin?: OrderOrigin;
}

export function newState(startingBalance = DEFAULT_STARTING_BALANCE, feeRate = 0, settings: TradeSettings = DEFAULT_TRADE_SETTINGS): TradingState {
  return { account: { currency: 'USD', startingBalance, cash: startingBalance, feeRate }, orders: [], fills: [], positions: [], settings };
}

/* -------------------------------- parsing -------------------------------- */

export function record(body: unknown): Record<string, unknown> {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InputError('Body must be a JSON object');
  return body as Record<string, unknown>;
}

function positive(v: unknown, name: string): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) throw new InputError(`${name} must be a number above 0`);
  return v;
}

function quantityOf(v: unknown): number {
  const q = money(positive(v, 'quantity'));
  if (q <= 0) throw new InputError('quantity must be at least 0.00000001');
  return q;
}

function flag(v: unknown, name: string): boolean {
  if (v === undefined) return false;
  if (typeof v !== 'boolean') throw new InputError(`${name} must be true or false`);
  return v;
}

/** `{ provider, symbol }` of a body; the symbol upper-cased like the alerts. */
export function parseMarket(body: unknown): { provider: string; symbol: string } {
  const b = record(body);
  if (typeof b.provider !== 'string' || !b.provider) throw new InputError('Missing provider');
  const symbol = typeof b.symbol === 'string' ? b.symbol.trim().toUpperCase() : '';
  if (!symbol) throw new InputError('Missing symbol');
  if (symbol.length > MAX_SYMBOL || b.provider.length > MAX_SYMBOL) throw new InputError(`provider and symbol must be at most ${MAX_SYMBOL} characters`);
  return { provider: b.provider, symbol };
}

/** Body of flatten and reverse. */
export function parsePositionRequest(body: unknown): { provider: string; symbol: string; referencePrice?: number } {
  const { referencePrice } = record(body);
  return { ...parseMarket(body), ...(referencePrice !== undefined && referencePrice !== null ? { referencePrice: positive(referencePrice, 'referencePrice') } : {}) };
}

export function parseOrderInput(body: unknown): PaperOrderInput {
  const b = record(body);
  const market = parseMarket(b);
  if (!ORDER_SIDES.includes(b.side as OrderSide)) throw new InputError(`side must be one of: ${ORDER_SIDES.join(', ')}`);
  if (!ORDER_TYPES.includes(b.type as OrderType)) throw new InputError(`type must be one of: ${ORDER_TYPES.join(', ')}`);
  const type = b.type as OrderType;
  const input: PaperOrderInput = { ...market, side: b.side as OrderSide, type, quantity: quantityOf(b.quantity), reduceOnly: flag(b.reduceOnly, 'reduceOnly'), confirmed: flag(b.confirmed, 'confirmed') };
  if (type === 'limit' || type === 'stop-limit') input.price = positive(b.price, 'price');
  if (type === 'stop' || type === 'stop-limit') input.stopPrice = positive(b.stopPrice, 'stopPrice');
  for (const key of ['takeProfit', 'stopLoss', 'referencePrice'] as const) {
    if (b[key] !== undefined && b[key] !== null) input[key] = positive(b[key], key);
  }
  if (input.reduceOnly && (input.takeProfit !== undefined || input.stopLoss !== undefined)) throw new InputError('takeProfit and stopLoss cannot be attached to a reduce-only order');
  return input;
}

export function parseOrderEdit(body: unknown): PaperOrderEdit {
  const b = record(body);
  const edit: PaperOrderEdit = { confirmed: flag(b.confirmed, 'confirmed') };
  if (b.price !== undefined) edit.price = positive(b.price, 'price');
  if (b.stopPrice !== undefined) edit.stopPrice = positive(b.stopPrice, 'stopPrice');
  if (b.quantity !== undefined) edit.quantity = quantityOf(b.quantity);
  if (edit.price === undefined && edit.stopPrice === undefined && edit.quantity === undefined) throw new InputError('Nothing to change: send price, stopPrice or quantity');
  return edit;
}

type Check = (v: unknown) => boolean;
const bool: Check = (v) => typeof v === 'boolean';
const above0: Check = (v) => typeof v === 'number' && Number.isFinite(v) && v > 0;
const list = (length?: number): Check => (v) => Array.isArray(v) && (length === undefined ? v.length >= 1 && v.length <= 10 : v.length === length) && v.every(above0);

const SETTING_CHECKS: Record<keyof TradeSettings, [Check, string]> = {
  askNewOrders: [bool, 'true or false'],
  askChanges: [bool, 'true or false'],
  askCancels: [bool, 'true or false'],
  askFlatten: [bool, 'true or false'],
  maxContracts: [above0, 'a number above 0'],
  maxMicroContracts: [above0, 'a number above 0'],
  attachedExitsFollow: [bool, 'true or false'],
  maxOrderValue: [(v) => v === null || above0(v), 'a number above 0, or null for no limit'],
  dailyAgentLimit: [(v) => v === 0 || above0(v), 'a number, 0 or above'],
  slippageCapPct: [(v) => above0(v) && (v as number) <= 100, 'a percentage above 0, at most 100'],
  soundOnFill: [bool, 'true or false'],
  fillSound: [(v) => (FILL_SOUNDS as readonly unknown[]).includes(v), `one of: ${FILL_SOUNDS.join(', ')}`],
  soundVolume: [(v) => typeof v === 'number' && v >= 0 && v <= 1, 'a number from 0 to 1'],
  keepTradingKey: [bool, 'true or false'],
  pauseOneClickMinutes: [above0, 'a number above 0'],
  sizePresets: [list(4), 'four numbers above 0'],
  futuresSizePresets: [list(), 'one to ten numbers above 0'],
  dragOrderLine: [bool, 'true or false'],
  quickTradePill: [bool, 'true or false'],
  oneClickLadder: [bool, 'true or false'],
  showOrders: [bool, 'true or false'],
  showPositions: [bool, 'true or false'],
  showFills: [bool, 'true or false'],
  showPnl: [bool, 'true or false'],
};

/** `current` with the keys of `body` applied; unknown keys are dropped, a bad value is refused. */
export function parseSettings(body: unknown, current: TradeSettings): TradeSettings {
  const b = record(body);
  const next: Record<string, unknown> = { ...current };
  for (const [key, [ok, expected]] of Object.entries(SETTING_CHECKS)) {
    if (b[key] === undefined) continue;
    if (!ok(b[key])) throw new InputError(`${key} must be ${expected}`);
    next[key] = b[key];
  }
  return next as unknown as TradeSettings;
}

export function parseStartingBalance(body: unknown): number {
  const v = record(body).startingBalance;
  if (v === undefined) return DEFAULT_STARTING_BALANCE;
  const n = money(positive(v, 'startingBalance'));
  if (n <= 0 || n > MAX_STARTING_BALANCE) throw new InputError(`startingBalance must be above 0 and at most ${MAX_STARTING_BALANCE}`);
  return n;
}

/* --------------------------------- state --------------------------------- */

/** A copy whose lists can be changed; the objects in them are replaced, never mutated. */
const draftOf = (s: TradingState): TradingState => ({ ...s, account: { ...s.account }, orders: [...s.orders], fills: [...s.fills], positions: [...s.positions] });

/* ------------------------------ agent limit ------------------------------ */

const utcDay = (now: number): string => new Date(now).toISOString().slice(0, 10);

/** What agent orders have used of the daily agent limit on the UTC day of `now`. */
export const agentUsed = (state: TradingState, now: number): number => (state.agentUsage?.day === utcDay(now) ? state.agentUsage.value : 0);

export function agentLimit(state: TradingState, now: number): { limit: number; usedToday: number; left: number; day: string } {
  const limit = state.settings.dailyAgentLimit;
  const usedToday = agentUsed(state, now);
  return { limit, usedToday, left: Math.max(0, money(limit - usedToday)), day: utcDay(now) };
}

function countAgentUse(draft: TradingState, value: number, now: number): void {
  if (value > 0) draft.agentUsage = { day: utcDay(now), value: money(agentUsed(draft, now) + value) };
}

type Market = { provider: string; symbol: string };
const same = (a: Market, b: Market): boolean => a.provider === b.provider && a.symbol === b.symbol;

const positionOf = (s: TradingState, m: Market): PaperPosition =>
  s.positions.find((p) => same(p, m)) ?? { provider: m.provider, symbol: m.symbol, quantity: 0, averageEntry: 0, cost: 0, realizedPnl: 0, unrealizedPnl: 0, lastPrice: null, lastPriceAt: null };

function putPosition(draft: TradingState, position: PaperPosition): void {
  const i = draft.positions.findIndex((p) => same(p, position));
  if (i < 0) draft.positions.push(position);
  else draft.positions[i] = position;
}

function patchOrder(draft: TradingState, id: string, patch: Partial<PaperOrder>, env: Env): void {
  const i = draft.orders.findIndex((o) => o.id === id);
  draft.orders[i] = { ...draft.orders[i], ...patch, updatedAt: env.now };
}

const unrealized = (quantity: number, cost: number, price: number | null): number =>
  quantity === 0 || price === null ? 0 : money(quantity > 0 ? money(quantity * price) - cost : cost - money(-quantity * price));

/** Sets the last price of the market's position, if there is one. True when it changed. */
function mark(draft: TradingState, m: Market, price: number, now: number): boolean {
  const i = draft.positions.findIndex((p) => same(p, m));
  if (i < 0) return false;
  const p = draft.positions[i];
  // A flat position needs no price; an unchanged one is only re-stamped.
  if (p.quantity === 0) return false;
  draft.positions[i] = { ...p, lastPrice: price, lastPriceAt: now, unrealizedPnl: unrealized(p.quantity, p.cost, price) };
  return p.lastPrice !== price;
}

/** Drops the oldest closed orders and fills beyond the history cap. */
function trim(draft: TradingState): TradingState {
  let extra = draft.orders.filter((o) => o.status !== 'open').length - MAX_HISTORY;
  if (extra > 0) {
    // Oldest by last change, so an order that rested for months and just filled stays.
    const gone = new Set(
      draft.orders
        .filter((o) => o.status !== 'open')
        .sort((a, b) => a.updatedAt - b.updatedAt)
        .slice(0, extra)
        .map((o) => o.id),
    );
    draft.orders = draft.orders.filter((o) => !gone.has(o.id));
  }
  extra = draft.fills.length - MAX_HISTORY;
  if (extra > 0) draft.fills = draft.fills.slice(extra);
  return draft;
}

/* --------------------------------- fills --------------------------------- */

/** True when the order only makes the position smaller. */
const closes = (position: PaperPosition, side: OrderSide, quantity: number, reduceOnly: boolean): boolean =>
  reduceOnly || (side === 'sell' ? position.quantity >= quantity : -position.quantity >= quantity);

/** What filling `quantity` at `price` does to the position and the cash. */
function plan(account: TradingState['account'], position: PaperPosition, side: OrderSide, quantity: number, price: number) {
  const sign = side === 'buy' ? 1 : -1;
  const held = Math.abs(position.quantity);
  const closing = position.quantity * sign < 0 ? Math.min(held, quantity) : 0;
  const opening = money(quantity - closing);
  const value = money(quantity * price);
  const fee = money(value * account.feeRate);

  // Average-entry accounting on the entry value, so no rounding is ever lost: a full close releases all of it.
  const released = closing === 0 ? 0 : closing === held ? position.cost : money((position.cost * closing) / held);
  const closedValue = money(closing * price);
  const realized = closing === 0 ? 0 : money(position.quantity > 0 ? closedValue - released : released - closedValue);
  const openedValue = money(value - closedValue);
  const cash = money(account.cash + released + realized - openedValue - fee);

  const next = money(position.quantity + sign * quantity);
  const cost = next === 0 ? 0 : money(position.cost - released + openedValue);
  return { opening, value, fee, realized, cash, quantity: next, cost };
}

const NO_CASH = 'not enough cash (no leverage)';

/** Fills an open order at `price`, or ends it when it can no longer be filled. */
function fill(draft: TradingState, order: PaperOrder, price: number, env: Env): void {
  const position = positionOf(draft, order);
  let quantity = order.quantity;
  if (order.reduceOnly) {
    const reducible = order.side === 'sell' ? position.quantity : -position.quantity;
    if (reducible <= 0) return patchOrder(draft, order.id, { status: 'cancelled', rejectReason: 'no position to reduce' }, env);
    quantity = Math.min(quantity, reducible);
  }
  const result = plan(draft.account, position, order.side, quantity, price);
  if (result.opening > 0 && result.cash < 0) return patchOrder(draft, order.id, { status: 'rejected', rejectReason: NO_CASH }, env);

  draft.account.cash = result.cash;
  putPosition(draft, {
    ...position,
    quantity: result.quantity,
    cost: result.cost,
    averageEntry: result.quantity === 0 ? 0 : result.cost / Math.abs(result.quantity),
    realizedPnl: money(position.realizedPnl + result.realized),
    unrealizedPnl: unrealized(result.quantity, result.cost, price),
    lastPrice: price,
    lastPriceAt: env.now,
  });
  draft.fills.push({ id: env.newId(), orderId: order.id, provider: order.provider, symbol: order.symbol, side: order.side, quantity, price, value: result.value, fee: result.fee, realizedPnl: result.realized, time: env.now });
  patchOrder(draft, order.id, { status: 'filled', quantity, filledAt: env.now, fillPrice: price }, env);

  if (order.ocoId) {
    for (const o of draft.orders.filter((o) => o.status === 'open' && o.ocoId === order.ocoId)) patchOrder(draft, o.id, { status: 'cancelled', rejectReason: 'the other exit filled' }, env);
  }
  if (result.opening > 0) attachExits(draft, order, result.opening, env);
  followPosition(draft, order, env);
}

/** The take-profit and stop-loss of a filled entry become linked reduce-only orders. */
function attachExits(draft: TradingState, entry: PaperOrder, quantity: number, env: Env): void {
  const ocoId = entry.takeProfit !== undefined && entry.stopLoss !== undefined ? env.newId() : undefined;
  const exit = (type: 'limit' | 'stop', at: number): void => {
    draft.orders.push({
      id: env.newId(),
      provider: entry.provider,
      symbol: entry.symbol,
      side: entry.side === 'buy' ? 'sell' : 'buy',
      type,
      quantity,
      ...(type === 'limit' ? { price: at } : { stopPrice: at }),
      reduceOnly: true,
      parentId: entry.id,
      ...(entry.placedBy ? { placedBy: entry.placedBy } : {}),
      ...(ocoId ? { ocoId } : {}),
      status: 'open',
      createdAt: env.now,
      updatedAt: env.now,
    });
  };
  // The stop first: when one price satisfies both, the protective exit wins.
  if (entry.stopLoss !== undefined) exit('stop', entry.stopLoss);
  if (entry.takeProfit !== undefined) exit('limit', entry.takeProfit);
}

/** Cancels exits with nothing left to close, and shrinks the others to the position when the setting says so. */
function followPosition(draft: TradingState, market: Market, env: Env): void {
  const { quantity } = positionOf(draft, market);
  for (const o of draft.orders.filter((o) => o.status === 'open' && o.parentId && same(o, market))) {
    const reducible = o.side === 'sell' ? quantity : -quantity;
    if (reducible <= 0) patchOrder(draft, o.id, { status: 'cancelled', rejectReason: 'position closed' }, env);
    else if (draft.settings.attachedExitsFollow && o.quantity > reducible) patchOrder(draft, o.id, { quantity: reducible }, env);
  }
}

const reached = (side: OrderSide, price: number, stop: number): boolean => (side === 'buy' ? price >= stop : price <= stop);
const marketable = (side: OrderSide, price: number, limit: number): boolean => (side === 'buy' ? price <= limit : price >= limit);

/** Lets every open order of the market act on `price`, oldest first. True when an order changed. */
function match(draft: TradingState, market: Market, price: number, env: Env): boolean {
  let changed = false;
  // One action at a time: a fill may cancel, shrink or add orders.
  for (;;) {
    let acted = false;
    for (const o of draft.orders) {
      if (o.status !== 'open' || !same(o, market)) continue;
      const waitsForStop = o.type === 'stop' || (o.type === 'stop-limit' && o.triggeredAt === undefined);
      if (waitsForStop) {
        if (!reached(o.side, price, o.stopPrice!)) continue;
        if (o.type === 'stop') fill(draft, o, price, env);
        else patchOrder(draft, o.id, { triggeredAt: env.now }, env);
      } else if (o.type !== 'market' && marketable(o.side, price, o.price!)) {
        fill(draft, o, o.price!, env);
      } else continue;
      acted = changed = true;
      break;
    }
    if (!acted) break;
  }
  if (changed) mark(draft, market, price, env.now);
  return changed;
}

export interface PriceResult {
  state: TradingState;
  /** `orders`: an order or the cash changed; `price`: only a position's price did. */
  changed: 'none' | 'price' | 'orders';
}

/** A price was seen for the market. */
export function onPrice(state: TradingState, market: Market, price: number, env: Env): PriceResult {
  const draft = draftOf(state);
  const marked = mark(draft, market, price, env.now);
  if (match(draft, market, price, env)) return { state: trim(draft), changed: 'orders' };
  return { state: draft, changed: marked ? 'price' : 'none' };
}

/** Only shows the price on the position: for an account that cannot be saved, where nothing may fill. */
export function markPrice(state: TradingState, market: Market, price: number, now: number): PriceResult {
  const draft = draftOf(state);
  return { state: draft, changed: mark(draft, market, price, now) ? 'price' : 'none' };
}

/* -------------------------------- actions -------------------------------- */

export interface OrderResult {
  state: TradingState;
  order: PaperOrder;
}

const fresh = (env: OrderEnv): number | null => (env.quote && env.now - env.quote.time <= FRESH_MS ? env.quote.price : null);

interface Guarded {
  side: OrderSide;
  type: OrderType;
  quantity: number;
  price?: number;
  stopPrice?: number;
  reduceOnly: boolean;
  takeProfit?: number;
  stopLoss?: number;
  referencePrice?: number;
  confirmed?: boolean;
}

/** The price an order is expected to fill at. A market order needs `last`. */
const expectedPrice = (o: Pick<Guarded, 'type' | 'price' | 'stopPrice'>, last: number | null): number => (o.type === 'market' ? last! : o.type === 'stop' ? o.stopPrice! : o.price!);

const orderValue = (o: Pick<Guarded, 'type' | 'quantity' | 'price' | 'stopPrice'>, last: number | null): number => money(o.quantity * expectedPrice(o, last));

/** How much of the daily agent limit an order takes: its value, or for a changed order (`was`) the rise in it. */
const agentCost = (o: Guarded, last: number | null, was?: PaperOrder): number => (was ? Math.max(0, money(orderValue(o, last) - orderValue(was, last))) : orderValue(o, last));

/**
 * Whether an order can only make the position smaller, counting the other resting orders that could fill
 * before it: without that, several "closing" orders over one position would open the other way past the
 * daily agent limit.
 */
function onlyCloses(state: TradingState, market: Market, o: Guarded, was?: PaperOrder): boolean {
  const resting =
    o.type === 'market'
      ? 0
      : state.orders
          .filter((r) => r.status === 'open' && r.id !== was?.id && !r.reduceOnly && r.side === o.side && same(r, market))
          .reduce((sum, r) => money(sum + r.quantity), 0);
  return closes(positionOf(state, market), o.side, money(o.quantity + resting), o.reduceOnly);
}

/**
 * Why the settings or the account forbid this order, or null. `flatten` closes
 * a whole position, so the size limits never stand in its way. `was` is the
 * order being changed.
 */
function refusal(state: TradingState, market: Market, o: Guarded, env: OrderEnv, flatten = false, was?: PaperOrder): string | null {
  const { settings } = state;
  const position = positionOf(state, market);
  const last = fresh(env);
  if (o.reduceOnly && (o.side === 'sell' ? position.quantity <= 0 : position.quantity >= 0)) return 'no position to reduce';
  if (!flatten && o.quantity > settings.maxContracts) return `quantity ${o.quantity} is above the max contracts per order (${settings.maxContracts})`;
  if (o.type === 'market' && last === null) return 'no fresh price';
  if (o.type === 'limit' && last === null && !o.confirmed) return 'no fresh price to check the limit against: confirmation needed';

  if (!o.confirmed && farThrough(o.side, o.type, o.price, last, o.stopPrice)) {
    return `limit is more than ${THROUGH_LIMIT_PCT}% through the ${o.type === 'limit' ? 'market' : 'stop price'}: confirmation needed`;
  }

  const at = expectedPrice(o, last);
  const sign = o.side === 'buy' ? 1 : -1;
  if (o.takeProfit !== undefined && (o.takeProfit - at) * sign <= 0) return `take-profit must be ${sign > 0 ? 'above' : 'below'} the entry price`;
  if (o.stopLoss !== undefined && (at - o.stopLoss) * sign <= 0) return `stop-loss must be ${sign > 0 ? 'below' : 'above'} the entry price`;

  const closing = flatten || closes(position, o.side, o.quantity, o.reduceOnly);
  if (!closing && settings.maxOrderValue !== null && money(o.quantity * at) > settings.maxOrderValue) {
    return `order value is above the max order value ($${settings.maxOrderValue})`;
  }
  if (env.origin === 'agent' && !flatten && !onlyCloses(state, market, o, was)) {
    const cost = agentCost(o, last, was);
    const used = agentUsed(state, env.now);
    if (cost > 0 && money(used + cost) > settings.dailyAgentLimit) {
      return `${was ? 'the added order value' : 'order value'} $${cost} is above what is left of the daily agent limit: $${used} of $${settings.dailyAgentLimit} is used today`;
    }
  }
  if (o.type === 'market' && o.referencePrice !== undefined) {
    const cap = closing ? CLOSE_SLIPPAGE_CAP_PCT : settings.slippageCapPct;
    if ((at - o.referencePrice) * sign > money((o.referencePrice * cap) / 100)) return `price ${at} is beyond the ${cap}% slippage cap from ${o.referencePrice}`;
  }
  if (!closing) {
    const result = plan(state.account, position, o.side, o.quantity, at);
    if (result.opening > 0 && result.cash < 0) return NO_CASH;
  }
  return null;
}

/** Records the order, refused or open, and lets it act on a fresh price. */
function submit(state: TradingState, market: Market, input: Guarded, reason: string | null, env: OrderEnv): OrderResult {
  const draft = draftOf(state);
  const id = env.newId();
  const order: PaperOrder = {
    id,
    provider: market.provider,
    symbol: market.symbol,
    side: input.side,
    type: input.type,
    quantity: input.quantity,
    ...(input.price !== undefined ? { price: input.price } : {}),
    ...(input.stopPrice !== undefined ? { stopPrice: input.stopPrice } : {}),
    reduceOnly: input.reduceOnly,
    ...(input.takeProfit !== undefined ? { takeProfit: input.takeProfit } : {}),
    ...(input.stopLoss !== undefined ? { stopLoss: input.stopLoss } : {}),
    status: reason ? 'rejected' : 'open',
    ...(reason ? { rejectReason: reason } : {}),
    createdAt: env.now,
    updatedAt: env.now,
    ...(env.origin ? { placedBy: env.origin } : {}),
  };
  draft.orders.push(order);
  const last = fresh(env);
  if (!reason && last !== null) {
    if (order.type === 'market') fill(draft, order, last, env);
    match(draft, market, last, env);
  }
  const done = draft.orders.find((o) => o.id === id)!;
  if (env.origin === 'agent' && done.status !== 'rejected') countAgentUse(draft, agentCost(input, last), env.now);
  return { state: trim(draft), order: done };
}

/** `offered` is false for a provider the server has no prices for. */
export function placeOrder(state: TradingState, input: PaperOrderInput, offered: boolean, env: OrderEnv): OrderResult {
  const order: Guarded = { ...input, reduceOnly: input.reduceOnly ?? false };
  const reason = !offered
    ? `the server does not offer the provider "${input.provider}"`
    : state.orders.filter((o) => o.status === 'open').length >= MAX_OPEN_ORDERS
      ? `at most ${MAX_OPEN_ORDERS} orders can be open`
      : refusal(state, input, order, env);
  return submit(state, input, order, reason, env);
}

export function openOrder(state: TradingState, id: string): PaperOrder {
  const order = state.orders.find((o) => o.id === id);
  if (!order) throw new NotFoundOrderError(`No order ${id}`);
  if (order.status !== 'open') throw new RefusedError(`The order is already ${order.status}`);
  return order;
}

/** A refused change leaves the order as it was. */
export function modifyOrder(state: TradingState, id: string, edit: PaperOrderEdit, env: OrderEnv): OrderResult {
  const order = openOrder(state, id);
  if (edit.price !== undefined && order.type !== 'limit' && order.type !== 'stop-limit') throw new InputError(`A ${order.type} order has no limit price`);
  if (edit.stopPrice !== undefined && order.type !== 'stop' && !(order.type === 'stop-limit' && order.triggeredAt === undefined)) {
    throw new InputError('This order has no stop price to change');
  }
  const changes = {
    ...(edit.price !== undefined ? { price: edit.price } : {}),
    ...(edit.stopPrice !== undefined ? { stopPrice: edit.stopPrice } : {}),
    ...(edit.quantity !== undefined ? { quantity: edit.quantity } : {}),
  };
  const next = { ...order, ...changes };
  // A stop-limit that already triggered is a resting limit. Exits keep their prices as set.
  const type: OrderType = next.type === 'stop-limit' && next.triggeredAt !== undefined ? 'limit' : next.type;
  const exits = next.takeProfit !== undefined || next.stopLoss !== undefined;
  const wanted: Guarded = { ...next, type, confirmed: edit.confirmed, ...(exits ? {} : { takeProfit: undefined, stopLoss: undefined }) };
  const reason = refusal(state, order, wanted, env, false, { ...order, type });
  if (reason) throw new RefusedError(reason);
  const draft = draftOf(state);
  if (env.origin === 'agent') countAgentUse(draft, agentCost(wanted, fresh(env), { ...order, type }), env.now);
  patchOrder(draft, id, changes, env);
  followPosition(draft, order, env);
  const last = fresh(env);
  if (last !== null) match(draft, order, last, env);
  return { state: trim(draft), order: draft.orders.find((o) => o.id === id)! };
}

export function cancelOrder(state: TradingState, id: string, env: Env): OrderResult {
  openOrder(state, id);
  const draft = draftOf(state);
  patchOrder(draft, id, { status: 'cancelled' }, env);
  return { state: trim(draft), order: draft.orders.find((o) => o.id === id)! };
}

/** Cancels every open order, or those of one symbol (of one provider when given). */
export function cancelAll(state: TradingState, filter: { provider?: string; symbol?: string }, env: Env): { state: TradingState; cancelled: number } {
  const ids = state.orders
    .filter((o) => o.status === 'open' && (!filter.provider || o.provider === filter.provider) && (!filter.symbol || o.symbol === filter.symbol))
    .map((o) => o.id);
  if (ids.length === 0) return { state, cancelled: 0 };
  const draft = draftOf(state);
  for (const id of ids) patchOrder(draft, id, { status: 'cancelled' }, env);
  return { state: trim(draft), cancelled: ids.length };
}

function held(state: TradingState, market: Market): PaperPosition {
  const position = positionOf(state, market);
  if (position.quantity === 0) throw new NotFoundOrderError(`No open position in ${market.symbol}`);
  return position;
}

/** Market-closes the position. */
export function flatten(state: TradingState, market: Market & { referencePrice?: number }, env: OrderEnv): OrderResult {
  const { quantity } = held(state, market);
  const order: Guarded = { side: quantity > 0 ? 'sell' : 'buy', type: 'market', quantity: Math.abs(quantity), reduceOnly: true, referencePrice: market.referencePrice };
  return submit(state, market, order, refusal(state, market, order, env, true), env);
}

/** A market order of twice the position, so it ends the same size the other way. */
export function reverse(state: TradingState, market: Market & { referencePrice?: number }, env: OrderEnv): OrderResult {
  const { quantity } = held(state, market);
  const order: Guarded = { side: quantity > 0 ? 'sell' : 'buy', type: 'market', quantity: money(Math.abs(quantity) * 2), reduceOnly: false, referencePrice: market.referencePrice };
  return submit(state, market, order, refusal(state, market, order, env), env);
}

/** A fresh account: orders, positions and history go; the fee rate, settings and agent total stay. */
export function reset(state: TradingState, startingBalance: number): TradingState {
  // The day's agent total stays: a reset must not give an agent the limit a second time.
  return { ...newState(startingBalance, state.account.feeRate, state.settings), ...(state.agentUsage ? { agentUsage: state.agentUsage } : {}) };
}
