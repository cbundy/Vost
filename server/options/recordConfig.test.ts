import { describe, expect, it } from 'vitest';
import { describeOptionsRecord, readOptionsRecordConfig } from './recordConfig.ts';

const read = (env: Record<string, string | undefined>) => {
  const warnings: string[] = [];
  const config = readOptionsRecordConfig(env, (l) => warnings.push(l));
  return { config, warnings };
};
const store = { on: true, file: '/data/options-history.sqlite' };

describe('readOptionsRecordConfig', () => {
  it('records and keeps 30 days when unset or empty', () => {
    for (const env of [{}, { VOST_OPTIONS_RECORD: '', VOST_OPTIONS_RECORD_DAYS: '' }, { VOST_OPTIONS_RECORD: ' ', VOST_OPTIONS_RECORD_DAYS: ' ' }]) {
      expect(read(env)).toEqual({ config: { on: true, days: 30 }, warnings: [] });
    }
  });

  it('turns off with off', () => {
    for (const value of ['off', ' OFF ']) expect(read({ VOST_OPTIONS_RECORD: value }).config.on).toBe(false);
  });

  it('takes a day count of at least 1', () => {
    expect(read({ VOST_OPTIONS_RECORD_DAYS: '1' }).config.days).toBe(1);
    expect(read({ VOST_OPTIONS_RECORD_DAYS: ' 90 ' })).toEqual({ config: { on: true, days: 90 }, warnings: [] });
  });

  it.each(['0', '-1', '1.5', 'a week', '1e3'])('warns about "%s" and uses 30', (value) => {
    const { config, warnings } = read({ VOST_OPTIONS_RECORD_DAYS: value });
    expect(config.days).toBe(30);
    expect(warnings).toEqual([`[options-recorder] VOST_OPTIONS_RECORD_DAYS "${value}" is not an integer of at least 1; using 30`]);
  });
});

describe('describeOptionsRecord', () => {
  it('makes each start line', () => {
    expect(describeOptionsRecord({ on: true, days: 30 }, store)).toBe('[options-recorder] on: BTC, ETH every 5 minutes, kept 30 days (/data/options-history.sqlite)');
    expect(describeOptionsRecord({ on: false, days: 30 }, store)).toBe('[options-recorder] off (VOST_OPTIONS_RECORD=off)');
    expect(describeOptionsRecord({ on: true, days: 30 }, { ...store, on: false })).toBe('[options-recorder] off: options history store off');
  });
});
