/** The pure model of the create and edit alert view: the draft, its validation and the request bodies built from it. */
import {
  MAX_MOVING_BARS,
  MAX_MOVING_PERCENT,
  MAX_NOTE,
  MAX_WEBHOOK,
  DEFAULT_NOTIFY,
  isLevelCondition,
  type Alert,
  type AlertCheck,
  type AlertCondition,
  type AlertConditionKind,
  type AlertEdit,
  type AlertInput,
  type AlertTrigger,
  type ChannelConditionKind,
  type LevelConditionKind,
  type MovingConditionKind,
} from '../../../shared/alerts.ts';
import type { Interval, Timeframe } from '../../../shared/market.ts';
import { catalogEntry } from '../../../shared/providerCatalog.ts';
import { rowSummary } from './alerts';

export type ConditionField = 'level' | 'upper' | 'lower' | 'percent' | 'bars';

/** One condition as typed. It keeps every field, so switching the kind and back loses nothing. */
export type DraftCondition = { kind: AlertConditionKind } & Record<ConditionField, string>;

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

export const EXPIRY_OPTIONS = [
  { id: '1h', label: '1 hour', ms: HOUR },
  { id: '6h', label: '6 hours', ms: 6 * HOUR },
  { id: '24h', label: '24 hours', ms: DAY },
  { id: '7d', label: '7 days', ms: 7 * DAY },
  { id: '30d', label: '30 days', ms: 30 * DAY },
  { id: '60d', label: '60 days', ms: 60 * DAY },
  { id: 'never', label: 'Never', ms: null },
] as const;

/** `keep` leaves the expiry of the edited alert as it is. */
export type ExpiryOption = (typeof EXPIRY_OPTIONS)[number]['id'] | 'keep';

export const DEFAULT_EXPIRY: ExpiryOption = '60d';

export const CONDITION_TAG: Readonly<Record<AlertConditionKind, string>> = {
  'crosses-above': 'Crossing',
  'crosses-below': 'Crossing',
  crossing: 'Crossing',
  'greater-than': 'Level',
  'less-than': 'Level',
  'entering-channel': 'Channel',
  'exiting-channel': 'Channel',
  'inside-channel': 'Channel',
  'outside-channel': 'Channel',
  'moving-up': 'Moving',
  'moving-down': 'Moving',
};

export const TRIGGER_LABEL: Readonly<Record<AlertTrigger, string>> = {
  once: 'Once only',
  'once-per-bar': 'Once per bar',
  'once-per-bar-close': 'Once per bar close',
  'every-time': 'Every time',
};

export interface AlertDraft {
  conditions: DraftCondition[];
  check: AlertCheck;
  trigger: AlertTrigger;
  expiry: ExpiryOption;
  toast: boolean;
  email: boolean;
  /** As typed; blank means no webhook. */
  webhook: string;
  sound: string;
  /** `default` sends an empty note; the typed one is kept for switching back. */
  messageMode: 'default' | 'custom';
  note: string;
}

export const fieldsOf = (kind: AlertConditionKind): readonly ConditionField[] => {
  const tag = CONDITION_TAG[kind];
  if (tag === 'Channel') return ['upper', 'lower'];
  if (tag === 'Moving') return ['percent', 'bars'];
  return ['level'];
};

/** A number as a field shows it: grouped thousands, every digit kept. */
export function fmtInput(n: number): string {
  const text = String(n);
  if (text.includes('e')) return text;
  const [whole, fraction] = text.split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return fraction === undefined ? grouped : `${grouped}.${fraction}`;
}

/** The number a field holds; NaN when it is blank or not one. Commas count only as thousands separators, so "1,5" is not 15. */
export function parseNumber(text: string): number {
  let t = text.trim();
  if (/^\d{1,3}(,\d{3})+(\.\d*)?$/.test(t)) t = t.replaceAll(',', '');
  return /^-?(\d+(\.\d*)?|\.\d+)(e[+-]?\d+)?$/i.test(t) ? Number(t) : NaN;
}

export const newCondition = (level = ''): DraftCondition => ({ kind: 'greater-than', level, upper: '', lower: '', percent: '', bars: '' });

/** A new alert's draft: the first target is the given level (the chart menu's price), else the current price. */
export function newDraft({ price, level }: { price?: number; level?: number }): AlertDraft {
  const target = level ?? price;
  return {
    conditions: [newCondition(target === undefined ? '' : fmtInput(target))],
    check: 'instant',
    trigger: 'once',
    expiry: DEFAULT_EXPIRY,
    toast: DEFAULT_NOTIFY.toast,
    email: DEFAULT_NOTIFY.email,
    webhook: '',
    sound: DEFAULT_NOTIFY.sound,
    messageMode: 'default',
    note: '',
  };
}

function draftCondition(c: AlertCondition): DraftCondition {
  const d = { ...newCondition(), kind: c.kind };
  if (isLevelCondition(c)) d.level = fmtInput(c.level);
  else if ('upper' in c) {
    d.upper = fmtInput(c.upper);
    d.lower = fmtInput(c.lower);
  } else {
    d.percent = fmtInput(c.percent);
    d.bars = String(c.bars);
  }
  return d;
}

/** The draft of a stored alert. An expiry already past cannot be kept: a new one starts from the default. */
export function draftFromAlert(alert: Alert, now = Date.now()): AlertDraft {
  return {
    conditions: alert.conditions.map(draftCondition),
    check: alert.check,
    trigger: alert.trigger,
    expiry: alert.expiresAt === null ? 'never' : alert.expiresAt > now ? 'keep' : DEFAULT_EXPIRY,
    toast: alert.notify.toast,
    email: alert.notify.email,
    webhook: alert.notify.webhook ?? '',
    sound: alert.notify.sound,
    messageMode: alert.note ? 'custom' : 'default',
    note: alert.note,
  };
}

