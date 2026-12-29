import { describe, expect, it } from 'vitest';
import { ALERT_CONDITION_KINDS, ALERT_TRIGGERS, type Alert, type AlertCondition, type AlertInput } from '../../../shared/alerts.ts';
import {
  CONDITION_TAG,
  alertInterval,
  buildEdit,
  buildInput,
  chipPrice,
  draftFromAlert,
  draftSummary,
  expiresAtOf,
  fmtInput,
  insertAt,
  intervalRefusal,
  newCondition,
  newDraft,
  parseNumber,
  validateDraft,
  type AlertDraft,
  type DraftCondition,
  type ExpiryOption,
} from './alertForm';

const NOW = 1_800_000_000_000;
const market = { provider: 'binance', symbol: 'BTCUSDT', interval: '1h' } as const;
const DAY = 86_400_000;

const condition = (over: Partial<DraftCondition>): DraftCondition => ({ ...newCondition(), ...over });
const draft = (over: Partial<AlertDraft> = {}): AlertDraft => ({ ...newDraft({ price: 49750.9 }), ...over });

/** The body of an untouched draft. */
const body = (over: Partial<AlertInput> = {}): AlertInput => ({
  provider: 'binance',
  symbol: 'BTCUSDT',
  interval: '1h',
  conditions: [{ kind: 'greater-than', level: 49750.9 }],
  check: 'instant',
  trigger: 'once',
  expiresAt: NOW + 60 * DAY,
  notify: { toast: true, email: false, webhook: null, sound: 'default' },
  note: '',
  ...over,
});

const alert = (over: Partial<Alert> = {}): Alert => ({
  id: 'a1', provider: 'binance', symbol: 'BTCUSDT', conditions: [{ kind: 'greater-than', level: 1 }], note: '', createdAt: 1,
  interval: '5m', check: 'instant', trigger: 'once', expiresAt: null, notify: { toast: true, email: false, webhook: null, sound: 'default' },
  fireCount: 0, lastFiredAt: null, lastBarTime: null, lastFiredBar: null, held: false,
  status: 'active', lastPrice: null, triggeredAt: null, triggerPrice: null, ...over,
});

/** A typed condition of each kind, and what is sent for it. */
function sample(kind: (typeof ALERT_CONDITION_KINDS)[number]): [DraftCondition, AlertCondition] {
  switch (CONDITION_TAG[kind]) {
    case 'Channel':
      return [condition({ kind, upper: '51,000', lower: '49,000.5' }), { kind, upper: 51000, lower: 49000.5 } as AlertCondition];
    case 'Moving':
      return [condition({ kind, percent: '2.5', bars: '10' }), { kind, percent: 2.5, bars: 10 } as AlertCondition];
    default:
      return [condition({ kind, level: '50,000' }), { kind, level: 50000 } as AlertCondition];
  }
}

describe('buildInput', () => {
  it('sends the untouched draft with no legacy field', () => {
    const input = buildInput(draft(), market, NOW);
    expect(input).toStrictEqual(body());
    expect(input).not.toHaveProperty('condition');
    expect(input).not.toHaveProperty('level');
  });

  it.each(ALERT_CONDITION_KINDS)('sends %s with its own values only', (kind) => {
    const [typed, sent] = sample(kind);
    expect(buildInput(draft({ conditions: [typed] }), market, NOW)).toStrictEqual(body({ conditions: [sent] }));
  });

  it('sends five conditions in order', () => {
    const samples = ALERT_CONDITION_KINDS.slice(3, 8).map(sample);
    expect(buildInput(draft({ conditions: samples.map((s) => s[0]) }), market, NOW)).toStrictEqual(body({ conditions: samples.map((s) => s[1]) }));
  });

  it('sends each check and trigger', () => {
    expect(buildInput(draft({ check: 'close' }), market, NOW)).toStrictEqual(body({ check: 'close' }));
    for (const trigger of ALERT_TRIGGERS) expect(buildInput(draft({ trigger }), market, NOW)).toStrictEqual(body({ trigger }));
  });

  it.each([
    ['1h', 3_600_000],
    ['6h', 6 * 3_600_000],
    ['24h', DAY],
    ['7d', 7 * DAY],
    ['30d', 30 * DAY],
    ['60d', 60 * DAY],
  ] as const)('expires %s after it is sent', (expiry, ms) => {
    expect(buildInput(draft({ expiry }), market, NOW)).toStrictEqual(body({ expiresAt: NOW + ms }));
  });

  it('sends null for an alert that never expires', () => {
    expect(buildInput(draft({ expiry: 'never' }), market, NOW)).toStrictEqual(body({ expiresAt: null }));
  });

  it('sends what was chosen to notify with, and the typed note only as a custom message', () => {
    const chosen = draft({ toast: false, email: true, webhook: ' https://example.com/hook ', sound: 'air-horn', messageMode: 'custom', note: 'at {{close}}' });
    expect(buildInput(chosen, market, NOW)).toStrictEqual(
      body({ notify: { toast: false, email: true, webhook: 'https://example.com/hook', sound: 'air-horn' }, note: 'at {{close}}' }),
    );
    expect(buildInput(draft({ messageMode: 'default', note: 'kept aside' }), market, NOW)).toStrictEqual(body());
  });
});

