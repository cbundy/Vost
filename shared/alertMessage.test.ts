import { describe, expect, it } from 'vitest';
import { ALERT_FORMATS, ALERT_PLACEHOLDERS, alertName, fillPlaceholders } from './alertMessage.ts';
import type { Alert } from './alerts.ts';
import type { Candle } from './market.ts';

const alert = (over: Partial<Alert> = {}): Alert => ({
  id: 'a1', provider: 'binance', symbol: 'BTCUSDT', conditions: [{ kind: 'crosses-above', level: 65000 }], note: '', interval: '5m', check: 'instant',
  trigger: 'once', expiresAt: null, notify: { toast: true, email: false, webhook: null, sound: 'default' }, createdAt: 1, status: 'triggered', fireCount: 1,
  lastFiredAt: Date.UTC(2026, 0, 2, 3, 4, 5), lastPrice: 65012.5, lastBarTime: 0, lastFiredBar: 0, held: true,
  triggeredAt: Date.UTC(2026, 0, 2, 3, 4, 5), triggerPrice: 65012.5, ...over,
});
const candle: Candle = { time: 0, open: 64900, high: 65100.25, low: 64850, close: 65012.5, volume: 1234567.5 };
const fill = (note: string, over: Partial<Alert> = {}) => fillPlaceholders(note, alert(over), candle);

describe('fillPlaceholders', () => {
  it('fills every listed token, numbers plain and the time in ISO UTC', () => {
    expect(ALERT_PLACEHOLDERS.map((p) => fill(p.token))).toEqual([
      'BTCUSDT crossed up 65,000', 'BTCUSDT', 'Binance', '5m', '64900', '65100.25', '64850', '65012.5', '1234567.5', '2026-01-02T03:04:05.000Z',
    ]);
  });
  it('takes spaces inside the braces and fills each occurrence', () => {
    expect(fill('{{ symbol }} {{symbol}} {{  close}}')).toBe('BTCUSDT BTCUSDT 65012.5');
  });
  it('leaves unknown words as typed', () => {
    const note = '{{ticker}} {{Symbol}} {{constructor}} {{ }} {symbol} {{symbol';
    expect(fill(note)).toBe(note);
  });
  it('escapes words in a JSON note only', () => {
    const symbol = 'A"B\\C';
    expect(JSON.parse(fill('{"s": "{{symbol}}"}', { symbol }))).toEqual({ s: symbol });
    expect(fill('{{symbol}} up', { symbol })).toBe(`${symbol} up`);
  });
});

describe('ALERT_FORMATS', () => {
  it.each(ALERT_FORMATS.map((f) => [f.id, f.template] as const))('%s is valid JSON once filled', (_id, template) => {
    const filled = fill(template, { symbol: 'A"B' });
    expect(filled).not.toContain('{{');
    expect(() => JSON.parse(filled)).not.toThrow();
  });
  it('the JSON one has every placeholder', () => {
    const { template } = ALERT_FORMATS.find((f) => f.id === 'json')!;
    for (const p of ALERT_PLACEHOLDERS) expect(template).toContain(p.token);
  });
});

describe('alertName', () => {
  it.each<[Alert['conditions'], string]>([
    [[{ kind: 'crosses-above', level: 65000 }], 'BTCUSDT crossed up 65,000'],
    [[{ kind: 'inside-channel', lower: 100, upper: 120 }], 'BTCUSDT is inside the channel 100 - 120'],
    [[{ kind: 'greater-than', level: 1 }, { kind: 'moving-up', percent: 5, bars: 10 }], 'BTCUSDT is above 1 and rose 5% in 10 bars'],
  ])('%j', (conditions, name) => {
    expect(alertName(alert({ conditions }))).toBe(name);
  });
});
