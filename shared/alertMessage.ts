/**
 * The `{{...}}` words of an alert's note. The server fills them from the candle
 * that fired the alert, so the popup, Telegram and the webhook word it the same.
 */
import { conditionText, type Alert } from './alerts.ts';
import type { Candle } from './market.ts';
import { catalogEntry } from './providerCatalog.ts';

/** In the order an insert menu lists them. */
export const ALERT_PLACEHOLDERS = [
  { token: '{{alert.name}}', label: 'Alert name' },
  { token: '{{symbol}}', label: 'Symbol' },
  { token: '{{exchange}}', label: 'Exchange' },
  { token: '{{interval}}', label: 'Interval' },
  { token: '{{open}}', label: 'Open' },
  { token: '{{high}}', label: 'High' },
  { token: '{{low}}', label: 'Low' },
  { token: '{{close}}', label: 'Close' },
  { token: '{{volume}}', label: 'Volume' },
  { token: '{{time}}', label: 'Time' },
] as const;

/** Ready-made notes. A note that is JSON is posted to the webhook as it is. */
export const ALERT_FORMATS = [
  { id: 'discord', label: 'Discord', template: '{"content": "{{alert.name}}: {{symbol}} at {{close}}"}' },
  { id: 'telegram', label: 'Telegram', template: '{"chat_id": "<your chat id>", "text": "{{alert.name}}: {{symbol}} at {{close}}"}' },
  {
    id: 'json',
    label: 'JSON',
    template:
      '{"alert": "{{alert.name}}", "symbol": "{{symbol}}", "exchange": "{{exchange}}", "interval": "{{interval}}", "open": {{open}}, "high": {{high}}, "low": {{low}}, "close": {{close}}, "volume": {{volume}}, "time": "{{time}}"}',
  },
] as const;

const fmt = (n: number): string => n.toLocaleString('en-US', { maximumFractionDigits: 20 });

/** An alert has no name of its own: e.g. `BTCUSDT crossed up 65,000`. */
export function alertName(alert: Pick<Alert, 'symbol' | 'conditions'>): string {
  return `${alert.symbol} ${alert.conditions.map((c) => conditionText(c, fmt)).join(' and ')}`;
}

/** A note that opens like a JSON object or list; `{{` opens a placeholder, not an object. */
const JSON_NOTE = /^\s*(\[|\{(?!\{))/;

/**
 * `note` with every known placeholder filled; an unknown `{{...}}` stays as
 * typed. Numbers are plain (no grouping), so JSON may use them unquoted. In a
 * JSON note the words are escaped, so a quote in a symbol cannot break it.
 */
export function fillPlaceholders(note: string, alert: Alert, candle: Candle): string {
  const values: Record<(typeof ALERT_PLACEHOLDERS)[number]['token'], string> = {
    '{{alert.name}}': alertName(alert),
    '{{symbol}}': alert.symbol,
    '{{exchange}}': catalogEntry(alert.provider)?.name ?? alert.provider,
    '{{interval}}': alert.interval,
    '{{open}}': String(candle.open),
    '{{high}}': String(candle.high),
    '{{low}}': String(candle.low),
    '{{close}}': String(candle.close),
    '{{volume}}': String(candle.volume),
    '{{time}}': alert.triggeredAt === null ? '' : new Date(alert.triggeredAt).toISOString(),
  };
  const known = new Map<string, string>(Object.entries(values));
  const json = JSON_NOTE.test(note);
  return note.replace(/\{\{ *([a-z.]+) *\}\}/g, (typed, name: string) => {
    const value = known.get(`{{${name}}}`);
    if (value === undefined) return typed;
    return json ? JSON.stringify(value).slice(1, -1) : value;
  });
}
