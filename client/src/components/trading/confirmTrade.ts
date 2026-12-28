/**
 * Which trading actions ask first, and the one pending question the
 * `TradeConfirm` dialog shows. Every confirmation of the Paper account goes
 * through here.
 */
import { create } from 'zustand';
import { farThrough, THROUGH_LIMIT_PCT, type OrderSide, type OrderType, type TradeSettings } from '../../../../shared/trading.ts';

export type TradeAction = 'new' | 'cancel' | 'cancel-all' | 'close' | 'reverse' | 'flatten-all' | 'edit' | 'reset';

const SETTING: Record<Exclude<TradeAction, 'reset'>, 'askNewOrders' | 'askCancels' | 'askFlatten' | 'askChanges'> = {
  new: 'askNewOrders',
  cancel: 'askCancels',
  'cancel-all': 'askCancels',
  close: 'askFlatten',
  reverse: 'askFlatten',
  'flatten-all': 'askFlatten',
  edit: 'askChanges',
};

/** A reset always asks; everything else follows its trade setting. */
export const needsConfirm = (action: TradeAction, settings: TradeSettings): boolean => action === 'reset' || settings[SETTING[action]];

export interface TradeQuestion {
  title: string;
  text: string;
  confirmLabel: string;
  /** The declining button; "Keep as is" when not given. */
  cancelLabel?: string;
  /** Loses something: the dialog does not focus its confirm button. */
  danger?: boolean;
}

interface Pending extends TradeQuestion {
  answer(yes: boolean): void;
}

export const useTradeConfirm = create<{ pending: Pending | null }>(() => ({ pending: null }));

/**
 * Resolves true at once when the action need not ask, else with the user's answer. A new question declines the
 * old one. `always` asks whatever the settings say.
 */
export function confirmTrade(action: TradeAction, settings: TradeSettings, question: TradeQuestion, always = false): Promise<boolean> {
  if (!always && !needsConfirm(action, settings)) return Promise.resolve(true);
  useTradeConfirm.getState().pending?.answer(false);
  return new Promise((resolve) => {
    useTradeConfirm.setState({
      pending: {
        ...question,
        answer(yes) {
          useTradeConfirm.setState({ pending: null });
          resolve(yes);
        },
      },
    });
  });
}

/** The prices of an order about to be sent. */
export interface OrderPrices {
  side: OrderSide;
  type: OrderType;
  price?: number;
  stopPrice?: number;
  /** The latest price of the market; null when there is none. */
  last: number | null;
}

/** Why the order must be asked about whatever the settings say, or null. */
export function mustAskReason(o: OrderPrices): string | null {
  if (o.type === 'limit' && o.last === null) return 'There is no latest price to check this limit against.';
  if (!farThrough(o.side, o.type, o.price, o.last, o.stopPrice)) return null;
  return `The limit is more than ${THROUGH_LIMIT_PCT}% through the ${o.type === 'limit' ? 'market' : 'stop price'} and would fill at a worse price.`;
}

/**
 * The confirm step of a new or changed order. Null when the user declined, else the `confirmed` flag to send:
 * true only for a limit far through the market (or with no price to check), which the user has just accepted.
 */
export async function confirmOrder(action: 'new' | 'edit', settings: TradeSettings, question: TradeQuestion, order: OrderPrices): Promise<{ confirmed: boolean } | null> {
  const reason = mustAskReason(order);
  const asked = reason === null ? question : { ...question, text: `${question.text} ${reason}`, danger: true };
  return (await confirmTrade(action, settings, asked, reason !== null)) ? { confirmed: reason !== null } : null;
}
