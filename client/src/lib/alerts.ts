/**
 * Price alerts, client side: the API calls, the labels, the "seen" record that
 * keeps a firing from being announced twice, and the pure `unseenTriggers`.
 */
import type { ApiError } from '../../../shared/market.ts';
import {
  ALERT_CONDITIONS,
  DEFAULT_NOTIFY,
  LEGACY_CONDITION_KIND,
  conditionText,
  type Alert,
  type AlertCondition,
  type AlertConditionKind,
  type AlertEdit,
  type AlertInput,
  type AlertList,
  type AlertStatus,
  type LegacyAlertCondition,
} from '../../../shared/alerts.ts';
import { loadJson, saveJson } from './storage';

export type { Alert, AlertCondition, AlertEdit, AlertInput, AlertList, LegacyAlertCondition };

export const SEEN_KEY = 'alerts.seen.v1';
export const SOUND_KEY = 'alerts.sound.v1';
/** The seen record keeps at most this many keys (the newest). */
export const SEEN_CAP = 500;

export const NETWORK_ERROR = 'Could not reach the Vost server';

export const CONDITION_LABEL: Record<AlertConditionKind, string> = {
  'crosses-above': 'Crosses above',
  'crosses-below': 'Crosses below',
  crossing: 'Crossing',
  'greater-than': 'Greater than',
  'less-than': 'Less than',
  'entering-channel': 'Entering channel',
  'exiting-channel': 'Exiting channel',
  'inside-channel': 'Inside channel',
  'outside-channel': 'Outside channel',
  'moving-up': 'Moving up',
  'moving-down': 'Moving down',
};

export const STATUS_LABEL: Record<AlertStatus, string> = { active: 'Active', paused: 'Paused', triggered: 'Triggered', expired: 'Expired' };

export const conditionLabel = (kind: AlertConditionKind): string => CONDITION_LABEL[kind] ?? kind;

/** The single-level form's name for a kind, when it has one. */
export const legacyConditionOf = (kind: AlertConditionKind): LegacyAlertCondition | undefined => ALERT_CONDITIONS.find((c) => LEGACY_CONDITION_KIND[c] === kind);

/** A level or price as people read it: grouped thousands, up to 8 decimals. */
export function fmtLevel(n: number): string {
  return n.toLocaleString('en-US', { maximumFractionDigits: 8 });
}

/** "Crosses above 65,000", "Inside channel 100 - 120", "Moving up 5% in 10 bars" */
export function conditionSummary(c: AlertCondition): string {
  if ('level' in c) return `${conditionLabel(c.kind)} ${fmtLevel(c.level)}`;
  if ('upper' in c) return `${conditionLabel(c.kind)} ${fmtLevel(c.lower)} - ${fmtLevel(c.upper)}`;
  return `${conditionLabel(c.kind)} ${c.percent}% in ${c.bars} ${c.bars === 1 ? 'bar' : 'bars'}`;
}

/* ------------------------------ the panel's list ------------------------------ */

export type AlertTab = 'active' | 'history';

/** Which tab of the panel lists an alert. */
export const alertTab = (a: Pick<Alert, 'status'>): AlertTab => (a.status === 'active' || a.status === 'paused' ? 'active' : 'history');

/** The alerts of one tab, newest first. */
export const tabAlerts = (list: readonly Alert[], tab: AlertTab): Alert[] => list.filter((a) => alertTab(a) === tab).sort((a, b) => b.createdAt - a.createdAt);

/** The alerts whose symbol or note holds the query, ignoring case. A blank query keeps them all. */
export function searchAlerts(list: readonly Alert[], query: string): Alert[] {
  const q = query.trim().toLowerCase();
  return q ? list.filter((a) => a.symbol.toLowerCase().includes(q) || a.note.toLowerCase().includes(q)) : [...list];
}

export function alertCounts(list: readonly Alert[]): { active: number; paused: number; total: number } {
  return {
    active: list.filter((a) => a.status === 'active').length,
    paused: list.filter((a) => a.status === 'paused').length,
    total: list.length,
  };
}

/** How a row words each kind, between "Price" and the values. */
const CONDITION_PHRASE: Record<AlertConditionKind, string> = {
  'crosses-above': 'crosses up',
  'crosses-below': 'crosses down',
  crossing: 'crosses',
  'greater-than': 'is above',
  'less-than': 'is below',
  'entering-channel': 'enters channel',
  'exiting-channel': 'exits channel',
  'inside-channel': 'is inside channel',
  'outside-channel': 'is outside channel',
  'moving-up': 'moves up',
  'moving-down': 'moves down',
};

/** "Price is above 49,750.9"; several conditions are joined with "and". */
export function rowSummary(a: Pick<Alert, 'conditions'>): string {
  // The values are those of `conditionSummary`, after its label.
  const phrases = a.conditions.map((c) => `${CONDITION_PHRASE[c.kind]} ${conditionSummary(c).slice(conditionLabel(c.kind).length + 1)}`);
  return `Price ${phrases.join(' and ')}`;
}

/**
 * The next round level strictly above a price, in steps of a tenth of its leading power of ten: 49,750.9 gives 50,000
 * and 0.4321 gives 0.44. Null without a positive price.
 */
