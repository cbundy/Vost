/** The rows of the Trade settings dialog as data, so that the search filters the same list the dialog draws. Pure. */
import { THROUGH_LIMIT_PCT, type TradeSettings } from '../../../../shared/trading.ts';

type KeysOf<T> = { [K in keyof TradeSettings]: TradeSettings[K] extends T ? K : never }[keyof TradeSettings];
export type ToggleKey = KeysOf<boolean>;
export type NumberKey = 'maxContracts' | 'maxMicroContracts' | 'maxOrderValue' | 'dailyAgentLimit' | 'slippageCapPct';

export type TradeControl =
  | { kind: 'toggle'; key: ToggleKey }
  | { kind: 'number'; key: NumberKey; prefix?: string; suffix?: string; emptyIsNull?: boolean }
  | { kind: 'sound' }
  | { kind: 'pause' }
  | { kind: 'presets' }
  | { kind: 'list'; key: 'futuresSizePresets' }
  /** Opens the Show on chart page. */
  | { kind: 'show-on-chart' };

export interface TradeRow {
  label: string;
  hint?: string;
  control: TradeControl;
}

export interface TradeSection {
  title: string;
  /** A line under the section's rows. */
  note?: string;
  rows: TradeRow[];
}

const toggle = (key: ToggleKey): TradeControl => ({ kind: 'toggle', key });

export const TRADE_SECTIONS: readonly TradeSection[] = [
  {
    title: 'Ask before sending',
    note: `A limit more than ${THROUGH_LIMIT_PCT}% through the market always asks.`,
    rows: [
      { label: 'New orders', control: toggle('askNewOrders') },
      { label: 'Changes', control: toggle('askChanges') },
      { label: 'Cancels', control: toggle('askCancels') },
      { label: 'Flatten, reverse and cancel all', control: toggle('askFlatten') },
    ],
  },
  {
    title: 'Orders',
    rows: [
      { label: 'Max contracts per order', control: { kind: 'number', key: 'maxContracts' } },
      { label: 'Max contracts per order, Micro contracts', control: { kind: 'number', key: 'maxMicroContracts' } },
      { label: 'Attached exits follow the position', control: toggle('attachedExitsFollow') },
      { label: 'Max order value', hint: 'Blocks bigger orders, except closes and sells of what you hold', control: { kind: 'number', key: 'maxOrderValue', prefix: '$', emptyIsNull: true } },
      { label: 'Daily agent limit', control: { kind: 'number', key: 'dailyAgentLimit', prefix: '$' } },
      { label: 'Market slippage cap', hint: "For opening orders; closes use the venue's 5%", control: { kind: 'number', key: 'slippageCapPct', suffix: '%' } },
    ],
  },
  { title: 'Sound', rows: [{ label: 'Sound on fill', control: { kind: 'sound' } }] },
  {
    title: 'Session',
    rows: [
      { label: 'Keep the trading key on this browser', hint: 'Up to 180 days; off, you turn on trading again each visit', control: toggle('keepTradingKey') },
      { label: 'Pause one-click after', hint: 'After no activity in any tab', control: { kind: 'pause' } },
    ],
  },
  {
    title: 'Chart',
    rows: [
      { label: 'Size presets', hint: 'The ladder and the quick trade pill use them', control: { kind: 'presets' } },
      { label: 'Futures size presets', control: { kind: 'list', key: 'futuresSizePresets' } },
      { label: 'Show on chart...', control: { kind: 'show-on-chart' } },
      { label: 'Drag an order line to move it', control: toggle('dragOrderLine') },
      { label: 'Quick trade pill', control: toggle('quickTradePill') },
      { label: 'One-click ladder orders', control: toggle('oneClickLadder') },
    ],
  },
];

export const SHOW_ON_CHART_ROWS: ReadonlyArray<{ label: string; key: ToggleKey }> = [
  { label: 'Orders', key: 'showOrders' },
  { label: 'Positions', key: 'showPositions' },
  { label: 'Fills', key: 'showFills' },
  { label: 'PnL', key: 'showPnl' },
];

/** The sections with the rows whose label or hint holds the text, whatever the case; empty sections are left out. */
export function filterSections(sections: readonly TradeSection[], query: string): TradeSection[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...sections];
  return sections
    .map((s) => ({ ...s, rows: s.rows.filter((r) => `${r.label}\n${r.hint ?? ''}`.toLowerCase().includes(q)) }))
    .filter((s) => s.rows.length > 0);
}
