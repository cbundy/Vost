/** Alert validation and building. The firing rule is `evaluate.ts`. */
import {
  ALERT_CHECKS,
  ALERT_CONDITION_KINDS,
  ALERT_CONDITIONS,
  ALERT_TRIGGERS,
  CHANNEL_CONDITION_KINDS,
  DEFAULT_NOTIFY,
  LEGACY_CONDITION_KIND,
  LEVEL_CONDITION_KINDS,
  MAX_CONDITIONS,
  MAX_MOVING_BARS,
  MAX_MOVING_PERCENT,
  MAX_NOTE,
  MAX_SOUND,
  MAX_WEBHOOK,
  isLevelCondition,
  type Alert,
  type AlertCondition,
  type AlertConditionKind,
  type AlertEdit,
  type AlertNotify,
  type ChannelConditionKind,
  type LegacyAlertCondition,
  type LevelConditionKind,
  type MovingConditionKind,
} from '../../shared/alerts.ts';
import { TIMEFRAMES, type Timeframe } from '../../shared/market.ts';
import { PROVIDER_CATALOG, catalogEntry } from '../../shared/providerCatalog.ts';
import { adapters } from '../providers/index.ts';
import { InputError } from '../providers/errors.ts';

export { MAX_NOTE };
export const MAX_ALERTS = 500;
export const MAX_SYMBOL = 40;

/** A validated create body, every default filled in. */
export type NewAlertInput = Pick<Alert, 'provider' | 'symbol' | 'conditions' | 'interval' | 'check' | 'trigger' | 'expiresAt' | 'notify' | 'note'> & {
  status: 'active' | 'paused';
};

function record(body: unknown, name = 'Body'): Record<string, unknown> {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InputError(`${name} must be a JSON object`);
  return body as Record<string, unknown>;
}

function oneOf<T extends string>(v: unknown, values: readonly T[], name: string): T {
  if (typeof v !== 'string' || !(values as readonly string[]).includes(v)) throw new InputError(`${name} must be one of: ${values.join(', ')}`);
  return v as T;
}

function positive(v: unknown, name: string): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) throw new InputError(`${name} must be a number above 0`);
  return v;
}

function parseCondition(v: unknown, name: string): AlertCondition {
  const c = record(v, name);
  const kind: AlertConditionKind = oneOf(c.kind, ALERT_CONDITION_KINDS, `${name}.kind`);
  if ((LEVEL_CONDITION_KINDS as readonly string[]).includes(kind)) {
    return { kind: kind as LevelConditionKind, level: positive(c.level, `${name}.level`) };
  }
  if ((CHANNEL_CONDITION_KINDS as readonly string[]).includes(kind)) {
    const lower = positive(c.lower, `${name}.lower`);
    const upper = positive(c.upper, `${name}.upper`);
    if (lower >= upper) throw new InputError(`${name}.lower must be below ${name}.upper`);
    return { kind: kind as ChannelConditionKind, upper, lower };
  }
  const percent = positive(c.percent, `${name}.percent`);
  if (percent > MAX_MOVING_PERCENT) throw new InputError(`${name}.percent must be at most ${MAX_MOVING_PERCENT}`);
  if (typeof c.bars !== 'number' || !Number.isInteger(c.bars) || c.bars < 1 || c.bars > MAX_MOVING_BARS) {
    throw new InputError(`${name}.bars must be a whole number from 1 to ${MAX_MOVING_BARS}`);
  }
  return { kind: kind as MovingConditionKind, percent, bars: c.bars };
}

function parseConditions(v: unknown): AlertCondition[] {
  if (!Array.isArray(v) || v.length < 1 || v.length > MAX_CONDITIONS) throw new InputError(`conditions must be a list of 1 to ${MAX_CONDITIONS} conditions`);
  return v.map((c, i) => parseCondition(c, `conditions[${i}]`));
}

