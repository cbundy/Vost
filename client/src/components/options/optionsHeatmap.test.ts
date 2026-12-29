import { describe, expect, it } from 'vitest';
import type { OptionsHistoryRow } from '../../../../shared/options.ts';
import { timeToLogical } from '../../lib/drawingGeometry';
import { heatCells, strikeSpans, type HeatView } from './optionsHeatmap';

const row = (time: number, strikes: Array<[number, number]> = [[100, 1]]) => ({ time, strikes }) as OptionsHistoryRow;
/** Hourly bars at 3600, 7200 and 10800, 100 px apart, and a pane of one px per price with 500 at its top. */
const times = [3600, 7200, 10_800];
const view: HeatView = {
  times,
  barSeconds: 3600,
  step: 3600,
  width: 1000,
  height: 500,
  timeToX: (t) => timeToLogical(times, t) * 100,
  priceToY: (price) => 500 - price,
};
const columns = (rows: OptionsHistoryRow[], v = view) => heatCells(rows, v).map((c) => [c.x, c.width]);

describe('Options Heatmap cells', () => {
  it('runs each column to the next row’s time, a time inside a bar at its fraction of the way', () => {
    expect(columns([row(4500), row(9000), row(10_800)])).toEqual([[25, 125], [150, 50], [200, 100]]);
  });

  it('ends the last column a step after its row, never past the last candle’s end', () => {
    expect(columns([row(4500)], { ...view, step: 900 })).toEqual([[25, 25]]);
    expect(columns([row(12_600)])).toEqual([[250, 50]]);
    // Also a column followed by a later row, as after stepping a replay back.
    expect(columns([row(12_600), row(20_000)])).toEqual([[250, 50]]);
    // From the replay cut (the end of the last candle) on there is nothing.
    expect(columns([row(14_400), row(18_000)])).toEqual([]);
  });

  it('draws nothing before the first row, and nothing behind bars that are not there', () => {
    expect(Math.min(...heatCells([row(7200)], view).map((c) => c.x))).toBe(100);
    expect(columns([row(0), row(1800)], { ...view, step: 900 })).toEqual([]);
    expect(columns([row(1800), row(5400)])).toEqual([[0, 50], [50, 100]]);
  });

  it('gives each strike half the gap to each neighbour, an edge strike its one gap both ways', () => {
    expect(strikeSpans([[100, 1], [110, 2], [140, 3]]).map((s) => [s.low, s.high])).toEqual([[95, 105], [105, 125], [125, 155]]);
    expect(strikeSpans([[200, 1]]).map((s) => [s.low, s.high])).toEqual([[199, 201]]);
    expect(heatCells([row(3600, [[100, 1], [110, 1]])], view).map((c) => [c.y, c.height])).toEqual([[395, 10], [385, 10]]);
  });

  it('takes the plot from the sign and the strength from the largest |net| of the rows in view', () => {
    const rows = [row(3600, [[100, 50], [110, 0]]), row(7200, [[100, 2], [110, -8]])];
    // The first column (0 to 100 px) is scrolled out of view: its 50 no longer sets the scale.
    const left = { ...view, timeToX: (t: number) => timeToLogical(times, t) * 100 - 100 };
    expect(heatCells(rows, left).map((c) => [c.sign, c.strength])).toEqual([['positive', 0.25], ['negative', 1]]);
    expect(heatCells(rows, view).map((c) => [c.sign, c.strength])).toEqual([['positive', 1], ['positive', 0.04], ['negative', 0.16]]);
  });

  it('leaves out cells off the pane and columns narrower than a pixel, without a gap', () => {
    expect(heatCells([row(3600, [[900, 1]])], view)).toEqual([]);
    const dense = Array.from({ length: 1000 }, (_, i) => row(3600 + i * 7.2));
    const cells = heatCells(dense, view);
    expect(cells.length).toBeLessThanOrEqual(201);
    cells.slice(1).forEach((c, i) => expect(c.x).toBe(cells[i].x + cells[i].width));
  });

  it('gives no cells without rows or candles', () => {
    expect(heatCells([], view)).toEqual([]);
    expect(heatCells([row(3600)], { ...view, times: [] })).toEqual([]);
  });
});
