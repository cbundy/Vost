/** The bottom dock's tabs: the Paper account's, then Backtest, Optimizer and Results. */

/** The trading tabs the "Show tabs" menu can hide, in the menu's order. */
export const OPTIONAL_DOCK_TABS = ['funding-history', 'order-history', 'portfolio'] as const;
export type OptionalDockTab = (typeof OPTIONAL_DOCK_TABS)[number];

/** The trading tabs in the order the strip shows them. */
export const TRADING_TABS = ['balances', 'positions', 'open-orders', 'algos', 'trade-history', 'order-history', 'funding-history', 'portfolio'] as const;
export type TradingTab = (typeof TRADING_TABS)[number];

export type DockTab = TradingTab | 'backtest' | 'optimizer' | 'results';

export const TRADING_TAB_LABEL: Record<TradingTab, string> = {
  balances: 'Balances',
  positions: 'Positions',
  'open-orders': 'Open orders',
  algos: 'Algos',
  'trade-history': 'Trade history',
  'order-history': 'Order history',
  'funding-history': 'Funding history',
  portfolio: 'Portfolio',
};

export const DEFAULT_SHOWN_TABS: readonly OptionalDockTab[] = ['order-history', 'portfolio'];

const isOptional = (tab: string): tab is OptionalDockTab => (OPTIONAL_DOCK_TABS as readonly string[]).includes(tab);

/** A stored choice as known keys in the menu's order; anything but a list is the default. */
export function sanitizeShownTabs(v: unknown): OptionalDockTab[] {
  if (!Array.isArray(v)) return [...DEFAULT_SHOWN_TABS];
  return OPTIONAL_DOCK_TABS.filter((t) => v.includes(t));
}

export const visibleTradingTabs = (shown: readonly OptionalDockTab[]): TradingTab[] => TRADING_TABS.filter((t) => !isOptional(t) || shown.includes(t));
