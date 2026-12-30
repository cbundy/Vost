/** What the ladder needs to trade: the armed state, the chosen size, and sending what a gesture asks for. */
import { useMemo, useRef, useSyncExternalStore } from 'react';
import { DEFAULT_TRADE_SETTINGS } from '../../../../shared/trading.ts';
import { oneClick } from '../../lib/oneClick';
import { fmtSize } from '../../lib/trading';
import { useTrading } from '../../state/trading';
import { useCanTrade, useClientOnly } from '../trading/common';
import type { ChartMarket } from '../chart/tradingLines';
import { placeLadderOrder } from './placeLadderOrder';
import { cancelFromChart, moveOrder } from '../trading/chartOrders';
import { ladderMarkers, type GestureRules, type LadderAction, type LadderMarker } from './ladderOrders';

const subscribe = (changed: () => void) => oneClick().subscribe(changed);
const isArmed = () => oneClick().isArmed();

export interface LadderTrading {
  /** Trade is on and can trade. */
  armed: boolean;
  canTrade: boolean;
  markers: readonly LadderMarker[];
  /** The rules as they are now: the armed state is looked up, not the last render's. */
  rules(): GestureRules;
  /** Sends what a gesture asked for; resolves once it is answered. */
  act(action: LadderAction, lastPrice: number | null): Promise<void>;
}

/** Whether Trade is on, and why it cannot be turned on. */
export function useTradeArmed(): { armed: boolean; blocked: string | null } {
  const on = useSyncExternalStore(subscribe, isArmed);
  const canTrade = useCanTrade();
  const clientOnly = useClientOnly();
  const writable = useTrading((s) => s.snapshot?.writable);
  const blocked = clientOnly
    ? 'Paper trading needs a server provider'
    : canTrade
      ? null
      : writable === false
        ? 'The Paper account cannot be saved'
        : 'Not connected to the Vost server';
  return { armed: on && blocked === null, blocked };
}

export function useLadderTrading(market: ChartMarket, step: number): LadderTrading {
  const { armed } = useTradeArmed();
  const canTrade = useCanTrade();
  const clientOnly = useClientOnly();
  const snapshot = useTrading((s) => s.snapshot);
  const { provider, symbol } = market;
  const markers = useMemo(() => ladderMarkers(snapshot, { provider, symbol }, step), [snapshot, provider, symbol, step]);
  /** Orders with a change on its way, so that a second one cannot be sent. */
  const busy = useRef(new Set<string>());
  const live = useRef({ canTrade, clientOnly });
  live.current = { canTrade, clientOnly };

  return {
    armed,
    canTrade,
    markers,
    rules() {
      const { canTrade, clientOnly } = live.current;
      const settings = useTrading.getState().snapshot?.settings ?? DEFAULT_TRADE_SETTINGS;
      return { armed: canTrade && !clientOnly && oneClick().isArmed(), canTrade, canDrag: canTrade && settings.dragOrderLine };
    },
    async act(action, lastPrice) {
      const { snapshot: now, ladderPreset } = useTrading.getState();
      if (!now) return;
      const { settings } = now;
      if (action.type === 'place') {
        const preset = settings.sizePresets[ladderPreset] ?? settings.sizePresets[0];
        return placeLadderOrder(action.order, preset, { provider, symbol }, lastPrice, settings, `$${fmtSize(preset)}`);
      }
      const order = now.orders.find((o) => o.id === action.orderId && o.status === 'open');
      if (!order || busy.current.has(order.id)) return;
      busy.current.add(order.id);
      try {
        if (action.type === 'cancel') await cancelFromChart(order, settings);
        else await moveOrder(order, action.field, action.price, settings);
      } finally {
        busy.current.delete(order.id);
      }
    },
  };
}
