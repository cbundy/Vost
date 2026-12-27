import { describe, expect, it } from 'vitest';
import { InputError } from './errors.ts';
import { adjustmentLabel, canonicalCnHk, parseCnHkSymbol } from './cnhk.ts';

describe('parseCnHkSymbol', () => {
  it.each([
    ['SSE:600519', 'SSE', '600519', 'forward', 'SSE:600519'],
    ['600519', 'SSE', '600519', 'forward', 'SSE:600519'],
    [' sse:600519:back ', 'SSE', '600519', 'back', 'SSE:600519:back'],
    ['SSE:600519:none', 'SSE', '600519', 'none', 'SSE:600519:none'],
    ['SSE:000001', 'SSE', '000001', 'forward', 'SSE:000001'],
    ['000001', 'SZSE', '000001', 'forward', 'SZSE:000001'],
    ['SZSE:399006', 'SZSE', '399006', 'forward', 'SZSE:399006'],
    ['300750:None', 'SZSE', '300750', 'none', 'SZSE:300750:none'],
    ['HKEX:00700', 'HKEX', '00700', 'forward', 'HKEX:00700'],
    ['00700', 'HKEX', '00700', 'forward', 'HKEX:00700'],
    ['hkex:hsi', 'HKEX', 'HSI', 'forward', 'HKEX:HSI'],
    ['HKEX:HSTECH:back', 'HKEX', 'HSTECH', 'back', 'HKEX:HSTECH:back'],
  ])('reads %s', (raw, exchange, code, adjustment, canonical) => {
    const parsed = parseCnHkSymbol(raw);
    expect(parsed).toEqual({ exchange, code, adjustment });
    expect(canonicalCnHk(parsed)).toBe(canonical);
  });

  it.each(['SSE:12345', 'HKEX:7', 'NYSE:AAPL', 'SSE:600519:weird', 'SSE:600519:fwd', 'SSE:600519:back:none', '', 'HSI', 'AAPL', '900901', 'SSE:', 'SSE:HSI'])('refuses %j with an example', (raw) => {
    expect(() => parseCnHkSymbol(raw)).toThrow(InputError);
    expect(() => parseCnHkSymbol(raw)).toThrow(/like SSE:600519/);
  });

  it('names the adjustment for the legend', () => {
    expect(adjustmentLabel('SSE:600519')).toBe('fwd adj');
    expect(adjustmentLabel('600519:back')).toBe('back adj');
    expect(adjustmentLabel('HKEX:00700:none')).toBe('unadj');
    expect(adjustmentLabel('BTCUSDT')).toBeNull();
  });
});
