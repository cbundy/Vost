import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Alert } from '../../../shared/alerts.ts';
import { seedStorageForTest } from './storage';
import { seedRaw } from '../state/stateTestKit';
import { NETWORK_ERROR, SEEN_CAP, addSeen, announcementText, conditionLabel, conditionSummary, createAlert, legacyConditionOf, loadSeen, pruneSeen, seenKey, unseenTriggers, alertCounts, alertTab, deleteAlerts, firingEffects, nextRoundLevel, rowSummary, searchAlerts, tabAlerts } from './alerts';

const alert = (over: Partial<Alert> = {}): Alert => ({
  id: 'a1', provider: 'binance', symbol: 'BTCUSDT', conditions: [{ kind: 'crosses-above', level: 65000 }], note: '', createdAt: 1,
  interval: '1m', check: 'instant', trigger: 'once', expiresAt: null, notify: { toast: true, email: false, webhook: null, sound: 'default' },
  fireCount: 0, lastFiredAt: null, lastBarTime: null, lastFiredBar: null, held: false,
  status: 'active', lastPrice: null, triggeredAt: null, triggerPrice: null, ...over,
});
const fired = (over: Partial<Alert> = {}): Alert => alert({ status: 'triggered', triggeredAt: 1000, triggerPrice: 65012, telegram: 'sent', ...over });

describe('unseenTriggers', () => {
  it('returns triggered alerts whose firing is not seen', () => {
    const a = fired({ id: 'a' });
    const b = fired({ id: 'b' });
    expect(unseenTriggers([a, b], [seenKey(a)])).toEqual([b]);
    expect(unseenTriggers([a, b], new Set([seenKey(a), seenKey(b)]))).toEqual([]);
  });
  it('ignores active alerts', () => {
    expect(unseenTriggers([alert()], [])).toEqual([]);
  });
  it('ignores seen keys of deleted alerts', () => {
    expect(unseenTriggers([fired({ id: 'b' })], ['gone:1000'])).toHaveLength(1);
  });
  it('counts a re-armed alert that fired again as unseen', () => {
    const first = fired({ triggeredAt: 1000 });
    const again = fired({ triggeredAt: 2000 });
    expect(unseenTriggers([again], [seenKey(first)])).toEqual([again]);
  });
});