/** `price` raised by `pct` percent, with as many decimals as the price has (at most 8). */
export function chipPrice(price: number, pct: number): number {
  const [, fraction = '', exponent = '0'] = /(?:\.(\d+))?(?:e-(\d+))?$/.exec(String(price)) ?? [];
  return Number((price * (1 + pct / 100)).toFixed(Math.min(8, fraction.length + Number(exponent))));
}

/** The time the alert expires when sent at `now`; null for never, undefined to leave the stored one. */
export function expiresAtOf(option: ExpiryOption, now: number): number | null | undefined {
  if (option === 'keep') return undefined;
  const { ms } = EXPIRY_OPTIONS.find((o) => o.id === option)!;
  return ms === null ? null : now + ms;
}

export type ConditionErrors = Partial<Record<ConditionField, string>>;

export interface DraftErrors {
  conditions: ConditionErrors[];
  webhook?: string;
  note?: string;
  /** The first message in the order of the view, or null for a valid draft. */
  first: string | null;
}

const NOT_A_NUMBER = 'Enter a number.';

function conditionErrors(c: DraftCondition): ConditionErrors {
  const errors: ConditionErrors = {};
  for (const field of fieldsOf(c.kind)) {
    const n = parseNumber(c[field]);
    if (field === 'bars') {
      if (Number.isNaN(n)) errors.bars = NOT_A_NUMBER;
      else if (!Number.isInteger(n) || n < 1 || n > MAX_MOVING_BARS) errors.bars = `Bars must be a whole number from 1 to ${MAX_MOVING_BARS}.`;
    } else if (!(n > 0 && Number.isFinite(n))) errors[field] = NOT_A_NUMBER;
    else if (field === 'percent' && n > MAX_MOVING_PERCENT) errors.percent = `At most ${MAX_MOVING_PERCENT}%.`;
  }
  if (CONDITION_TAG[c.kind] === 'Channel' && !errors.upper && !errors.lower && parseNumber(c.lower) >= parseNumber(c.upper)) {
    errors.lower = 'Lower must be below upper.';
  }
  return errors;
}

/** An address the server takes: http or https, without a user or password. */
function webhookError(text: string): string | undefined {
  const t = text.trim();
  if (!t) return undefined;
  const url = t.length <= MAX_WEBHOOK ? URL.parse(t) : null;
  const ok = url && (url.protocol === 'http:' || url.protocol === 'https:') && !url.username && !url.password;
  return ok ? undefined : 'Enter an http or https address.';
}

export function validateDraft(draft: AlertDraft): DraftErrors {
  const conditions = draft.conditions.map(conditionErrors);
  const webhook = webhookError(draft.webhook);
  const note = draft.messageMode === 'custom' && draft.note.length > MAX_NOTE ? `At most ${MAX_NOTE} characters.` : undefined;
  const first = conditions.flatMap((e) => Object.values(e))[0] ?? webhook ?? note ?? null;
  return { conditions, webhook, note, first };
}

/** A valid draft condition as it is sent. */
function toCondition(c: DraftCondition): AlertCondition {
  const n = (field: ConditionField): number => parseNumber(c[field]);
  const tag = CONDITION_TAG[c.kind];
  if (tag === 'Channel') return { kind: c.kind as ChannelConditionKind, upper: n('upper'), lower: n('lower') };
  if (tag === 'Moving') return { kind: c.kind as MovingConditionKind, percent: n('percent'), bars: n('bars') };
  return { kind: c.kind as LevelConditionKind, level: n('level') };
}

/** What `POST` and `PUT` both send of a valid draft. */
function fields(draft: AlertDraft, now: number) {
  const expiresAt = expiresAtOf(draft.expiry, now);
  return {
    conditions: draft.conditions.map(toCondition),
    check: draft.check,
    trigger: draft.trigger,
    ...(expiresAt !== undefined && { expiresAt }),
    notify: { toast: draft.toast, email: draft.email, webhook: draft.webhook.trim() || null, sound: draft.sound },
    note: draft.messageMode === 'custom' ? draft.note : '',
  };
}

export function buildInput(draft: AlertDraft, market: { provider: string; symbol: string; interval: Timeframe }, now = Date.now()): AlertInput {
  return { provider: market.provider, symbol: market.symbol, interval: market.interval, ...fields(draft, now) };
}

export function buildEdit(draft: AlertDraft, alert: Pick<Alert, 'interval'>, now = Date.now()): AlertEdit {
  return { interval: alert.interval, ...fields(draft, now) };
}

/** "Price is above 49,750.9", or null until every condition is valid. */
export function draftSummary(draft: AlertDraft): string | null {
  if (draft.conditions.some((c) => Object.keys(conditionErrors(c)).length > 0)) return null;
  return rowSummary({ conditions: draft.conditions.map(toCondition) });
}

/** `text` with `token` put in place of the selection from `start` to `end`, and where the caret goes: after it. */
export function insertAt(text: string, token: string, start: number, end = start): { text: string; cursor: number } {
  return { text: text.slice(0, start) + token + text.slice(end), cursor: start + token.length };
}

/** The interval a new alert checks: the chart's, when the provider itself offers it (not a built or custom one). */
export function alertInterval(provider: string, timeframe: Interval): Timeframe | null {
  return catalogEntry(provider)?.timeframes.find((t) => t === timeframe) ?? null;
}

export function intervalRefusal(provider: string): string {
  const info = catalogEntry(provider);
  return `Alerts check ${info?.name ?? provider}'s own intervals: switch the chart to one of ${info?.timeframes.join(', ') ?? ''}.`;
}
