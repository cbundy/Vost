/**
 * Which trading actions ask first, and the one pending question the
 * `TradeConfirm` dialog shows. Every confirmation of the Paper account goes
 * through here.
 */
import { create } from 'zustand';
import type { TradeSettings } from '../../../../shared/trading.ts';

export type TradeAction = 'cancel' | 'cancel-all' | 'close' | 'reverse' | 'flatten-all' | 'edit' | 'reset';

const SETTING: Record<Exclude<TradeAction, 'reset'>, 'askCancels' | 'askFlatten' | 'askChanges'> = {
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
  /** Loses something: the dialog does not focus its confirm button. */
  danger?: boolean;
}

interface Pending extends TradeQuestion {
  answer(yes: boolean): void;
}

export const useTradeConfirm = create<{ pending: Pending | null }>(() => ({ pending: null }));

/** Resolves true at once when the action need not ask, else with the user's answer. A new question declines the old one. */
export function confirmTrade(action: TradeAction, settings: TradeSettings, question: TradeQuestion): Promise<boolean> {
  if (!needsConfirm(action, settings)) return Promise.resolve(true);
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
