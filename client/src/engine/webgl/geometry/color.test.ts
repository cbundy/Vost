import { describe, expect, it } from 'vitest';
import { parseColor } from './color';

describe('parseColor', () => {
  it('reads each accepted form into premultiplied floats', () => {
    expect(parseColor('#f00')).toEqual([1, 0, 0, 1]);
    expect(parseColor('#00ff00')).toEqual([0, 1, 0, 1]);
    expect(parseColor('#0000ff80')).toEqual([0, 0, 128 / 255, 128 / 255]);
    expect(parseColor('rgb(255, 0, 255)')).toEqual([1, 0, 1, 1]);
    expect(parseColor('rgba(255,255,0,0.5)')).toEqual([0.5, 0.5, 0, 0.5]);
    expect(parseColor(' RGBA( 255 , 0 , 0 , .25 ) ')).toEqual([0.25, 0, 0, 0.25]);
  });

  it('makes what it cannot read transparent', () => {
    for (const bad of ['', 'red', '#12', '#12345', 'rgb(1,2)', 'rgb(1,2,3,4)', 'rgba(1,2,3)', 'hsl(0,0%,0%)', 'var(--x)']) {
      expect(parseColor(bad), bad).toEqual([0, 0, 0, 0]);
    }
  });
});