/** The single-level form as a condition. */
export function legacyCondition(condition: LegacyAlertCondition, level: number): AlertCondition {
  return { kind: LEGACY_CONDITION_KIND[condition], level };
}

function parseInterval(v: unknown): Timeframe {
  return oneOf(v, TIMEFRAMES, 'interval');
}

function checkInterval(provider: string, interval: Timeframe): Timeframe {
  const offered = catalogEntry(provider)?.timeframes ?? [];
  if (!offered.includes(interval)) throw new InputError(`interval must be one of this provider's timeframes: ${offered.join(', ') || 'none, it is no longer offered'}`);
  return interval;
}

function parseExpiresAt(v: unknown): number | null {
  if (v === null) return null;
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || v <= 0) throw new InputError('expiresAt must be a unix time in milliseconds, or null');
  return v;
}

function parseNotify(v: unknown): Partial<AlertNotify> {
  const n = record(v, 'notify');
  const out: Partial<AlertNotify> = {};
  for (const name of ['toast', 'email'] as const) {
    const flag = n[name];
    if (flag === undefined) continue;
    if (typeof flag !== 'boolean') throw new InputError(`notify.${name} must be true or false`);
    out[name] = flag;
  }
  if (n.webhook !== undefined) {
    if (n.webhook === null) out.webhook = null;
    else {
      const url = typeof n.webhook === 'string' && n.webhook.length <= MAX_WEBHOOK ? URL.parse(n.webhook) : null;
      if (!url || (url.protocol !== 'http:' && url.protocol !== 'https:')) {
        throw new InputError(`notify.webhook must be an http or https URL of at most ${MAX_WEBHOOK} characters, or null`);
      }
      out.webhook = n.webhook as string;
    }
  }
  if (n.sound !== undefined) {
    if (typeof n.sound !== 'string' || n.sound.length < 1 || n.sound.length > MAX_SOUND) throw new InputError(`notify.sound must be a name of 1 to ${MAX_SOUND} characters`);
    out.sound = n.sound;
  }
  return out;
}

function parseNote(v: unknown): string {
  if (v === undefined || v === null) return '';
  if (typeof v !== 'string') throw new InputError('note must be a string');
  if (v.length > MAX_NOTE) throw new InputError(`note must be at most ${MAX_NOTE} characters`);
  return v;
}

/** Validates the fields of an edit (and of a create); a field left out is left out. */
export function parseAlertEdit(body: unknown): AlertEdit {
  const b = record(body);
  const edit: AlertEdit = {};
  if (b.conditions !== undefined && (b.condition !== undefined || b.level !== undefined)) {
    throw new InputError('Give either conditions, or condition and level, not both');
  }
  if (b.condition !== undefined) edit.condition = oneOf(b.condition, ALERT_CONDITIONS, 'condition');
  if (b.level !== undefined) edit.level = positive(b.level, 'level');
  if (b.conditions !== undefined) edit.conditions = parseConditions(b.conditions);
  if (b.interval !== undefined) edit.interval = parseInterval(b.interval);
  if (b.check !== undefined) edit.check = oneOf(b.check, ALERT_CHECKS, 'check');
  if (b.trigger !== undefined) edit.trigger = oneOf(b.trigger, ALERT_TRIGGERS, 'trigger');
  if (b.expiresAt !== undefined) edit.expiresAt = parseExpiresAt(b.expiresAt);
  if (b.notify !== undefined) edit.notify = parseNotify(b.notify);
  if (b.status !== undefined) edit.status = oneOf(b.status, ['active', 'paused'] as const, 'status');
  if (b.note !== undefined) edit.note = parseNote(b.note);
  return edit;
}

