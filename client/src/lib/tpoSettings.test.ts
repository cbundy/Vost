import { describe, expect, it } from 'vitest';
import { DEFAULT_TPO_SETTINGS, isDefaultTpoSettings, sanitizeTpoSettings, tpoShown } from './tpoSettings';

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
      valueAreaMethod: 'two',
      valueAreaFromVolume: false,
      extendLines: 'profile',
      midpoint: false,
      pocOn: true,
      pocColor: null,
      pocThickness: 1,
      pocLabel: true,
      vahOn: true,
      vahColor: null,
      vahThickness: 1,
      vahLabel: true,
      valOn: true,
      valColor: null,
      valThickness: 1,
      valLabel: true,
      initialBalance: false,
      singlePrints: false,
      volumeProfile: false,
      volumeThreshold: 0,
      pocAxisLabel: true,
      pocNameLabel: false,
      pocPriceLine: false,
      showOn: null,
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
      valueAreaMethod: 'one',
      valueAreaFromVolume: true,
      extendLines: 'right',
      midpoint: true,
      pocOn: false,
      pocColor: '#ff0000',
      pocThickness: 0,
      pocLabel: false,
      vahOn: false,
      vahColor: '#00ff00',
      vahThickness: 3,
      vahLabel: false,
      valOn: false,
      valColor: '#AbCdEf',
      valThickness: 10,
      valLabel: false,
      initialBalance: true,
      singlePrints: true,
      volumeProfile: true,
      volumeThreshold: 12.5,
      pocAxisLabel: false,
      pocNameLabel: true,
      pocPriceLine: true,
      showOn: ['15m', '1h'],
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
    ['valueAreaPct', 101],
    ['valueAreaMethod', 'three'],
    ['valueAreaFromVolume', 1],
    ['extendLines', 'left'],
    ['midpoint', 'on'],
    ['pocOn', 0],
    ['pocColor', 'red'],
    ['pocThickness', 11],
    ['pocThickness', 1.5],
    ['pocLabel', 'no'],
    ['vahOn', 0],
    ['vahColor', 'red'],
    ['vahThickness', 11],
    ['vahThickness', 1.5],
    ['vahLabel', 'no'],
    ['valOn', 0],
    ['valColor', 'red'],
    ['valThickness', 11],
    ['valThickness', 1.5],
    ['valLabel', 'no'],
    ['initialBalance', 'yes'],
    ['singlePrints', 1],
    ['volumeProfile', 'on'],
    ['volumeThreshold', -1],
    ['volumeThreshold', NaN],
    ['volumeThreshold', Infinity],
    ['volumeThreshold', '5'],
    ['pocAxisLabel', 0],
    ['pocNameLabel', 'yes'],
    ['pocPriceLine', 1],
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

  it('reads a save made before the Profile tab as the default chart', () => {
    const old = Object.fromEntries(Object.entries(DEFAULT_TPO_SETTINGS).slice(0, 26));
    expect(Object.keys(old).at(-1)).toBe('levelLineStyle');
    expect(sanitizeTpoSettings(old)).toEqual(DEFAULT_TPO_SETTINGS);
    expect(isDefaultTpoSettings(old as never)).toBe(true);
  });

  it('reads a save made before the Volume and Style tabs as the default chart', () => {
    const old = Object.fromEntries(Object.entries(DEFAULT_TPO_SETTINGS).slice(0, -6));
    expect(Object.keys(old).at(-1)).toBe('singlePrints');
    expect(sanitizeTpoSettings(old)).toEqual(DEFAULT_TPO_SETTINGS);
    expect(isDefaultTpoSettings(old as never)).toBe(true);
  });

  it('reads a save made before the Visibility tab as all intervals', () => {
    const old = Object.fromEntries(Object.entries(DEFAULT_TPO_SETTINGS).slice(0, -1));
    expect(Object.keys(old).at(-1)).toBe('pocPriceLine');
    expect(sanitizeTpoSettings(old)).toEqual(DEFAULT_TPO_SETTINGS);
    expect(isDefaultTpoSettings(old as never)).toBe(true);
  });

  it('keeps a saved interval list once each, shortest first, without its junk', () => {
    expect(sanitizeTpoSettings({ showOn: ['1d', '1m', '1h', '1m', 'soon', 5, null] }).showOn).toEqual(['1m', '1h', '1d']);
    // An empty list is no interval, not all of them.
    expect(sanitizeTpoSettings({ showOn: [] }).showOn).toEqual([]);
    for (const showOn of ['1h', 1, {}, true, undefined]) expect(sanitizeTpoSettings({ showOn }).showOn).toBeNull();
    expect(isDefaultTpoSettings({ ...DEFAULT_TPO_SETTINGS, showOn: ['1h'] })).toBe(false);
  });

  it('shows the TPO on all intervals, or on the listed ones only', () => {
    expect(tpoShown({ showOn: null }, '1h')).toBe(true);
    expect(tpoShown({ showOn: ['15m', '1h'] }, '1h')).toBe(true);
    expect(tpoShown({ showOn: ['15m'] }, '1h')).toBe(false);
    expect(tpoShown({ showOn: [] }, '1h')).toBe(false);
  });

  it('keeps a saved value area below the dialog\'s 1 percent', () => {
    expect(sanitizeTpoSettings({ valueAreaPct: 0.5 }).valueAreaPct).toBe(0.5);
  });

  it('knows the defaults whatever the key order', () => {
    expect(isDefaultTpoSettings({ ...DEFAULT_TPO_SETTINGS })).toBe(true);
    expect(isDefaultTpoSettings(Object.fromEntries(Object.entries(DEFAULT_TPO_SETTINGS).reverse()) as never)).toBe(true);
    expect(isDefaultTpoSettings({ ...DEFAULT_TPO_SETTINGS, compositeSessions: 2 })).toBe(false);
  });
});