describe('editing', () => {
  it('leaves the expiry out while it is kept', () => {
    const stored = alert({ expiresAt: NOW + DAY });
    const d = draftFromAlert(stored, NOW);
    expect(d.expiry).toBe('keep');
    expect(buildEdit(d, stored, NOW)).not.toHaveProperty('expiresAt');
  });

  it('cannot keep an expiry already past', () => {
    expect(draftFromAlert(alert({ expiresAt: NOW - 1 }), NOW).expiry).toBe('60d');
  });

  it.each(ALERT_CONDITION_KINDS)('round-trips a stored %s alert unchanged', (kind) => {
    const stored = alert({
      conditions: [sample(kind)[1]],
      check: 'close',
      trigger: 'every-time',
      note: 'watch {{symbol}}',
      notify: { toast: false, email: true, webhook: 'https://example.com/h?t=1', sound: 'air-horn' },
    });
    const { interval, conditions, check, trigger, expiresAt, notify, note } = stored;
    expect(buildEdit(draftFromAlert(stored, NOW), stored, NOW)).toStrictEqual({ interval, conditions, check, trigger, expiresAt, notify, note });
  });

  it('keeps every digit of a stored number', () => {
    for (const level of [0.000000012345, 1234567.123456789, 0.1, 1e-7, 65000]) {
      const stored = alert({ conditions: [{ kind: 'less-than', level }] });
      expect(buildEdit(draftFromAlert(stored, NOW), stored, NOW).conditions).toStrictEqual(stored.conditions);
    }
  });
});

describe('numbers', () => {
  it('groups thousands', () => {
    expect(fmtInput(49750.9)).toBe('49,750.9');
    expect(fmtInput(1234567)).toBe('1,234,567');
  });
  it('reads a comma as a thousands separator only', () => {
    expect(parseNumber('49,750.9')).toBe(49750.9);
    for (const text of ['1,5', '12,34', '', 'abc', '0x10', 'Infinity']) expect(parseNumber(text)).toBeNaN();
  });
  it("raises the price by a chip's percentage in the price's own decimals", () => {
    expect(chipPrice(49750.9, 0.5)).toBe(49999.7);
    expect(chipPrice(0.4321, 10)).toBe(0.4753);
    // Never more than 8 decimals.
    expect(chipPrice(0.000012345678912, 1)).toBe(0.00001247);
  });
});

describe('newDraft', () => {
  it("starts on Greater than at the current price, or at the chart menu's price", () => {
    expect(newDraft({ price: 49750.9 }).conditions).toStrictEqual([condition({ level: '49,750.9' })]);
    expect(newDraft({ price: 49750.9, level: 48000 }).conditions[0].level).toBe('48,000');
    expect(newDraft({}).conditions[0].level).toBe('');
  });
  it('defaults to a toast, the default sound and 60 days', () => {
    expect(newDraft({})).toMatchObject({ check: 'instant', trigger: 'once', expiry: '60d', toast: true, email: false, webhook: '', sound: 'default', messageMode: 'default' });
  });
});

