/**
 * Wire types of the Paper account API (`/api/trading`), shared by the server
 * and the client. Paper trading only: nothing is ever sent to an exchange.
 * Times are unix ms; money is in USD, kept to 8 decimals.
 */

export type OrderSide = 'buy' | 'sell';
export type OrderType = 'market' | 'limit' | 'stop' | 'stop-limit';
export type OrderStatus = 'open' | 'filled' | 'cancelled' | 'rejected';

/** Who placed an order, when it was not a person. */
export type OrderOrigin = 'agent';

export const ORDER_SIDES: readonly OrderSide[] = ['buy', 'sell'];
export const ORDER_TYPES: readonly OrderType[] = ['market', 'limit', 'stop', 'stop-limit'];

export const DEFAULT_STARTING_BALANCE = 100000;

/** Why every change is refused while the server cannot save. */
export const NOT_WRITABLE = 'The Paper account cannot be saved: the data folder is not writable. Check VOST_DATA_DIR.';

export interface PaperAccount {
  currency: 'USD';
  startingBalance: number;
  /**
   * Free cash. Opening a position (long or short) takes its entry value out of
   * cash, closing it puts that value back plus the realized PnL, so equity is
   * cash + the sum over positions of `cost + unrealizedPnl`.
   */
  cash: number;
  /** Fee as a fraction of each fill's value (0.001 = 0.1%). */
  feeRate: number;
}

export interface PaperOrder {
  id: string;
  provider: string;
  symbol: string;
  side: OrderSide;
  type: OrderType;
  /** In base units. */
  quantity: number;
  /** Limit price of `limit` and `stop-limit` orders. */
  price?: number;
  /** Trigger price of `stop` and `stop-limit` orders. */
  stopPrice?: number;
  reduceOnly: boolean;
  /** Exit prices that become linked orders when this order fills. */
  takeProfit?: number;
  stopLoss?: number;
  /** The entry order of a linked exit. */
  parentId?: string;
  /** Shared by two exits of which one cancels the other. */
  ocoId?: string;
  status: OrderStatus;
  /** Why it was refused, or why the server cancelled it. */
  rejectReason?: string;
  createdAt: number;
  updatedAt: number;
  /** When a `stop-limit` order's stop was crossed; it rests as a limit from then on. */
  triggeredAt?: number;
  filledAt?: number;
  fillPrice?: number;
  /** Set on the orders an agent placed (and their attached exits); a person's orders have none. */
  placedBy?: OrderOrigin;
}

export interface PaperFill {
  id: string;
  orderId: string;
  provider: string;
  symbol: string;
  side: OrderSide;
  quantity: number;
  price: number;
  /** quantity x price. */
  value: number;
  fee: number;
  /** PnL this fill realized, before its fee. */
  realizedPnl: number;
  time: number;
}

export interface PaperPosition {
  provider: string;
  symbol: string;
  /** Net: above 0 long, below 0 short, 0 flat (kept for its realized PnL). */
  quantity: number;
  /** Weighted average entry price; 0 when flat. */
  averageEntry: number;
  /** Entry value of the open quantity. */
  cost: number;
  /** Total realized on this market, before fees. */
  realizedPnl: number;
  unrealizedPnl: number;
  lastPrice: number | null;
  lastPriceAt: number | null;
}

export type FillSound = 'pluck' | 'ping' | 'siren' | 'ringtone' | 'techno' | 'pop';
export const FILL_SOUNDS: readonly FillSound[] = ['pluck', 'ping', 'siren', 'ringtone', 'techno', 'pop'];

