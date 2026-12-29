import { describe, expect, it } from 'vitest';
import { DEFAULT_TPO_SETTINGS, isDefaultTpoSettings, sanitizeTpoSettings } from './tpoSettings';

describe('tpo settings', () => {
  it('starts as the still shows', () => {
    expect(DEFAULT_TPO_SETTINGS).toEqual({
      session: 'daily',
      profileLength: 0,
      customSessions: false,
      dayEvening: false,
      tradingHour: 'chart',
      startMinutes: 0,
      endMinutes: 0,
      timeZone: 'utc',
      blockMinutes: 30,
      rowTicks: null,
      compositeSessions: 0,
      valueAreaPct: 70,
    });
    for (const raw of [undefined, null, 'x', [], {}]) expect(sanitizeTpoSettings(raw)).toEqual(DEFAULT_TPO_SETTINGS);
  });

  it('keeps every good value', () => {
    const good = {
      session: 'weekly',
      profileLength: 4,
      customSessions: true,
      dayEvening: true,
      tradingHour: 'custom',
      startMinutes: 570,
      endMinutes: 1439,
      timeZone: 'browser',
      blockMinutes: 10,
      rowTicks: 5,
      compositeSessions: 3,
      valueAreaPct: 68,
    };
    expect(sanitizeTpoSettings(good)).toEqual(good);
  });

  it.each([
    ['session', 'yearly'],
    ['profileLength', -1],
    ['profileLength', 1.5],
    ['customSessions', 'true'],
    ['dayEvening', 1],
    ['tradingHour', 'regular'],
    ['startMinutes', 1440],
    ['endMinutes', -1],
    ['timeZone', 'America/New_York'],
    ['blockMinutes', 45],
    ['rowTicks', 3],
    ['compositeSessions', 2.5],
    ['valueAreaPct', 0],
  ])('reads a bad %s (%s) as its default, alone', (field, value) => {
    const kept = { ...DEFAULT_TPO_SETTINGS, session: 'monthly', blockMinutes: 60 };
    const out = sanitizeTpoSettings({ ...kept, [field]: value });
    expect(out).toEqual({ ...kept, [field]: DEFAULT_TPO_SETTINGS[field as keyof typeof DEFAULT_TPO_SETTINGS] });
  });

  it('knows the defaults whatever the key order', () => {
    expect(isDefaultTpoSettings({ ...DEFAULT_TPO_SETTINGS })).toBe(true);
    expect(isDefaultTpoSettings(Object.fromEntries(Object.entries(DEFAULT_TPO_SETTINGS).reverse()) as never)).toBe(true);
    expect(isDefaultTpoSettings({ ...DEFAULT_TPO_SETTINGS, compositeSessions: 2 })).toBe(false);
  });
});
