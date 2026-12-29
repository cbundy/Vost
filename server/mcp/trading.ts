/**
 * The Paper account tools: read it, and place, change, cancel and close paper orders. Every change goes through
 * the trading service as an agent's, so it is marked and counts against the daily agent limit. Paper money
 * only: nothing is sent to any exchange.
 */
import { NOT_WRITABLE, ORDER_SIDES, ORDER_TYPES, type PaperOrder, type TradingSnapshot } from '../../shared/trading.ts';
import { InputError, NotFoundError } from '../providers/errors.ts';
import { saveFailed } from '../trading/route.ts';
import type { ActionNote } from './actions.ts';
import { ActionError, PREFIXED_SYMBOL, string, symbolProviderArg, text } from './args.ts';
import { toNumber } from './strategies.ts';
import type { Args, Tool, ToolDeps } from './tools.ts';

/** Closed orders and fills `get_paper_account` returns, the newest ones. */
export const HISTORY_ITEMS = 50;

/** The account as a model reads it: a full history is cut to its newest entries, and says so. */
function accountView(state: TradingSnapshot): Record<string, unknown> {
  const { account, orders, fills, positions, writable } = state;
  const closed = orders.filter((o) => o.status !== 'open');
  const newest = new Set([...closed].sort((a, b) => a.updatedAt - b.updatedAt).slice(-HISTORY_ITEMS));
  const shortened = [
    ...(closed.length > HISTORY_ITEMS ? [`orders: the newest ${HISTORY_ITEMS} of ${closed.length} closed ones`] : []),
    ...(fills.length > HISTORY_ITEMS ? [`fills: the newest ${HISTORY_ITEMS} of ${fills.length}`] : []),
  ];
  return {
    account,
    orders: orders.filter((o) => o.status === 'open' || newest.has(o)),
    positions,
    fills: fills.slice(-HISTORY_ITEMS),
    writable,
    ...(shortened.length ? { shortened } : {}),
  };
}

/** Runs a change of the account, with errors a model can read and the messages the REST route gives. */
async function changed<T>(deps: ToolDeps, change: () => Promise<T>): Promise<T> {
  if (!deps.trading.writable) throw new ActionError(NOT_WRITABLE);
  try {
    return await change();
  } catch (err) {
    if (!(err instanceof Error)) throw err;
    if (err.name === 'StoreError') throw new ActionError(saveFailed(err.message));
    if (err.name === 'RefusedError') throw new ActionError(err.message);
    if (err.name === 'NotFoundOrderError') throw new NotFoundError(err.message);
    throw err;
  }
}

/** Names the order in the log line, and what the daily agent limit let through or refused. */
async function ordered(deps: ToolDeps, note: ActionNote | undefined, change: () => Promise<PaperOrder>): Promise<{ order: PaperOrder }> {
  try {
    const order = await changed(deps, change);
    if (note) Object.assign(note.facts, { provider: order.provider, symbol: order.symbol, id: order.id, status: order.status });
    return { order };
  } finally {
    if (note) note.facts.usedToday = deps.trading.agentLimit().usedToday;
  }
}

/** The fields the call gives, numbers sent as strings converted; the engine validates them. */
function orderBody(args: Args, names: readonly string[]): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  for (const name of names) {
    if (args[name] === undefined) continue;
    body[name] = NUMBERS.has(name) ? (toNumber(args[name]) ?? args[name]) : args[name];
  }
  return body;
}

function orderId(args: Args): string {
  const id = text(args, 'id');
  if (!id) throw new InputError('Missing id');
  return id;
}

const NUMBERS: ReadonlySet<string> = new Set(['quantity', 'price', 'stopPrice', 'takeProfit', 'stopLoss', 'referencePrice']);
const PLACE_FIELDS = ['provider', 'symbol', 'side', 'type', 'quantity', 'price', 'stopPrice', 'reduceOnly', 'takeProfit', 'stopLoss', 'referencePrice', 'confirmed'];
const EDIT_FIELDS = ['price', 'stopPrice', 'quantity', 'confirmed'];

