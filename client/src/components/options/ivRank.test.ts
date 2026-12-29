import { describe, expect, it } from 'vitest';
import { TABLE_INSET } from '../../lib/pine/tableLayout';
import { DASHBOARD_POSITION } from '../../lib/optionsStudies';
import { PRICE_TAG_WIDTH, RANK_SIZE, rankFigures, rankLayout } from './ivRank';

/** A year of daily closes from 40 to 80, ending on `last`. */
const year = (last: number): Array<[number, number]> => [...Array.from({ length: 364 }, (_, i): number => 40 + (i % 41)), last].map((close, i) => [i * 86_400, close]);

describe('IV Rank', () => {
  it.each([
    [40, 0],
    [80, 100],
    [60, 50],
  ])('ranks a newest close of %i at %i, with the year’s low and high', (last, rank) => {
    expect(rankFigures(year(last))).toEqual({ rank, low: 40, high: 80 });
  });

  it('has no figure for a flat year or no rows', () => {
    expect(rankFigures([[0, 55], [1, 55]])).toBeNull();
    expect(rankFigures([])).toBeNull();
  });

  it('lays out the ring filled to the rank, the whole percent in it and the low and high beside it', () => {
    const box = rankLayout({ rank: 37.6, low: 40.04, high: 80 }, { width: 800, height: 500 }, DASHBOARD_POSITION.bottomRight, false);
    expect([box.x + box.width, box.y + box.height]).toEqual([800 - PRICE_TAG_WIDTH - TABLE_INSET, 500 - TABLE_INSET]);
    expect(box.ring.from).toBeCloseTo(-Math.PI / 2);
    expect(box.ring.to - box.ring.from).toBeCloseTo(0.376 * 2 * Math.PI);
    expect(box.percent).toEqual({ text: '38%', x: box.ring.x, y: box.ring.y });
    expect(box.rows.map((r) => [r.label.text, r.value.text])).toEqual([
      ['1Y low', '40.0'],
      ['1Y high', '80.0'],
    ]);
    expect(box.rows.every((r) => r.label.x > box.ring.x + box.ring.radius && r.value.x < box.x + box.width)).toBe(true);
  });

  it('stands in the asked corner and narrows with a narrow pane', () => {
    const top = rankLayout({ rank: 1, low: 1, high: 2 }, { width: 800, height: 500 }, DASHBOARD_POSITION.topLeft, false);
    expect(top.x).toBe(TABLE_INSET);
    expect(top.width).toBe(RANK_SIZE.width);
    expect(rankLayout({ rank: 1, low: 1, high: 2 }, { width: 150, height: 500 }, 0, false).width).toBe(150 - 2 * TABLE_INSET);
  });
});
