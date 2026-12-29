import { describe, expect, it } from 'vitest';
import type { TpoProfile } from '../../lib/tpo';
import { pocPrice, volumeBars, type VolumeInput } from './tpoVolume';

/** Rows 10 wide from 100; the second is the POC by letters, the third holds the most volume. */
const profile = (volumes: number[]) => ({ rows: volumes.map((_, i) => ({ price: 100 + i * 10, blocks: [0] })), volumes, poc: 1 }) as unknown as TpoProfile;
const bars = (patch: Partial<VolumeInput> = {}) =>
  volumeBars({
    profile: profile([25, 0, 100, 50]),
    rowSize: 10,
    left: 200,
    layoutWidth: 40,
    end: 500,
    threshold: 0,
    colors: { text: '#ffffff', muted: '#999999' },
    // 2 px a unit of price.
    y: (price) => 600 - price * 2,
    ...patch,
  });

describe('volumeBars', () => {
  it('draws a bar over each row with volume, 4 px past the longest row and as tall as the cells', () => {
    const out = bars();
    expect(out.map((b) => [b.x, b.y, b.height])).toEqual([
      [244, 380, 19],
      [244, 340, 19],
      [244, 320, 19],
    ]);
  });

  it('scales to the row with the most volume, 60 px or the room less 8', () => {
    expect(bars().map((b) => b.width)).toEqual([15, 60, 30]);
    // From the bars' start at 244 to 284 is 40 px of room.
    expect(bars({ end: 284 }).map((b) => b.width)).toEqual([8, 32, 16]);
  });

  it('draws none where the longest would be under 4 px, or without volume', () => {
    expect(bars({ end: 244 + 12 })).toHaveLength(3);
    expect(bars({ end: 244 + 11.9 })).toEqual([]);
    expect(bars({ end: 100 })).toEqual([]);
    expect(bars({ profile: profile([0, 0]) })).toEqual([]);
  });

  it('leaves out the rows under the threshold, the rest still scaled to the largest', () => {
    expect(bars({ threshold: 50 }).map((b) => b.width)).toEqual([60, 30]);
    expect(bars({ threshold: 101 })).toEqual([]);
  });

  it('fills the row with the most volume in the text colour, the rest muted', () => {
    expect(bars().map((b) => b.color)).toEqual(['rgba(153,153,153,0.5)', 'rgba(255,255,255,0.8)', 'rgba(153,153,153,0.5)']);
  });
});

describe('pocPrice', () => {
  it('is the middle of the POC row', () => {
    expect(pocPrice(profile([1, 2, 3]), 10)).toBe(115);
  });
});
