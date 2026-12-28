import { describe, expect, it } from 'vitest';
import type { OptionsSnapshot } from '../../../../shared/options.ts';
import { timeToLogical } from '../../lib/drawingGeometry';
import { EXPIRY_ALL, EXPIRY_NEAREST } from '../../lib/optionsStudies';
import { moveSteps, type MoveView } from './expectedMove';

const HOUR = 3600;
/** Three hourly bars; the last opens at 2h. */
const TIMES = [0, HOUR, 2 * HOUR];
const move = (expiryHours: number, size: number) => ({ expiry: expiryHours * HOUR * 1000, strike: 1000, move: size, percent: size / 10 });
const snapshot = {
  asOf: 2.5 * HOUR * 1000,
  spot: 1000,
  summary: { expectedMove: move(10, 50), expectedMoves: [move(10, 50), move(30, 120)] },
} as OptionsSnapshot;
/** Ten pixels to a bar. */
const view: MoveView = { timeToX: (t) => timeToLogical(TIMES, t) * 10, priceToY: (p) => 2000 - p };

describe('expected move geometry', () => {
  it('draws the nearest expiry from the snapshot to its time, past the last bar by bar spacing, at spot plus and minus the move', () => {
    expect(moveSteps(snapshot, EXPIRY_NEAREST, view)).toEqual([{ expiry: 10 * HOUR * 1000, x0: 25, x1: 100, upper: 1050, lower: 950, yUpper: 950, yLower: 1050, label: '±50' }]);
  });

  it('steps through every expiry, nearest first, each from the one before', () => {
    expect(moveSteps(snapshot, EXPIRY_ALL, view).map((s) => [s.x0, s.x1, s.upper, s.lower])).toEqual([
      [25, 100, 1050, 950],
      [100, 300, 1120, 880],
    ]);
  });

  it('draws nothing without a move or without a place on the chart', () => {
    const none = { ...snapshot, summary: { ...snapshot.summary, expectedMove: null, expectedMoves: [] } };
    expect(moveSteps(none, EXPIRY_NEAREST, view)).toEqual([]);
    expect(moveSteps(none, EXPIRY_ALL, view)).toEqual([]);
    expect(moveSteps(snapshot, EXPIRY_ALL, { ...view, priceToY: () => null })).toEqual([]);
  });
});
