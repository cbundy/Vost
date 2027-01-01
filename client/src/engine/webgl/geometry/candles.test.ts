import { describe, expect, it } from 'vitest';
import { candleGeometry, type Candle, type CandleInput } from './candles';
import { rects, vertices } from './testing';

const bar: Candle = { x: 20, openY: 60, highY: 40, lowY: 80, closeY: 50, up: true };

const input = (over: Partial<CandleInput> = {}): CandleInput => ({
  bars: [bar],
  barSpacing: 10,
  dpr: 1,
  upColor: '#ff0000',
  downColor: '#000000',
  borderUpColor: '#00ff00',
  borderDownColor: '#000000',
  wickUpColor: '#0000ff',
  wickDownColor: '#000000',
  wickVisible: true,
  borderVisible: true,
  ...over,
});

const WICKS = [[20, 40, 1, 10], [20, 61, 1, 20]];
const BORDER = [[18, 50, 5, 1], [18, 60, 5, 1], [17, 50, 1, 11], [23, 50, 1, 11]];
const BODY = [18, 51, 5, 9];
const colors = (mesh: Float32Array) => vertices(mesh).filter((_, i) => i % 6 === 0).map((v) => v.color.slice(0, 3).join());

describe('candle geometry', () => {
  it('draws wick, border and body in the series colours', () => {
    const mesh = candleGeometry(input());
    expect(rects(mesh)).toEqual([...WICKS, ...BORDER, BODY]);
    expect(colors(mesh)).toEqual(['0,0,1', '0,0,1', '0,1,0', '0,1,0', '0,1,0', '0,1,0', '1,0,0']);
  });

  it('takes the down colours for a falling bar', () => {
    expect(new Set(colors(candleGeometry(input({ bars: [{ ...bar, up: false }] }))))).toEqual(new Set(['0,0,0']));
  });

  it("lets a bar's own colours override the series'", () => {
    const own = { ...bar, color: '#ffffff', borderColor: '#ff00ff', wickColor: '#ffff00' };
    expect(colors(candleGeometry(input({ bars: [own] })))).toEqual(['1,1,0', '1,1,0', '1,0,1', '1,0,1', '1,0,1', '1,0,1', '1,1,1']);
  });

  it('keeps both wicks on an inverted scale, where the high is below the low', () => {
    expect(rects(candleGeometry(input({ bars: [{ ...bar, highY: 80, lowY: 40 }] })))).toEqual([...WICKS, ...BORDER, BODY]);
  });

  it('leaves out a hidden wick', () => {
    expect(rects(candleGeometry(input({ wickVisible: false })))).toEqual([...BORDER, BODY]);
  });

  it('fills the whole width when the border is hidden', () => {
    expect(rects(candleGeometry(input({ borderVisible: false })))).toEqual([...WICKS, [17, 50, 7, 11]]);
  });

  it('scales to the pixel ratio', () => {
    // 16 device pixels of spacing make a body 13 wide, shortened to 12 to match the even 1px lines.
    const mesh = candleGeometry(input({ dpr: 2, barSpacing: 8, wickVisible: false, borderVisible: false }));
    expect(rects(mesh)).toEqual([[34, 100, 12, 21]]);
  });

  it('never lets one wick or border overlap the one before', () => {
    const close = [bar, { ...bar, x: 24 }];
    const second = rects(candleGeometry(input({ bars: close }))).slice(7);
    expect(Math.min(...second.slice(2, 6).map((r) => r[0]))).toBe(24);
  });
});
