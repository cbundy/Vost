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
      colorScheme: 'scheme-2',
      customColorsOn: false,
      customColors: null,
      blockDisplay: 'both',
      font: 'default',
      fontWeight: 'default',
      colorMode: 'period',
      colorPerSession: false,
      outsideVa: true,
      outsideColor: null,
      highlightStartEnd: false,
      highlightOpen: false,
      highlightClose: false,
      levelLineStyle: 'dashed',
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
      colorScheme: 'scheme-24',
      customColorsOn: true,
      customColors: ['#000000', '#AbCdEf', '#123456', '#ffffff'],
      blockDisplay: 'letters',
      font: 'mono',
      fontWeight: 'bold',
      colorMode: 'gradient',
      colorPerSession: true,
      outsideVa: false,
      outsideColor: '#ff0000',
      highlightStartEnd: true,
      highlightOpen: true,
      highlightClose: true,
      levelLineStyle: 'dotted',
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
    ['colorScheme', 'scheme-99'],
    ['customColorsOn', 'on'],
    ['customColors', ['#000000', '#000000', '#000000']],
    ['customColors', ['#000000', '#000000', '#000000', '#000000', '#000000']],
    ['customColors', ['#000000', '#000000', '#000000', 'red']],
    ['customColors', '#000000'],
    ['blockDisplay', 'both+'],
    ['font', 'Arial'],
    ['fontWeight', 600],
    ['colorMode', 'delta'],
    ['colorPerSession', 1],
    ['outsideVa', 'false'],
    ['outsideColor', '#fff'],
    ['highlightStartEnd', 'yes'],
    ['highlightOpen', 1],
    ['highlightClose', null],
    ['levelLineStyle', 'wavy'],
  ])('reads a bad %s (%s) as its default, alone', (field, value) => {
    const kept = { ...DEFAULT_TPO_SETTINGS, session: 'monthly', blockMinutes: 60 };
    const out = sanitizeTpoSettings({ ...kept, [field]: value });
    expect(out).toEqual({ ...kept, [field]: DEFAULT_TPO_SETTINGS[field as keyof typeof DEFAULT_TPO_SETTINGS] });
  });

  it('reads a save made before the Color tab as the default chart', () => {
    const old = Object.fromEntries(Object.entries(DEFAULT_TPO_SETTINGS).slice(0, 12));
    expect(Object.keys(old).at(-1)).toBe('valueAreaPct');
    expect(sanitizeTpoSettings(old)).toEqual(DEFAULT_TPO_SETTINGS);
    expect(isDefaultTpoSettings(old as never)).toBe(true);
  });

  it('knows the defaults whatever the key order', () => {
    expect(isDefaultTpoSettings({ ...DEFAULT_TPO_SETTINGS })).toBe(true);
    expect(isDefaultTpoSettings(Object.fromEntries(Object.entries(DEFAULT_TPO_SETTINGS).reverse()) as never)).toBe(true);
    expect(isDefaultTpoSettings({ ...DEFAULT_TPO_SETTINGS, compositeSessions: 2 })).toBe(false);
  });
});
