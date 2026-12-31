import { ColorType } from 'lightweight-charts';
import { describe, expect, it } from 'vitest';
import { assertSolidBackground, copyOptions, defaultChartOptions } from './options';

describe('chart options', () => {
  it('starts from lightweight-charts’ defaults', () => {
    expect(defaultChartOptions('fr')).toMatchObject({
      autoSize: false,
      layout: { background: { type: ColorType.Solid, color: '#FFFFFF' }, textColor: '#191919', fontSize: 12 },
      grid: { vertLines: { color: '#D6DCDE' }, horzLines: { color: '#D6DCDE' } },
      rightPriceScale: { visible: true, borderColor: '#2B2B43' },
      leftPriceScale: { visible: false },
      timeScale: { barSpacing: 6, borderColor: '#2B2B43' },
      localization: { locale: 'fr' },
    });
  });

  it('paints a solid background only', () => {
    expect(() => assertSolidBackground({ type: ColorType.Solid })).not.toThrow();
    expect(() => assertSolidBackground(undefined)).not.toThrow();
    expect(() => assertSolidBackground({ type: ColorType.VerticalGradient })).toThrow('gradient');
  });

  it('copies without sharing', () => {
    const options = defaultChartOptions('en-US');
    const copy = copyOptions(options);
    copy.layout.panes.separatorColor = 'red';
    expect(options.layout.panes.separatorColor).toBe('#E0E3EB');
  });
});
