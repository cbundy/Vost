import { ColorType, CrosshairMode, LineStyle } from 'lightweight-charts';
import { describe, expect, it } from 'vitest';
import { merge } from './model/types';
import { assertSolidBackground, copyOptions, defaultChartOptions, expandShorthands } from './options';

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

describe('interaction options', () => {
  it('start from lightweight-charts’ defaults', () => {
    const line = { color: '#9598A1', width: 1, style: LineStyle.LargeDashed, visible: true, labelVisible: true, labelBackgroundColor: '#131722' };
    expect(defaultChartOptions('en-US')).toMatchObject({
      crosshair: { mode: CrosshairMode.Magnet, vertLine: line, horzLine: line },
      handleScroll: { mouseWheel: true, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: true },
      handleScale: { mouseWheel: true, pinch: true, axisPressedMouseMove: { time: true, price: true }, axisDoubleClickReset: { time: true, price: true } },
      kineticScroll: { touch: true, mouse: false },
    });
  });

  it('writes out the boolean shorthands, leaving the caller’s object alone', () => {
    const given = { handleScroll: false, handleScale: false };
    expect(expandShorthands(given)).toEqual({
      handleScroll: { mouseWheel: false, pressedMouseMove: false, horzTouchDrag: false, vertTouchDrag: false },
      handleScale: { mouseWheel: false, pinch: false, axisPressedMouseMove: { time: false, price: false }, axisDoubleClickReset: { time: false, price: false } },
    });
    expect(given).toEqual({ handleScroll: false, handleScale: false });
    const partly = expandShorthands({ handleScale: { axisPressedMouseMove: false, pinch: false } });
    expect(merge(defaultChartOptions('en-US'), partly).handleScale).toEqual({
      mouseWheel: true,
      pinch: false,
      axisPressedMouseMove: { time: false, price: false },
      axisDoubleClickReset: { time: true, price: true },
    });
  });
});
