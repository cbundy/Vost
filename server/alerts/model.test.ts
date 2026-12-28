import { describe, expect, it } from 'vitest';
import type { Alert } from '../../shared/alerts.ts';
import { MAX_ALERTS, editAlert, newAlert, parseAlertEdit, parseAlertInput } from './model.ts';

const ok = { provider: 'binance', symbol: ' btcusdt ', condition: 'crossing-up', level: 5, note: 'x' };
const make = (over: object = {}): Alert => newAlert(parseAlertInput({ ...ok, ...over }, 0), 'a1', 1);
const defaults = {
  interval: '1m',
  check: 'instant',
  trigger: 'once',
  expiresAt: null,
  notify: { toast: true, email: false, webhook: null, sound: 'default' },
  status: 'active',
};
const fired: Alert = { ...make(), status: 'triggered', fireCount: 1, lastFiredAt: 9, triggeredAt: 9, triggerPrice: 6, lastPrice: 6, lastBarTime: 60, lastFiredBar: 60, held: true };

describe('parseAlertInput', () => {
  it('trims and upper-cases the symbol, ignores unknown fields and maps the single-level form', () => {
    expect(parseAlertInput({ ...ok, extra: 1 }, 0)).toEqual({ provider: 'binance', symbol: 'BTCUSDT', conditions: [{ kind: 'crosses-above', level: 5 }], note: 'x', ...defaults });
    expect(parseAlertInput({ ...ok, condition: 'crossing-down' }, 0).conditions).toEqual([{ kind: 'crosses-below', level: 5 }]);
    expect(parseAlertInput({ ...ok, condition: 'crossing' }, 0).conditions).toEqual([{ kind: 'crossing', level: 5 }]);
  });
  it('takes every new field', () => {
    const conditions = [
      { kind: 'greater-than', level: 1 },
      { kind: 'inside-channel', upper: 3, lower: 2 },
      { kind: 'moving-up', percent: 1000, bars: 100 },
    ];
    const fields = {
      conditions,
      interval: '1h',
      check: 'close',
      trigger: 'every-time',
      expiresAt: 5000,
      notify: { toast: false, email: true, webhook: 'https://example.com/hook', sound: 'bell' },
      status: 'paused',
      note: 'n'.repeat(2000),
    };
    expect(parseAlertInput({ provider: 'binance', symbol: 'X', ...fields }, 0)).toEqual({ provider: 'binance', symbol: 'X', ...fields });
  });
  it('defaults the interval to the provider smallest timeframe and fills in notify', () => {
    expect(parseAlertInput({ ...ok, notify: { email: true } }, 0).notify).toEqual({ ...defaults.notify, email: true });
  });
  it('note is optional', () => {
    expect(parseAlertInput({ ...ok, note: undefined }, 0).note).toBe('');
  });
  it.each([
    ['unknown provider', { ...ok, provider: 'nope' }],
    ['demo', { ...ok, provider: 'demo' }],
    ['csv', { ...ok, provider: 'csv' }],
    ['empty symbol', { ...ok, symbol: '   ' }],
    ['long symbol', { ...ok, symbol: 'A'.repeat(41) }],
    ['bad condition', { ...ok, condition: 'up' }],
    ['level 0', { ...ok, level: 0 }],
    ['negative level', { ...ok, level: -1 }],
    ['NaN level', { ...ok, level: NaN }],
    ['string level', { ...ok, level: '5' }],
    ['long note', { ...ok, note: 'n'.repeat(2001) }],
    ['not an object', 'x'],
    ['array', []],
  ])('rejects %s', (_name, body) => {
    expect(() => parseAlertInput(body, 0)).toThrow();
  });

  const one = (c: object) => ({ conditions: [c], condition: undefined, level: undefined });
  const gt = { kind: 'greater-than', level: 1 };
  it.each<[string, object, RegExp]>([
    ['both forms', { conditions: [gt] }, /conditions.*condition/],
    ['no condition at all', { condition: undefined, level: undefined }, /condition must be one of/],
    ['more than 5 conditions', { conditions: Array(6).fill(gt), condition: undefined, level: undefined }, /1 to 5/],
    ['no conditions', { conditions: [], condition: undefined, level: undefined }, /1 to 5/],
    ['a bad kind', one({ kind: 'sideways' }), /conditions\[0\]\.kind/],
    ['a level kind without level', one({ kind: 'less-than' }), /conditions\[0\]\.level/],
    ['a channel upside down', one({ kind: 'inside-channel', lower: 2, upper: 1 }), /conditions\[0\]\.lower/],
    ['a channel at 0', one({ kind: 'inside-channel', lower: 0, upper: 1 }), /conditions\[0\]\.lower/],
    ['a move of 0', one({ kind: 'moving-up', percent: 0, bars: 1 }), /conditions\[0\]\.percent/],
    ['a move above 1000', one({ kind: 'moving-up', percent: 1001, bars: 1 }), /conditions\[0\]\.percent/],
    ['0 bars', one({ kind: 'moving-down', percent: 1, bars: 0 }), /conditions\[0\]\.bars/],
    ['101 bars', one({ kind: 'moving-down', percent: 1, bars: 101 }), /conditions\[0\]\.bars/],
    ['half a bar', one({ kind: 'moving-down', percent: 1, bars: 1.5 }), /conditions\[0\]\.bars/],
    ['an unknown interval', { interval: '2m' }, /interval/],
    ['an interval the provider lacks', { provider: 'coinbase', interval: '4h' }, /interval/],
    ['a bad check', { check: 'later' }, /check/],
    ['a bad trigger', { trigger: 'twice' }, /trigger/],
    ['a bad expiry', { expiresAt: 'tomorrow' }, /expiresAt/],
    ['a bad notify', { notify: 'yes' }, /notify/],
    ['a bad toast', { notify: { toast: 1 } }, /notify\.toast/],
    ['a webhook that is not a URL', { notify: { webhook: 'hook' } }, /notify\.webhook/],
    ['a webhook with another scheme', { notify: { webhook: 'ftp://x/y' } }, /notify\.webhook/],
    ['a webhook with a user and password', { notify: { webhook: 'https://me:secret@x/y' } }, /notify\.webhook/],
    ['a long webhook', { notify: { webhook: `https://x/${'y'.repeat(2000)}` } }, /notify\.webhook/],
    ['an empty sound', { notify: { sound: '' } }, /notify\.sound/],
    ['a long sound', { notify: { sound: 's'.repeat(41) } }, /notify\.sound/],
    ['a status the client cannot set', { status: 'triggered' }, /status/],
    ['a 2001 character note', { note: 'n'.repeat(2001) }, /note/],
  ])('names the field of %s', (_name, over, message) => {
    expect(() => parseAlertInput({ ...ok, ...over }, 0)).toThrow(message);
  });

  it('accepts a 2000 char note and refuses the 501st alert', () => {
    expect(parseAlertInput({ ...ok, note: 'n'.repeat(2000) }, 0).note).toHaveLength(2000);
    expect(() => parseAlertInput(ok, MAX_ALERTS)).toThrow(/500/);
    expect(() => parseAlertInput(ok, MAX_ALERTS - 1)).not.toThrow();
  });
  it('refuses an expiry in the past on create', () => {
    expect(() => newAlert(parseAlertInput({ ...ok, expiresAt: 10 }, 0), 'a', 10)).toThrow(/expiresAt/);
  });
});

