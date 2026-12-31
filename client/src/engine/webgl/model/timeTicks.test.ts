import { describe, expect, it } from 'vitest';
import {
  boldWeight,
  fillWeights,
  formatTickMark,
  maxTickLabelWidth,
  selectTickIndexes,
  tickMarkType,
  TickMarkWeight,
  weightByTime,
} from './timeTicks.ts';
import { TickMarkType } from './types.ts';

const utc = (...parts: [number, number, number, number?, number?, number?]) => Date.UTC(...parts) / 1000;

describe('weights', () => {
  it('is the largest boundary crossed since the time before', () => {
    const at = utc(2026, 0, 5);
    expect(weightByTime(at, utc(2025, 11, 31))).toBe(TickMarkWeight.Year);
    expect(weightByTime(utc(2026, 1, 1), utc(2026, 0, 31))).toBe(TickMarkWeight.Month);
    expect(weightByTime(at, at - 60)).toBe(TickMarkWeight.Day);
    expect(weightByTime(at + 12 * 3600, at + 11 * 3600)).toBe(TickMarkWeight.Hour12);
    expect(weightByTime(at + 3 * 3600, at + 2 * 3600)).toBe(TickMarkWeight.Hour3);
    expect(weightByTime(at + 3600, at + 3540)).toBe(TickMarkWeight.Hour1);
    expect(weightByTime(at + 300, at + 240)).toBe(TickMarkWeight.Minute5);
    expect(weightByTime(at + 61, at + 59)).toBe(TickMarkWeight.Minute1);
    expect(weightByTime(at + 2, at + 1)).toBe(TickMarkWeight.Second);
  });

  it('weighs the first time against the average step before it', () => {
    const weights: number[] = [];
    fillWeights([utc(2026, 0, 1), utc(2026, 0, 2), utc(2026, 0, 3)], weights);
    expect(weights).toEqual([TickMarkWeight.Year, TickMarkWeight.Day, TickMarkWeight.Day]);
  });
});

describe('which bars get a mark', () => {
  const weights = [50, 30, 30, 31, 30, 30, 32, 30, 30, 31, 30, 30, 50];

  it('places heavier times first and keeps every mark apart', () => {
    expect(selectTickIndexes(weights, 6)).toEqual([0, 6, 12]);
    expect(selectTickIndexes(weights, 3)).toEqual([0, 3, 6, 9, 12]);
    expect(selectTickIndexes(weights, 1)).toEqual(weights.map((_, i) => i));
    expect(selectTickIndexes(weights, 100)).toEqual([0]);
  });

  it('spaces them by the font size', () => {
    expect(maxTickLabelWidth(12)).toBe(80);
    expect(maxTickLabelWidth(11)).toBe(75);
    expect(maxTickLabelWidth(12, 4)).toBe(40);
  });

  it('bolds the heaviest, but nothing above the hour within a day', () => {
    expect(boldWeight([30, 50, 60])).toBe(60);
    expect(boldWeight([30, 32, 33])).toBe(TickMarkWeight.Hour1);
  });
});

describe('labels', () => {
  const at = utc(2026, 2, 5, 14, 30, 15);
  const shown = { timeVisible: true, secondsVisible: true };

  it('says as much as the weight and the options ask', () => {
    const label = (weight: number, options = shown) => formatTickMark(at, weight, options, 'en-US');
    expect(label(TickMarkWeight.Year)).toBe('2026');
    expect(label(TickMarkWeight.Month)).toBe('Mar');
    expect(label(TickMarkWeight.Day)).toBe('5');
    expect(label(TickMarkWeight.Hour1)).toBe('14:30');
    expect(label(TickMarkWeight.Second)).toBe('14:30:15');
    expect(label(TickMarkWeight.Second, { timeVisible: true, secondsVisible: false })).toBe('14:30');
    expect(label(TickMarkWeight.Hour1, { timeVisible: false, secondsVisible: true })).toBe('5');
    expect(tickMarkType(TickMarkWeight.LessThanSecond, false, false)).toBe(TickMarkType.DayOfMonth);
  });

  it('asks tickMarkFormatter first, and falls back when it answers null', () => {
    const own = { ...shown, tickMarkFormatter: (t: number, type: TickMarkType) => (type === TickMarkType.Year ? null : `${t}:${type}`) };
    expect(formatTickMark(at, TickMarkWeight.Day, own, 'en-US')).toBe(`${at}:${TickMarkType.DayOfMonth}`);
    expect(formatTickMark(at, TickMarkWeight.Year, own, 'en-US')).toBe('2026');
  });
});
