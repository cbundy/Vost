import { describe, expect, it } from 'vitest';
import { parseTime } from './TpoSettingsDialog';

describe('parseTime', () => {
  it('reads a 24-hour time and refuses anything else', () => {
    expect(['00:00', '9:30', '09:30', ' 16:00 ', '23:59'].map(parseTime)).toEqual([0, 570, 570, 960, 1439]);
    for (const bad of ['', '24:00', '12:60', '9:3', '930', '12:00pm', '-1:00']) expect([bad, parseTime(bad)]).toEqual([bad, null]);
  });
});