describe('seen record', () => {
  it('is bounded at its cap, newest kept', () => {
    const keys = Array.from({ length: SEEN_CAP + 20 }, (_, i) => `a${i}:1`);
    const out = addSeen([], keys);
    expect(out).toHaveLength(SEEN_CAP);
    expect(out.at(-1)).toBe(keys.at(-1));
    expect(out[0]).toBe('a20:1');
    expect(addSeen(['x:1', 'y:1'], ['x:1'])).toEqual(['y:1', 'x:1']);
  });
  it('is pruned to alerts that still exist', () => {
    expect(pruneSeen(['a:1', 'b:2', 'a:3'], [alert({ id: 'a' })])).toEqual(['a:1', 'a:3']);
  });
  it('reads a malformed stored value as empty', () => {
    seedStorageForTest();
    try {
      seedRaw('alerts.seen.v1', '{"not":"an array"}');
      expect(loadSeen()).toEqual([]);
      seedRaw('alerts.seen.v1', 'not json');
      expect(loadSeen()).toEqual([]);
      seedRaw('alerts.seen.v1', '["a:1", 5, null]');
      expect(loadSeen()).toEqual(['a:1']);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('labels', () => {
  it('names the conditions', () => {
    expect(conditionLabel('crosses-above')).toBe('Crosses above');
    expect(conditionLabel('crosses-below')).toBe('Crosses below');
    expect(conditionLabel('crossing')).toBe('Crossing');
    expect(legacyConditionOf('crosses-below')).toBe('crossing-down');
    expect(legacyConditionOf('greater-than')).toBeUndefined();
  });
  it('sums up every family of condition', () => {
    expect(conditionSummary({ kind: 'crosses-above', level: 65000 })).toBe('Crosses above 65,000');
    expect(conditionSummary({ kind: 'inside-channel', lower: 100, upper: 1200 })).toBe('Inside channel 100 - 1,200');
    expect(conditionSummary({ kind: 'moving-down', percent: 5, bars: 10 })).toBe('Moving down 5% in 10 bars');
  });
  it('joins several conditions in an announcement', () => {
    const conditions: Alert['conditions'] = [{ kind: 'greater-than', level: 1000 }, { kind: 'entering-channel', lower: 1, upper: 2 }];
    expect(announcementText(fired({ conditions }))).toBe('BTCUSDT is above 1,000 and entered the channel 1 - 2 (at 65,012)');
  });
  it('words the filled note of the firing in place of the typed one', () => {
    expect(announcementText(fired({ note: 'at {{close}}', message: 'at 65012' }))).toBe('BTCUSDT crossed up 65,000 (at 65,012) - at 65012');
  });
  it('words an announcement with the price and the note', () => {
    expect(announcementText(fired())).toBe('BTCUSDT crossed up 65,000 (at 65,012)');
    expect(announcementText(fired({ conditions: [{ kind: 'crosses-below', level: 65000 }], note: 'watch it' }))).toBe('BTCUSDT crossed down 65,000 (at 65,012) - watch it');
  });
});

describe("the panel's list", () => {
  it('puts each status on its tab', () => {
    expect(alertTab(alert({ status: 'active' }))).toBe('active');
    expect(alertTab(alert({ status: 'paused' }))).toBe('active');
    expect(alertTab(alert({ status: 'triggered' }))).toBe('history');
    expect(alertTab(alert({ status: 'expired' }))).toBe('history');
  });
  it('lists a tab newest first', () => {
    const list = [alert({ id: 'old', createdAt: 1 }), fired({ id: 'done' }), alert({ id: 'new', createdAt: 2, status: 'paused' })];
    expect(tabAlerts(list, 'active').map((a) => a.id)).toEqual(['new', 'old']);
    expect(tabAlerts(list, 'history').map((a) => a.id)).toEqual(['done']);
  });
  it('searches the symbol and the note, ignoring case', () => {
    const list = [alert({ id: 'a', note: 'Breakout' }), alert({ id: 'b', symbol: 'ETHUSDT' })];
    expect(searchAlerts(list, 'eth').map((a) => a.id)).toEqual(['b']);
    expect(searchAlerts(list, ' BREAK ').map((a) => a.id)).toEqual(['a']);
    expect(searchAlerts(list, '  ')).toHaveLength(2);
    expect(searchAlerts(list, '65,000')).toEqual([]);
  });
  it('counts active, paused and all', () => {
    const list = [alert(), alert({ status: 'paused' }), alert({ status: 'paused' }), fired(), alert({ status: 'expired' })];
    expect(alertCounts(list)).toEqual({ active: 1, paused: 2, total: 5 });
  });
  it('words a row for one condition and for two', () => {
    expect(rowSummary(alert({ conditions: [{ kind: 'greater-than', level: 49750.9 }] }))).toBe('Price is above 49,750.9');
    expect(rowSummary(alert({ conditions: [{ kind: 'crossing', level: 50000 }] }))).toBe('Price crosses 50,000');
    expect(rowSummary(alert({ conditions: [{ kind: 'less-than', level: 10 }, { kind: 'moving-down', percent: 5, bars: 10 }] }))).toBe('Price is below 10 and moves down 5% in 10 bars');
  });
  it('suggests the next round level strictly above the price', () => {
    expect(nextRoundLevel(49750.9)).toBe(50000);
    expect(nextRoundLevel(0.4321)).toBe(0.44);
    expect(nextRoundLevel(0.44)).toBe(0.45);
    expect(nextRoundLevel(0.29)).toBe(0.3);
    expect(nextRoundLevel(50000)).toBe(51000);
    expect(nextRoundLevel(7)).toBe(7.1);
    expect(nextRoundLevel(0)).toBeNull();
    expect(nextRoundLevel(Number.NaN)).toBeNull();
  });
  it('shows the popup as the alert asks and plays its sound unless the switch is off', () => {
    const with_ = (toast: boolean) => alert({ notify: { toast, email: false, webhook: null, sound: 'air-horn' } });
    expect(firingEffects(with_(true), true)).toEqual({ popup: true, sound: 'air-horn' });
    expect(firingEffects(with_(false), true)).toEqual({ popup: false, sound: 'air-horn' });
    expect(firingEffects(with_(true), false)).toEqual({ popup: true, sound: null });
    expect(firingEffects(with_(false), false)).toEqual({ popup: false, sound: null });
    expect(firingEffects({}, true)).toEqual({ popup: true, sound: 'default' });
  });
  it('deletes each alert and reports those that failed', async () => {
    const gone: string[] = [];
    const del = async (id: string) => {
      if (id === 'b') throw new Error('nope');
    };
    expect(await deleteAlerts(['a', 'b', 'c'], (id) => gone.push(id), del)).toBe('Could not delete 1 of 3 alerts: nope');
    expect(gone).toEqual(['a', 'c']);
    expect(await deleteAlerts(['a'], () => undefined, del)).toBeNull();
  });
});

describe('API errors', () => {
  afterEach(() => vi.unstubAllGlobals());
  it("shows the API's own error text", async () => {
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ error: 'level must be a number' }), { status: 400 }));
    await expect(createAlert({ provider: 'binance', symbol: 'X', condition: 'crossing', level: 1 })).rejects.toThrow('level must be a number');
  });
  it('says plainly when the server cannot be reached', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('Failed to fetch');
    });
    await expect(createAlert({ provider: 'binance', symbol: 'X', condition: 'crossing', level: 1 })).rejects.toThrow(NETWORK_ERROR);
  });
});