/** Validates a create body. `existing` is how many alerts are stored now. */
export function parseAlertInput(body: unknown, existing: number): NewAlertInput {
  const b = record(body);
  if (existing >= MAX_ALERTS) throw new InputError(`At most ${MAX_ALERTS} alerts are allowed; delete one first`);
  const provider = typeof b.provider === 'string' ? b.provider : '';
  const info = catalogEntry(provider);
  if (!adapters.has(provider) || !info) {
    throw new InputError(`Unknown provider "${provider}". Use one of: ${PROVIDER_CATALOG.filter((p) => adapters.has(p.id)).map((p) => p.id).join(', ')}.`);
  }
  if (typeof b.symbol !== 'string') throw new InputError('symbol must be a string');
  const symbol = b.symbol.trim().toUpperCase();
  if (!symbol) throw new InputError('Missing symbol');
  if (symbol.length > MAX_SYMBOL) throw new InputError(`symbol must be at most ${MAX_SYMBOL} characters`);
  const fields = parseAlertEdit(b);
  // The single-level form needs both of its fields; a missing one is named.
  const conditions = fields.conditions ?? [legacyCondition(oneOf(fields.condition, ALERT_CONDITIONS, 'condition'), positive(fields.level, 'level'))];
  return {
    provider,
    symbol,
    conditions,
    interval: checkInterval(provider, fields.interval ?? info.timeframes[0]),
    check: fields.check ?? 'instant',
    trigger: fields.trigger ?? 'once',
    expiresAt: fields.expiresAt ?? null,
    notify: { ...DEFAULT_NOTIFY, ...fields.notify },
    status: fields.status ?? 'active',
    note: fields.note ?? '',
  };
}

function checkFuture(expiresAt: number | null, now: number): void {
  if (expiresAt !== null && expiresAt <= now) throw new InputError('expiresAt must be in the future');
}

/** The state the evaluator builds up, as an alert starts with it. */
const UNSEEN = { lastPrice: null, lastBarTime: null, lastFiredBar: null, held: false, triggeredAt: null, triggerPrice: null } as const;

export function newAlert(input: NewAlertInput, id: string, now: number): Alert {
  checkFuture(input.expiresAt, now);
  return { id, ...input, createdAt: now, fireCount: 0, lastFiredAt: null, ...UNSEEN };
}

/** The conditions after an edit; the single-level form changes the first one only. */
function editConditions(alert: Alert, edit: AlertEdit): AlertCondition[] {
  if (edit.conditions) return edit.conditions;
  if (edit.condition === undefined && edit.level === undefined) return alert.conditions;
  const [first, ...rest] = alert.conditions;
  if (!isLevelCondition(first)) throw new InputError(`condition and level can only change a level condition, not ${first.kind}: send conditions`);
  const kind = edit.condition ? LEGACY_CONDITION_KIND[edit.condition] : first.kind;
  return [{ kind, level: edit.level ?? first.level }, ...rest];
}

/** Applies an edit. Pausing only changes the status; every other edit re-arms the alert. */
export function editAlert(alert: Alert, edit: AlertEdit, now: number): Alert {
  if (edit.status === 'paused' && Object.keys(edit).length === 1) return { ...alert, status: 'paused' };
  if (edit.expiresAt !== undefined) checkFuture(edit.expiresAt, now);
  const status = edit.status ?? 'active';
  const expiresAt = edit.expiresAt !== undefined ? edit.expiresAt : alert.expiresAt;
  if (status === 'active' && expiresAt !== null && expiresAt <= now) {
    throw new InputError('expiresAt has passed: set a later time or null to arm the alert again');
  }
  const { telegram: _sent, telegramError: _error, ...rest } = alert;
  return {
    ...rest,
    conditions: editConditions(alert, edit),
    interval: edit.interval === undefined ? alert.interval : checkInterval(alert.provider, edit.interval),
    check: edit.check ?? alert.check,
    trigger: edit.trigger ?? alert.trigger,
    expiresAt,
    notify: { ...alert.notify, ...edit.notify },
    note: edit.note ?? alert.note,
    status,
    ...UNSEEN,
  };
}