const number = (description: string) => ({ type: 'number', description });
const symbolArg = string(`Symbol as the provider writes it, such as BTCUSDT, ${PREFIXED_SYMBOL}`);
const idArg = string('Order id, as get_paper_account returns it');
const confirmed = { type: 'boolean', description: 'The user confirmed a limit price far through the market (default false)' };
const referencePrice = number('The price the user saw; a market order is refused when its price has moved too far from it');
const LIMIT = 'Opening orders count against the daily agent limit set in Vost (see get_paper_account).';

export const TRADING_TOOLS: readonly Tool[] = [
  {
    name: 'get_paper_account',
    description: `The Paper account (paper money only): cash, open orders, the newest ${HISTORY_ITEMS} closed orders and fills (oldest first), positions, and agentLimit, what is left of the daily limit (USD, per UTC day) for your orders. Times are unix milliseconds.`,
    inputSchema: { type: 'object', properties: {} },
    readOnly: true,
    run: async (deps) => ({ ...accountView(deps.trading.state()), agentLimit: deps.trading.agentLimit() }),
  },
  {
    name: 'place_paper_order',
    description: `Place an order on the Paper account (paper money only). ${LIMIT} An order a rule refuses comes back with status rejected and its rejectReason.`,
    inputSchema: {
      type: 'object',
      properties: {
        provider: symbolProviderArg,
        symbol: symbolArg,
        side: { type: 'string', enum: [...ORDER_SIDES] },
        type: { type: 'string', enum: [...ORDER_TYPES] },
        quantity: number('Size in base units, above 0'),
        price: number('Limit price of limit and stop-limit orders'),
        stopPrice: number('Trigger price of stop and stop-limit orders'),
        reduceOnly: { type: 'boolean', description: 'Only make the position smaller (default false)' },
        takeProfit: number('Exit price that becomes a linked limit order when this one fills'),
        stopLoss: number('Exit price that becomes a linked stop order when this one fills'),
        referencePrice,
        confirmed,
      },
      required: ['symbol', 'side', 'type', 'quantity'],
    },
    readOnly: false,
    run: (deps, args, _signal, note) => ordered(deps, note, () => deps.trading.place(orderBody(args, PLACE_FIELDS), 'agent')),
  },
  {
    name: 'modify_paper_order',
    description: `Change the price, stop price or size of an open paper order; what is left out stays. A rise in its value counts against the daily agent limit.`,
    inputSchema: {
      type: 'object',
      properties: { id: idArg, price: number('New limit price'), stopPrice: number('New trigger price'), quantity: number('New size in base units'), confirmed },
      required: ['id'],
    },
    readOnly: false,
    run: (deps, args, _signal, note) => {
      const id = orderId(args);
      return ordered(deps, note, () => deps.trading.modify(id, orderBody(args, EDIT_FIELDS), 'agent'));
    },
  },
  {
    name: 'cancel_paper_order',
    description: 'Cancel an open paper order.',
    inputSchema: { type: 'object', properties: { id: idArg }, required: ['id'] },
    readOnly: false,
    destructive: true,
    run: (deps, args, _signal, note) => {
      const id = orderId(args);
      return ordered(deps, note, () => deps.trading.cancel(id));
    },
  },
  {
    name: 'flatten_paper_position',
    description: 'Close the whole position of one market on the Paper account with a market order. The daily agent limit never refuses it.',
    inputSchema: { type: 'object', properties: { provider: symbolProviderArg, symbol: symbolArg, referencePrice }, required: ['symbol'] },
    readOnly: false,
    destructive: true,
    run: (deps, args, _signal, note) => ordered(deps, note, () => deps.trading.flatten(orderBody(args, ['provider', 'symbol', 'referencePrice']), 'agent')),
  },
];
