import { describe, expect, it } from 'vitest';
import type { OptionsFlow } from '../../../../shared/options.ts';
import { AWAITING_FLOW } from './flowByStrike';
import { laneBands, laneBuckets, lanesNote, type LaneBucket } from './strikeLanes';

const HOUR = 3600;
const TEN = Date.UTC(2026, 11, 29, 10) / 1000;
const at = (seconds: number) => seconds * 1000;
const TIMES = [TEN - HOUR, TEN, TEN + HOUR, TEN + 2 * HOUR];
const flow = (strikeMinutes: OptionsFlow['strikeMinutes'], from = TEN, to = TEN + 3 * HOUR): OptionsFlow => ({ from: at(from), to: at(to), complete: true, contracts: [], minutes: [], strikeMinutes });

describe('laneBuckets', () => {
  it('sums each strike’s calls and puts per bar, a minute at a bar’s open in that later bar', () => {
    const rows: OptionsFlow['strikeMinutes'] = [
      [at(TEN + 60), 90, 1, 0],
      [at(TEN + 120), 90, 2, 3],
      [at(TEN + 120), 110, 0, 4],
      // The open of the 11:00 bar.
      [at(TEN + HOUR), 90, 5, 0],
      [at(TEN + 2 * HOUR + 60), 110, 6, 1],
    ];
    expect(laneBuckets(flow(rows), TIMES)).toEqual([
      { time: TEN, strike: 90, call: 3, put: 3 },
      { time: TEN, strike: 110, call: 0, put: 4 },
      { time: TEN + HOUR, strike: 90, call: 5, put: 0 },
      { time: TEN + 2 * HOUR, strike: 110, call: 6, put: 1 },
    ]);
  });

  it('drops minutes outside the window or before the first bar, so earlier bars get nothing', () => {
    const rows: OptionsFlow['strikeMinutes'] = [
      [at(TEN - 2 * HOUR), 90, 1, 1],
      [at(TEN - 60), 90, 2, 2],
      [at(TEN + 60), 90, 3, 3],
      [at(TEN + 120), 90, 4, 4],
    ];
    expect(laneBuckets(flow(rows, TEN, TEN + 90), TIMES)).toEqual([{ time: TEN, strike: 90, call: 3, put: 3 }]);
    expect(laneBuckets(flow([[at(TEN - 60), 90, 1, 1]], TEN - HOUR), [TEN])).toEqual([]);
  });
});

describe('laneBands', () => {
  const view = { width: 400, spacing: 10 };
  const toX = (time: number) => (time - TEN) / 360 + 100;
  const bucket = (strike: number, call: number, put: number, time = TEN): LaneBucket => ({ time, strike, call, put });
  const heights = (buckets: LaneBucket[], merge: boolean, priceToY: (p: number) => number) =>
    laneBands(buckets, merge, view, priceToY, toX).map((b) => [b.plot, b.y, b.height]);

  it('grows calls up and puts down from the strike’s line, on one scale, at most 8 px', () => {
    const bands = laneBands([bucket(90, 10, 5), bucket(110, 0, 2, TEN + HOUR)], false, view, (p) => 500 - p, toX);
    expect(bands).toEqual([
      { plot: 'calls', x: 95, y: 402, width: 10, height: 8 },
      { plot: 'puts', x: 95, y: 410, width: 10, height: 4 },
      { plot: 'puts', x: 105, y: 390, width: 10, height: 1.6 },
    ]);
  });

  it('centres the sum on the line when merged', () => {
    expect(heights([bucket(90, 6, 2), bucket(110, 0, 4)], true, (p) => 500 - p)).toEqual([
      ['total', 402, 16],
      ['total', 386, 8],
    ]);
  });

  it('takes no more of the gap between the drawn strikes than 0.45 a side, and at least 1 px', () => {
    // Strikes 10 px apart: 4.5 a side.
    expect(heights([bucket(90, 100, 0), bucket(100, 1, 0)], false, (p) => 500 - p)).toEqual([
      ['calls', 405.5, 4.5],
      ['calls', 399, 1],
    ]);
  });

  it('leaves out bars off screen, which still count for the scale but not for the gap', () => {
    const buckets = [bucket(90, 1, 0), bucket(91, 4, 0, TEN + 100 * HOUR)];
    expect(heights(buckets, false, (p) => 500 - p)).toEqual([['calls', 408, 2]]);
  });
});

describe('lanesNote', () => {
  it('says since when the lanes are drawn, in the chart’s zone, or that trades are awaited', () => {
    const traded = flow([[at(TEN), 90, 1, 0]]);
    expect(lanesNote(traded, 'UTC')).toBe('Lanes from 29 Dec 2026, 10:00');
    expect(lanesNote(traded, 'Asia/Tokyo')).toBe('Lanes from 29 Dec 2026, 19:00');
    expect(lanesNote(flow([]), 'UTC')).toBe(AWAITING_FLOW);
  });
});