export interface TradeSettings {
  askNewOrders: boolean;
  askChanges: boolean;
  askCancels: boolean;
  /** Ask before flatten, reverse and cancel all. */
  askFlatten: boolean;
  maxContracts: number;
  maxMicroContracts: number;
  attachedExitsFollow: boolean;
  /** USD; null means no limit. */
  maxOrderValue: number | null;
  /** USD. */
  dailyAgentLimit: number;
  /** Percent; applies to opening market orders (closes use {@link CLOSE_SLIPPAGE_CAP_PCT}). */
  slippageCapPct: number;
  soundOnFill: boolean;
  fillSound: FillSound;
  /** 0 to 1. */
  soundVolume: number;
  keepTradingKey: boolean;
  pauseOneClickMinutes: number;
  /** USD. */
  sizePresets: number[];
  futuresSizePresets: number[];
  dragOrderLine: boolean;
  quickTradePill: boolean;
  oneClickLadder: boolean;
  /** What the chart draws of the account. */
  showOrders: boolean;
  showPositions: boolean;
  showFills: boolean;
  showPnl: boolean;
}

export const CLOSE_SLIPPAGE_CAP_PCT = 5;

/** A limit further than this through the market needs `confirmed`. */
export const THROUGH_LIMIT_PCT = 3;

/**
 * Whether a limit is far through the market: further than {@link THROUGH_LIMIT_PCT} beyond `last`, the way
 * that fills at once. A stop-limit is measured from the price that triggers it instead. False when there is
 * no price to measure from: a limit without a latest price is for the caller to deal with.
 */
export function farThrough(side: OrderSide, type: OrderType, price: number | undefined, last: number | null, stopPrice?: number): boolean {
  const anchor = type === 'limit' ? last : type === 'stop-limit' ? (stopPrice ?? null) : null;
  if (anchor === null || price === undefined) return false;
  const through = side === 'buy' ? price - anchor : anchor - price;
  return through > Number(((anchor * THROUGH_LIMIT_PCT) / 100).toFixed(8));
}

export const DEFAULT_TRADE_SETTINGS: TradeSettings = {
  askNewOrders: true,
  askChanges: true,
  askCancels: false,
  askFlatten: true,
  maxContracts: 50,
  maxMicroContracts: 50,
  attachedExitsFollow: true,
  maxOrderValue: null,
  dailyAgentLimit: 20000,
  slippageCapPct: 5,
  soundOnFill: false,
  fillSound: 'pop',
  soundVolume: 0.5,
  keepTradingKey: true,
  pauseOneClickMinutes: 30,
  sizePresets: [25, 50, 100, 250],
  futuresSizePresets: [1, 2, 5, 10],
  dragOrderLine: true,
  quickTradePill: false,
  oneClickLadder: true,
  showOrders: true,
  showPositions: true,
  showFills: true,
  showPnl: true,
};

/** What the server stores. */
export interface TradingState {
  account: PaperAccount;
  /** Oldest first: every open order and the newest closed ones. */
  orders: PaperOrder[];
  /** Oldest first, the newest only. */
  fills: PaperFill[];
  positions: PaperPosition[];
  settings: TradeSettings;
  /** What agent orders have used of the daily agent limit; `day` is a UTC date, and an older one counts as nothing. */
  agentUsage?: AgentUsage;
}

export interface AgentUsage {
  /** YYYY-MM-DD, UTC. */
  day: string;
  /** USD. */
  value: number;
}

/** Answer of `GET /api/trading`, and the data of each `state` event of `/api/trading/events`. */
export interface TradingSnapshot extends TradingState {
  /** False when the server cannot save: every change is refused. */
  writable: boolean;
}

/** Body of `POST /api/trading/orders`. */
export interface PaperOrderInput {
  provider: string;
  symbol: string;
  side: OrderSide;
  type: OrderType;
  quantity: number;
  price?: number;
  stopPrice?: number;
  reduceOnly?: boolean;
  takeProfit?: number;
  stopLoss?: number;
  /** The price the user saw; a market order is refused when its fill is beyond the slippage cap from it. */
  referencePrice?: number;
  /** The user confirmed a limit far through the market. */
  confirmed?: boolean;
}

/** Body of `PUT /api/trading/orders/<id>`. */
export interface PaperOrderEdit {
  price?: number;
  stopPrice?: number;
  quantity?: number;
  confirmed?: boolean;
}