describe('draftSummary', () => {
  it('words the conditions as a row does', () => {
    expect(draftSummary(draft())).toBe('Price is above 49,750.9');
    expect(draftSummary(draft({ conditions: [condition({ level: '1' }), condition({ kind: 'less-than', level: '2' })] }))).toBe('Price is above 1 and is below 2');
  });
  it('says nothing while a condition is invalid', () => {
    expect(draftSummary(draft({ conditions: [condition({ level: '1' }), condition({})] }))).toBeNull();
  });
});

describe('validateDraft', () => {
  const first = (over: Partial<DraftCondition>) => validateDraft(draft({ conditions: [condition(over)] })).first;

  it('passes a valid draft of every kind', () => {
    for (const kind of ALERT_CONDITION_KINDS) {
      const errors = validateDraft(draft({ conditions: [sample(kind)[0]], webhook: 'http://example.com' }));
      expect(errors).toStrictEqual({ conditions: [{}], webhook: undefined, note: undefined, first: null });
    }
  });

  it('asks for a number above zero', () => {
    for (const level of ['', '0', '-1', 'abc']) expect(first({ level })).toBe('Enter a number.');
    expect(first({ kind: 'moving-up', percent: '1', bars: '' })).toBe('Enter a number.');
  });

  it('wants the channel in order', () => {
    expect(first({ kind: 'inside-channel', lower: '2', upper: '1' })).toBe('Lower must be below upper.');
    expect(first({ kind: 'inside-channel', lower: '2', upper: '2' })).toBe('Lower must be below upper.');
  });

  it('bounds the bars and the percentage', () => {
    for (const bars of ['0', '101', '1.5']) expect(first({ kind: 'moving-up', percent: '1', bars })).toBe('Bars must be a whole number from 1 to 100.');
    expect(first({ kind: 'moving-up', percent: '1001', bars: '1' })).toBe('At most 1000%.');
    expect(first({ kind: 'moving-up', percent: '1000', bars: '100' })).toBeNull();
  });

  it('takes only an http or https address without credentials as a webhook', () => {
    for (const webhook of ['example.com', 'ftp://example.com', 'https://u:p@example.com', `https://example.com/${'a'.repeat(2000)}`]) {
      expect(validateDraft(draft({ webhook })).first).toBe('Enter an http or https address.');
    }
    expect(validateDraft(draft({ webhook: '   ' })).first).toBeNull();
  });

  it('bounds a custom note that a format or variable made too long', () => {
    expect(validateDraft(draft({ messageMode: 'custom', note: 'a'.repeat(2001) })).first).toBe('At most 2000 characters.');
  });

  it('reports each condition on its own', () => {
    expect(validateDraft(draft({ conditions: [condition({ level: '1' }), condition({})] })).conditions).toStrictEqual([{}, { level: 'Enter a number.' }]);
  });
});

describe('insertAt', () => {
  it('inserts at the start, middle and end, with the caret after the token', () => {
    expect(insertAt('abcd', '{{x}}', 0)).toEqual({ text: '{{x}}abcd', cursor: 5 });
    expect(insertAt('abcd', '{{x}}', 2)).toEqual({ text: 'ab{{x}}cd', cursor: 7 });
    expect(insertAt('abcd', '{{x}}', 4)).toEqual({ text: 'abcd{{x}}', cursor: 9 });
  });
  it('replaces a selection', () => {
    expect(insertAt('abcd', 'X', 1, 3)).toEqual({ text: 'aXd', cursor: 2 });
  });
});

describe('the interval', () => {
  it("takes the chart's timeframe when the provider offers it", () => {
    expect(alertInterval('binance', '1h')).toBe('1h');
  });
  it('refuses a built or custom one and names what the provider offers', () => {
    expect(alertInterval('binance', '2h')).toBeNull();
    expect(alertInterval('binance', '7m')).toBeNull();
    expect(intervalRefusal('binance')).toBe("Alerts check Binance's own intervals: switch the chart to one of 1m, 5m, 15m, 30m, 1h, 4h, 1d, 1w, 1M.");
  });
});

describe('expiresAtOf', () => {
  it('leaves a kept expiry unset', () => {
    expect(expiresAtOf('keep' satisfies ExpiryOption, NOW)).toBeUndefined();
  });
});