describe('parseAlertEdit', () => {
  it('keeps only valid fields and rejects bad ones', () => {
    expect(parseAlertEdit({ level: 3, provider: 'x' })).toEqual({ level: 3 });
    expect(() => parseAlertEdit({ level: 0 })).toThrow();
    expect(() => parseAlertEdit({ condition: 'x' })).toThrow();
    expect(() => parseAlertEdit({ note: 5 })).toThrow();
    expect(() => parseAlertEdit({ level: 3, conditions: [{ kind: 'less-than', level: 1 }] })).toThrow(/not both/);
  });
});

describe('editAlert', () => {
  it('clears the Telegram delivery fields and the evaluator state, keeping the count', () => {
    const again = editAlert({ ...fired, telegram: 'failed', telegramError: 'nope', message: 'm', webhook: 'failed', webhookError: 'HTTP 404' }, { level: 200 }, 20);
    for (const field of ['message', 'webhook', 'webhookError']) expect(again).not.toHaveProperty(field);
    expect(again).not.toHaveProperty('telegram');
    expect(again).not.toHaveProperty('telegramError');
    expect(again).toMatchObject({ status: 'active', fireCount: 1, lastFiredAt: 9, lastPrice: null, lastBarTime: null, lastFiredBar: null, held: false, triggeredAt: null });
  });

  it('changes the first condition only through the single-level form', () => {
    const two = make({ condition: undefined, level: undefined, conditions: [{ kind: 'greater-than', level: 1 }, { kind: 'less-than', level: 9 }] });
    expect(editAlert(two, { level: 2 }, 5).conditions).toEqual([{ kind: 'greater-than', level: 2 }, { kind: 'less-than', level: 9 }]);
    expect(editAlert(two, { condition: 'crossing-down' }, 5).conditions).toEqual([{ kind: 'crosses-below', level: 1 }, { kind: 'less-than', level: 9 }]);
    const channel = make({ condition: undefined, level: undefined, conditions: [{ kind: 'inside-channel', lower: 1, upper: 2 }] });
    expect(() => editAlert(channel, { level: 2 }, 5)).toThrow(/level condition/);
    expect(() => editAlert(channel, { condition: 'crossing' }, 5)).toThrow(/level condition/);
    expect(editAlert(channel, { note: 'n' }, 5).conditions).toEqual(channel.conditions);
  });

  it('pauses without re-arming, and resumes re-armed', () => {
    const paused = editAlert(fired, { status: 'paused' }, 20);
    expect(paused).toEqual({ ...fired, status: 'paused' });
    expect(editAlert(paused, { status: 'active' }, 21)).toMatchObject({ status: 'active', fireCount: 1, lastPrice: null, lastBarTime: null, held: false });
  });

  it('pauses together with other changes', () => {
    expect(editAlert(fired, { status: 'paused', note: 'later' }, 20)).toMatchObject({ status: 'paused', note: 'later', lastPrice: null });
  });

  it('refuses to arm an alert whose expiry has passed, unless the edit moves or clears it', () => {
    const expired: Alert = { ...make({ expiresAt: 10 }), status: 'expired' };
    expect(() => editAlert(expired, { status: 'active' }, 20)).toThrow(/expiresAt/);
    expect(() => editAlert(expired, { note: 'n' }, 20)).toThrow(/expiresAt/);
    expect(() => editAlert(expired, { expiresAt: 15 }, 20)).toThrow(/expiresAt/);
    expect(editAlert(expired, { expiresAt: 30 }, 20)).toMatchObject({ status: 'active', expiresAt: 30 });
    expect(editAlert(expired, { expiresAt: null, status: 'active' }, 20)).toMatchObject({ status: 'active', expiresAt: null });
  });

  it('checks a new interval against the provider and merges notify', () => {
    expect(() => editAlert(make({ provider: 'coinbase' }), { interval: '4h' }, 5)).toThrow(/interval/);
    expect(editAlert(make(), { interval: '4h', notify: { sound: 'bell' } }, 5)).toMatchObject({ interval: '4h', notify: { ...defaults.notify, sound: 'bell' } });
  });
});
