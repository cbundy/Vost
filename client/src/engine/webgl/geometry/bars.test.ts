import { describe, expect, it } from 'vitest';
import { barGeometry, type BarInput, type OhlcBar } from './bars';
import { rects, vertices } from './testing';

const bar: OhlcBar = { x: 20, openY: 60, highY: 40, lowY: 80, closeY: 50, up: true };

const input = (over: Partial<BarInput> = {}): BarInput => ({
  bars: [bar],
  barSpacing: 10,
  dpr: 1,
  upColor: '#ff0000',
  downColor: '#0000ff',
  openVisible: true,
  thinBars: true,
  ...over,
});

describe('OHLC bar geometry', () => {
  it('draws a thin stem with the open tick left and the close tick right', () => {
    expect(rects(barGeometry(input()))).toEqual([[20, 40, 1, 40], [15, 60, 5, 1], [21, 50, 5, 1]]);
  });

  it('thickens stem and ticks without thinBars', () => {
    expect(rects(barGeometry(input({ thinBars: false })))).toEqual([[19, 39, 3, 42], [15, 59, 4, 3], [22, 49, 4, 3]]);
  });

  it('holds a tick at the high or low within the stem', () => {
    const edge = { ...bar, openY: 80, closeY: 40 };
    const [stem, open, close] = rects(barGeometry(input({ bars: [edge], thinBars: false })));
    expect(open[1] + open[3]).toBe(stem[1] + stem[3]);
    expect(close[1]).toBe(stem[1]);
  });

  it('drops the open tick when hidden, and both ticks when bars are packed', () => {
    expect(rects(barGeometry(input({ openVisible: false })))).toHaveLength(2);
    expect(rects(barGeometry(input({ barSpacing: 0.5 })))).toHaveLength(1);
  });

  it('colours a bar by direction unless it has its own', () => {
    const bars = [bar, { ...bar, x: 30, up: false }, { ...bar, x: 40, color: '#00ff00' }];
    const drawn = vertices(barGeometry(input({ bars })));
    expect([0, 18, 36].map((i) => drawn[i].color)).toEqual([[1, 0, 0, 1], [0, 0, 1, 1], [0, 1, 0, 1]]);
  });
});
