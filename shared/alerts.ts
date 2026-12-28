/** Wire types of the price-alert API (`/api/alerts`), shared by the server and the client. Times are unix ms. */
import type { Timeframe } from './market.ts';

export type LevelConditionKind = 'crosses-above' | 'crosses-below' | 'crossing' | 'greater-than' | 'less-than';
export type ChannelConditionKind = 'entering-channel' | 'exiting-channel' | 'inside-channel' | 'outside-channel';
export type MovingConditionKind = 'moving-up' | 'moving-down';
export type AlertConditionKind = LevelConditionKind | ChannelConditionKind | MovingConditionKind;

export const LEVEL_CONDITION_KINDS: readonly LevelConditionKind[] = ['crosses-above', 'crosses-below', 'crossing', 'greater-than', 'less-than'];
export const CHANNEL_CONDITION_KINDS: readonly ChannelConditionKind[] = ['entering-channel', 'exiting-channel', 'inside-channel', 'outside-channel'];
export const MOVING_CONDITION_KINDS: readonly MovingConditionKind[] = ['moving-up', 'moving-down'];
export const ALERT_CONDITION_KINDS: readonly AlertConditionKind[] = [...LEVEL_CONDITION_KINDS, ...CHANNEL_CONDITION_KINDS, ...MOVING_CONDITION_KINDS];

export type AlertCondition =
  | { kind: LevelConditionKind; level: number }
  | { kind: ChannelConditionKind; upper: number; lower: number }
  | { kind: MovingConditionKind; percent: number; bars: number };

export type LevelCondition = Extract<AlertCondition, { level: number }>;

export const isLevelCondition = (c: AlertCondition): c is LevelCondition => (LEVEL_CONDITION_KINDS as readonly string[]).includes(c.kind);

/** The `condition` of the single-level form (`condition` + `level`), which the API still takes. */
export type LegacyAlertCondition = 'crossing-up' | 'crossing-down' | 'crossing';

export const ALERT_CONDITIONS: readonly LegacyAlertCondition[] = ['crossing-up', 'crossing-down', 'crossing'];

export const LEGACY_CONDITION_KIND: Readonly<Record<LegacyAlertCondition, LevelConditionKind>> = {
  'crossing-up': 'crosses-above',
  'crossing-down': 'crosses-below',
  crossing: 'crossing',
};

export const MAX_CONDITIONS = 5;
export const MAX_MOVING_BARS = 100;
export const MAX_MOVING_PERCENT = 1000;
export const MAX_NOTE = 2000;
export const MAX_WEBHOOK = 2000;
export const MAX_SOUND = 40;

/** `instant` checks every price update, `close` only closed candles. */
export const ALERT_CHECKS = ['instant', 'close'] as const;
export type AlertCheck = (typeof ALERT_CHECKS)[number];

export const ALERT_TRIGGERS = ['once', 'once-per-bar', 'once-per-bar-close', 'every-time'] as const;
export type AlertTrigger = (typeof ALERT_TRIGGERS)[number];

export const ALERT_STATUSES = ['active', 'paused', 'triggered', 'expired'] as const;
export type AlertStatus = (typeof ALERT_STATUSES)[number];

export interface AlertNotify {
  toast: boolean;
  email: boolean;
  /** An `http:` or `https:` URL. */
  webhook: string | null;
  sound: string;
}

export const DEFAULT_NOTIFY: Readonly<AlertNotify> = { toast: true, email: false, webhook: null, sound: 'default' };

export interface Alert {
  id: string;
  provider: string;
  symbol: string;
  /** All must hold on the same candle. */
  conditions: AlertCondition[];
  /** The candles the conditions are checked on. */
  interval: Timeframe;
  check: AlertCheck;
  trigger: AlertTrigger;
  expiresAt: number | null;
  notify: AlertNotify;
  note: string;
  createdAt: number;
  status: AlertStatus;
  fireCount: number;
  lastFiredAt: number | null;
  /** The last price the server saw (in `close` mode the last closed close); null until the first observation. */
  lastPrice: number | null;
  /** Open time (unix seconds) of the last candle evaluated. */
  lastBarTime: number | null;
  /** Open time (unix seconds) of the candle of the last firing. */
  lastFiredBar: number | null;
  /** Whether all conditions held at the last evaluation. */
  held: boolean;
  /** Time and price of the latest firing. */
  triggeredAt: number | null;
  triggerPrice: number | null;
  /** How the Telegram message of the latest firing went; absent until it fired. */
  telegram?: 'sent' | 'failed' | 'off';
  /** Why it failed (Telegram's reason, token removed, at most 200 characters). */
  telegramError?: string;
  /** The note of the latest firing with its `{{...}}` words filled in; absent until it fired, or without a note. */
  message?: string;
  /** How the webhook call of the latest firing went; absent until it fired, or without a webhook. */
  webhook?: 'sent' | 'failed';
  /** Why it failed (at most 200 characters, never the address's path or query). */
  webhookError?: string;
}

/** Answer of `GET /api/alerts`. */
export interface AlertList {
  alerts: Alert[];
  telegram: { configured: boolean };
  email: { configured: boolean };
  webhook: { available: boolean };
}

/** What `POST` and `PUT` share. Give `conditions`, or `condition` and `level`, never both. */
export interface AlertEdit {
  condition?: LegacyAlertCondition;
  level?: number;
  conditions?: AlertCondition[];
  interval?: Timeframe;
  check?: AlertCheck;
  trigger?: AlertTrigger;
  expiresAt?: number | null;
  notify?: Partial<AlertNotify>;
  /** `paused` pauses, `active` resumes. On `PUT`, any change but pausing re-arms the alert. */
  status?: 'active' | 'paused';
  note?: string;
}

/** Body of `POST /api/alerts`. */
export interface AlertInput extends AlertEdit {
  provider: string;
  symbol: string;
}

/** Event names of the `GET /api/alerts/events` stream. */
export interface AlertEvents {
  /** The full list, on connect and after every change. */
  alerts: { alerts: Alert[] };
  /** One alert that just fired. */
  triggered: Alert;
}

/** What happened when a condition holds, e.g. `crossed up 65,000`; `fmt` words the prices. */
export function conditionText(c: AlertCondition, fmt: (n: number) => string): string {
  const range = (lower: number, upper: number): string => `the channel ${fmt(lower)} - ${fmt(upper)}`;
  const move = (verb: string, percent: number, bars: number): string => `${verb} ${percent}% in ${bars} ${bars === 1 ? 'bar' : 'bars'}`;
  switch (c.kind) {
    case 'crosses-above':
      return `crossed up ${fmt(c.level)}`;
    case 'crosses-below':
      return `crossed down ${fmt(c.level)}`;
    case 'crossing':
      return `crossed ${fmt(c.level)}`;
    case 'greater-than':
      return `is above ${fmt(c.level)}`;
    case 'less-than':
      return `is below ${fmt(c.level)}`;
    case 'entering-channel':
      return `entered ${range(c.lower, c.upper)}`;
    case 'exiting-channel':
      return `left ${range(c.lower, c.upper)}`;
    case 'inside-channel':
      return `is inside ${range(c.lower, c.upper)}`;
    case 'outside-channel':
      return `is outside ${range(c.lower, c.upper)}`;
    case 'moving-up':
      return move('rose', c.percent, c.bars);
    case 'moving-down':
      return move('fell', c.percent, c.bars);
  }
}