export function nextRoundLevel(price: number): number | null {
  if (!Number.isFinite(price) || price <= 0) return null;
  const exp = Math.floor(Math.log10(price)) - 1;
  // Whole numbers of steps, divided for a step below 1, so 44 steps of 0.01 read 0.44 and not 0.44000000000000006.
  const at = (n: number): number => (exp < 0 ? n / 10 ** -exp : n * 10 ** exp);
  // The nudge keeps a price on a level (which division may put a hair under it) from answering itself.
  let n = Math.floor((exp < 0 ? price * 10 ** -exp : price / 10 ** exp) + 1e-9) + 1;
  while (at(n) <= price) n++;
  return at(n);
}

/** What one firing shows and plays: the popup as the alert asks, and its sound unless the global switch is off. */
export function firingEffects(alert: { notify?: Alert['notify'] }, soundOn: boolean): { popup: boolean; sound: string | null } {
  return {
    popup: alert.notify?.toast !== false,
    sound: soundOn ? (alert.notify?.sound ?? DEFAULT_NOTIFY.sound) : null,
  };
}

/** Deletes the alerts one by one (there is no delete-all call); a failure does not stop the rest. */
export async function deleteAlerts(ids: readonly string[], onDeleted: (id: string) => void, del: (id: string) => Promise<void> = deleteAlert): Promise<string | null> {
  const failures: string[] = [];
  for (const id of ids) {
    try {
      await del(id);
      onDeleted(id);
    } catch (err) {
      failures.push(err instanceof Error ? err.message : String(err));
    }
  }
  if (failures.length === 0) return null;
  return `Could not delete ${failures.length} of ${ids.length} ${ids.length === 1 ? 'alert' : 'alerts'}: ${failures[0]}`;
}

/** "BTCUSDT crossed up 65,000 (at 65,012) - note" */
export function announcementText(a: Alert): string {
  const at = a.triggerPrice != null ? ` (at ${fmtLevel(a.triggerPrice)})` : '';
  const words = (a.message ?? a.note).trim();
  const note = words ? ` - ${words}` : '';
  return `${a.symbol} ${a.conditions.map((c) => conditionText(c, fmtLevel)).join(' and ')}${at}${note}`;
}

/* ------------------------------ seen record ------------------------------ */

/** One firing of an alert. A re-armed alert keeps its id, so the time is part of the key. */
export const seenKey = (a: Pick<Alert, 'id' | 'triggeredAt'>): string => `${a.id}:${a.triggeredAt}`;

const idOfKey = (key: string): string => key.slice(0, key.lastIndexOf(':'));

/** Reads the stored record; anything but an array of strings reads as empty. */
export function loadSeen(): string[] {
  const raw = loadJson<unknown>(SEEN_KEY, []);
  if (!Array.isArray(raw)) return [];
  return raw.filter((k): k is string => typeof k === 'string').slice(-SEEN_CAP);
}

export function saveSeen(keys: readonly string[]): void {
  saveJson(SEEN_KEY, keys.slice(-SEEN_CAP));
}

/** Adds keys (newest last), keeps at most `cap`. */
export function addSeen(seen: readonly string[], keys: readonly string[], cap = SEEN_CAP): string[] {
  const next = [...seen.filter((k) => !keys.includes(k)), ...keys];
  return next.length > cap ? next.slice(next.length - cap) : next;
}

/** Drops the keys of alerts that no longer exist. */
export function pruneSeen(seen: readonly string[], alerts: readonly Alert[]): string[] {
  const ids = new Set(alerts.map((a) => a.id));
  return seen.filter((k) => ids.has(idOfKey(k)));
}

/** Triggered alerts whose current firing is not in the seen record. */
export function unseenTriggers(alerts: readonly Alert[], seen: readonly string[] | ReadonlySet<string>): Alert[] {
  const set = seen instanceof Set ? seen : new Set(seen);
  return alerts.filter((a) => a.status === 'triggered' && a.triggeredAt != null && !set.has(seenKey(a)));
}

export function loadSound(): boolean {
  return loadJson<unknown>(SOUND_KEY, true) !== false;
}

export function saveSound(on: boolean): void {
  saveJson(SOUND_KEY, on);
}

/* ------------------------------ API ------------------------------ */

export async function call<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, init);
  } catch {
    throw new Error(NETWORK_ERROR);
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as Partial<ApiError> | null;
    throw new Error(typeof body?.error === 'string' && body.error ? body.error : `HTTP ${res.status}`);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export const JSON_HEADERS = { 'content-type': 'application/json' };

export const fetchAlerts = (): Promise<AlertList> => call<AlertList>('/api/alerts');

export const createAlert = (input: AlertInput): Promise<Alert> =>
  call<Alert>('/api/alerts', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(input) });

export const editAlert = (id: string, edit: AlertEdit): Promise<Alert> =>
  call<Alert>(`/api/alerts/${encodeURIComponent(id)}`, { method: 'PUT', headers: JSON_HEADERS, body: JSON.stringify(edit) });

export const deleteAlert = (id: string): Promise<void> =>
  call<void>(`/api/alerts/${encodeURIComponent(id)}`, { method: 'DELETE', headers: JSON_HEADERS });

export const sendTelegramTest = (): Promise<void> =>
  call<void>('/api/alerts/telegram-test', { method: 'POST', headers: JSON_HEADERS, body: '{}' });
