// @vitest-environment happy-dom
import type { PluginCommand } from '@ferrochart/core';
import {
  AreaSeries,
  BarSeries,
  BaselineSeries,
  CandlestickSeries,
  LineSeries,
  LineStyle,
  LineType,
  PriceLineSource,
} from 'lightweight-charts';
import { describe, expect, it } from 'vitest';
import { DataStore, type Row } from '../webgl/model/dataStore';
import type { DataItem, Time } from '../webgl/model/types';
import { SERIES_DEFAULTS } from '../webgl/options';
import type { DrawnKind } from './look';
import { crosshairDot, drawnByAdapter, hasOwnColors, priceLine, seriesCommands, type PaneView } from './seriesLayers';

const DEFINITIONS = {
  Candlestick: CandlestickSeries,
  Bar: BarSeries,
  Line: LineSeries,
  Area: AreaSeries,
  Baseline: BaselineSeries,
} as const;

type Kind = keyof typeof DEFINITIONS;

const options = (kind: Kind, over: object = {}): Record<string, any> => ({ ...SERIES_DEFAULTS, ...DEFINITIONS[kind].defaultOptions, ...over });

/** Bars 20px apart in a plot of 200 by 200, and a pixel to a price counted up from the bottom. */
const view: PaneView = {
  rect: { x: 0, y: 0, width: 200, height: 200 },
  x: (time) => 10 + time * 20,
  y: (price) => 200 - price,
  barSpacing: 20,
  dpr: 1,
};

function rows(kind: Kind, items: object[]): readonly Row[] {
  const series = new DataStore().createSeries(kind as DrawnKind);
  series.setData(items.map((item, i) => ({ time: i as Time, ...item })) as DataItem[]);
  return series.rows;
}

const values = (list: number[]) => list.map((value) => ({ value }));
const ZIGZAG = [50, 150, 60, 140, 70, 130];

type Of<T extends PluginCommand['type']> = Extract<PluginCommand, { type: T }>;
const of = <T extends PluginCommand['type']>(commands: PluginCommand[], type: T) => commands.filter((c): c is Of<T> => c.type === type);
const pointsOf = (command: Of<'polyline'> | Of<'polygon'>) => command.points as ({ x: number; y: number } | [number, number])[];
const xy = (command: Of<'polyline'> | Of<'polygon'>) =>
  pointsOf(command).map((p) => (Array.isArray(p) ? p : ([p.x, p.y] as [number, number])));
/** The markers, as against the dots that round a line's joins. */
const circles = (commands: PluginCommand[]) => of(commands, 'icon').map(({ x, y, size, color }) => ({ x, y, radius: size! / 2, color }));

const draw = (kind: Kind, over: object, items: object[], own = drawnByAdapter(kind, options(kind, over), items.some((i) => hasOwnColors(kind, i as DataItem)))) =>
  seriesCommands(kind, options(kind, over), rows(kind, items), own, view);

describe('what FerroChart cannot draw', () => {
  it('is nothing for the default series', () => {
    for (const kind of Object.keys(DEFINITIONS) as Kind[]) expect(drawnByAdapter(kind, options(kind), false), kind).toBe(false);
  });

  it('is a curved line, and a line, candles or bars with colours in their items', () => {
    for (const kind of ['Line', 'Area', 'Baseline'] as const) {
      expect(drawnByAdapter(kind, options(kind, { lineType: LineType.Curved }), false), kind).toBe(true);
      expect(drawnByAdapter(kind, options(kind, { lineType: LineType.WithSteps }), false), kind).toBe(false);
    }
    for (const kind of ['Line', 'Area', 'Bar', 'Candlestick'] as const) expect(drawnByAdapter(kind, options(kind), true), kind).toBe(true);
    expect(hasOwnColors('Line', { color: '#111111' } as never)).toBe(true);
    expect(hasOwnColors('Area', { lineColor: '#111111' } as never)).toBe(true);
    expect(hasOwnColors('Bar', { color: '#111111' } as never)).toBe(true);
    for (const key of ['color', 'borderColor', 'wickColor']) expect(hasOwnColors('Candlestick', { [key]: '#111111' } as never), key).toBe(true);
    // FerroChart draws a histogram's itself, and a baseline's line takes its side's colour.
    expect(hasOwnColors('Histogram', { color: '#111111' } as never)).toBe(false);
    expect(hasOwnColors('Baseline', { color: '#111111' } as never)).toBe(false);
  });

  it.each([
    { wickVisible: false },
    { wickUpColor: '#111111' },
    { wickDownColor: '#111111' },
    { borderUpColor: '#111111' },
    { borderDownColor: '#111111' },
  ])('is candles with %o', (over) => {
    expect(drawnByAdapter('Candlestick', options('Candlestick', over), false)).toBe(true);
  });

  it('is not a border that is not shown', () => {
    const hidden = options('Candlestick', { borderVisible: false, borderUpColor: '#111111' });
    expect(drawnByAdapter('Candlestick', hidden, false)).toBe(false);
  });
});

describe('lines', () => {
  it('curves through every point', () => {
    const [line] = of(draw('Line', { lineType: LineType.Curved }, values(ZIGZAG)), 'polyline');
    const path = xy(line);
    expect(path.length).toBeGreaterThan(ZIGZAG.length * 2);
    ZIGZAG.forEach((value, i) => {
      expect(path.some(([x, y]) => Math.abs(x - view.x(i as Time)!) < 0.01 && Math.abs(y - (200 - value)) < 0.01), `point ${i}`).toBe(true);
    });
    expect(line).toMatchObject({ color: '#2196f3', width: 3 });
  });

  it('is left to FerroChart when straight', () => {
    expect(draw('Line', {}, values(ZIGZAG))).toEqual([]);
  });

  it('rounds the joins of an opaque line, and not of one the dots would show darker than', () => {
    const joins = (color: string) => circles(draw('Line', { lineType: LineType.Curved, color }, values(ZIGZAG)));
    expect(joins('#000000').length).toBeGreaterThan(ZIGZAG.length);
    expect(new Set(joins('#000000').map((c) => c.radius))).toEqual(new Set([1.5]));
    expect(joins('rgba(0, 0, 0, 0.5)')).toEqual([]);
  });

  it('dashes as lightweight-charts does, along the whole curve', () => {
    const dashed = of(draw('Line', { lineType: LineType.Curved, lineStyle: LineStyle.Dashed, lineWidth: 2 }, values(ZIGZAG)), 'polyline');
    expect(dashed.length).toBeGreaterThan(20);
    const length = (path: [number, number][]) => path.slice(1).reduce((sum, [x, y], i) => sum + Math.hypot(x - path[i][0], y - path[i][1]), 0);
    // Twice the width of line, on every dash but the last.
    for (const dash of dashed.slice(0, -1)) expect(length(xy(dash))).toBeCloseTo(4, 5);
  });

  it('splits into runs of the points’ colours, each segment in that of the point it leaves', () => {
    const items = [{ value: 10 }, { value: 20, color: '#ff0000' }, { value: 30, color: '#ff0000' }, { value: 40 }];
    const lines = of(draw('Line', {}, items), 'polyline');
    expect(lines.map((line) => [line.color, xy(line).map(([x]) => x)])).toEqual([
      ['#2196f3', [10, 30]],
      ['#ff0000', [30, 50, 70]],
    ]);
    const area = of(draw('Area', {}, [{ value: 10, lineColor: '#ff0000' }, { value: 20 }]), 'polyline');
    expect(area.map((line) => line.color)).toEqual(['#ff0000']);
  });

  it('is not drawn when hidden, while its markers are', () => {
    const commands = draw('Line', { lineType: LineType.Curved, lineVisible: false, pointMarkersVisible: true }, values(ZIGZAG));
    expect(of(commands, 'polyline')).toEqual([]);
    expect(circles(commands)).toHaveLength(ZIGZAG.length);
  });

  it('marks each point at the radius asked, or at half the width and two more', () => {
    const items = [{ value: 10 }, { value: 20, color: '#ff0000' }];
    expect(circles(draw('Line', { pointMarkersVisible: true, pointMarkersRadius: 6, lineVisible: false }, items))).toEqual([
      { x: 10, y: 190, radius: 6, color: '#2196f3' },
      { x: 30, y: 180, radius: 6, color: '#ff0000' },
    ]);
    const plain = circles(draw('Line', { pointMarkersVisible: true, lineWidth: 2 }, values([10, 20])));
    expect(plain.map((c) => c.radius)).toEqual([3, 3]);
    expect(draw('Line', { pointMarkersVisible: false }, values([10, 20]))).toEqual([]);
  });

  it('draws only what is in the plot, and what runs into it', () => {
    const many = values(Array.from({ length: 100 }, () => 10));
    const marked = circles(draw('Line', { pointMarkersVisible: true, lineVisible: false }, many));
    // Bars 0 to 9 are in the plot, with two more to the right.
    expect(marked).toHaveLength(12);
  });
});

describe('fills under a curve', () => {
  /** The red channel of each band, from the highest down. */
  const bands = (polygons: Of<'polygon'>[]) =>
    [...new Map(polygons.map((p) => [Math.min(...xy(p).map(([, y]) => y)), p])).entries()]
      .sort(([a], [b]) => a - b)
      .map(([top, p]) => ({ top, bottom: Math.max(...xy(p).map(([, y]) => y)), red: +/\d+/.exec(p.color)![0] }));

  const area = { lineType: LineType.Curved, topColor: '#ff0000', bottomColor: '#000000' };

  it('steps from the top colour to the bottom one in thin bands of convex shapes', () => {
    const polygons = of(draw('Area', area, values(ZIGZAG)), 'polygon');
    const found = bands(polygons);
    expect(found.length).toBeGreaterThan(10);
    const red = found.map((band) => band.red);
    expect(red).toEqual([...red].sort((a, b) => b - a));
    expect(red[0]).toBeGreaterThan(180);
    expect(red.at(-1)).toBeLessThan(10);
    expect(new Set(red).size).toBeGreaterThan(10);
    for (const polygon of polygons) {
      const p = xy(polygon);
      expect(Math.max(...p.map(([, y]) => y)) - Math.min(...p.map(([, y]) => y))).toBeLessThanOrEqual(5);
      // FerroChart fills a polygon as a fan from its first point, which is right only for a convex one.
      const turns = p.map(([x, y], i) => {
        const [bx, by] = p[(i + 1) % p.length];
        const [cx, cy] = p[(i + 2) % p.length];
        return (bx - x) * (cy - by) - (by - y) * (cx - bx);
      });
      expect(turns.every((t) => t > -1e-6) || turns.every((t) => t < 1e-6)).toBe(true);
    }
  });

  it('has the curve for its top edge, and the pane’s foot for its bottom', () => {
    const commands = draw('Area', area, values(ZIGZAG));
    const curve = xy(of(commands, 'polyline')[0]);
    const corners = of(commands, 'polygon').flatMap(xy);
    const onCurve = curve.filter(([x, y]) => corners.some(([cx, cy]) => Math.abs(cx - x) < 0.01 && Math.abs(cy - y) < 0.01));
    expect(onCurve.length).toBeGreaterThan(curve.length * 0.8);
    expect(Math.max(...corners.map(([, y]) => y))).toBe(200);
    expect(Math.min(...corners.map(([, y]) => y))).toBeCloseTo(Math.min(...curve.map(([, y]) => y)), 0);
  });

  it('cuts a tall fill into no more than 64 bands', () => {
    expect(bands(of(draw('Area', area, values([199, 199])), 'polygon'))).toHaveLength(50);
    const tall: PaneView = { ...view, rect: { ...view.rect, height: 1000 }, y: (price) => 200 - price };
    const commands = seriesCommands('Area', options('Area', area), rows('Area', values([199, 199])), true, tall);
    expect(bands(of(commands, 'polygon'))).toHaveLength(64);
  });

  it('colours each side of a baseline, line and fill, split where the curve crosses', () => {
    const over = {
      lineType: LineType.Curved,
      baseValue: { type: 'price', price: 100 },
      topLineColor: '#010000',
      bottomLineColor: '#020000',
      topFillColor1: '#640000',
      topFillColor2: '#640000',
      bottomFillColor1: '#c80000',
      bottomFillColor2: '#c80000',
    };
    const commands = draw('Baseline', over, values(ZIGZAG));
    const lines = of(commands, 'polyline');
    expect(new Set(lines.map((l) => l.color))).toEqual(new Set(['#010000', '#020000']));
    for (const line of lines) {
      const above = line.color === '#010000';
      for (const [, y] of xy(line)) expect(above ? y : -y).toBeLessThanOrEqual(above ? 101 : -99);
    }
    const polygons = of(commands, 'polygon');
    expect(new Set(polygons.map((p) => p.color))).toEqual(new Set(['rgba(100, 0, 0, 1)', 'rgba(200, 0, 0, 1)']));
    for (const polygon of polygons) {
      const above = polygon.color.startsWith('rgba(100');
      for (const [, y] of xy(polygon)) expect(above ? y : -y).toBeLessThanOrEqual(above ? 101 : -99);
    }
  });

  it('is drawn with the line hidden', () => {
    const commands = draw('Area', { ...area, lineVisible: false }, values(ZIGZAG));
    expect(of(commands, 'polyline')).toEqual([]);
    expect(of(commands, 'polygon').length).toBeGreaterThan(0);
  });
});

describe('candles and bars', () => {
  const candle = { open: 50, high: 90, low: 10, close: 70 };
  const colored = { ...candle, color: '#010101', borderColor: '#020202', wickColor: '#030303' };
  const rects = (commands: PluginCommand[]) => of(commands, 'rect');
  const colorsAt = (commands: PluginCommand[], x: number) =>
    new Set(rects(commands).filter((r) => r.x <= x && x <= r.x + r.width).map((r) => r.color));

  it('draws a bar’s own colours on that bar', () => {
    const commands = draw('Candlestick', {}, [candle, colored]);
    expect(colorsAt(commands, 10)).toEqual(new Set(['#26a69a']));
    expect(colorsAt(commands, 30)).toEqual(new Set(['#010101', '#020202', '#030303']));
  });

  it('leaves out a hidden wick and a hidden border', () => {
    const noWick = rects(draw('Candlestick', { wickVisible: false }, [colored]));
    expect(noWick.map((r) => r.color)).not.toContain('#030303');
    // Nothing reaches the high or the low, at 110 and 190.
    expect(Math.min(...noWick.map((r) => r.y))).toBeGreaterThan(120);
    const noBorder = rects(draw('Candlestick', { borderVisible: false }, [colored]));
    expect(noBorder.map((r) => r.color)).not.toContain('#020202');
    expect(noBorder).toHaveLength(3);
  });

  it('sizes the body from the bar spacing', () => {
    const body = (barSpacing: number) => {
      const commands = seriesCommands('Candlestick', options('Candlestick', { borderVisible: false }), rows('Candlestick', [candle]), true, { ...view, barSpacing });
      return Math.max(...rects(commands).map((r) => r.width));
    };
    expect(body(20)).toBe(15);
    expect(body(10)).toBe(7);
  });

  it('draws nothing of candles FerroChart draws itself', () => {
    expect(draw('Candlestick', {}, [candle])).toEqual([]);
  });

  it('draws a bar’s ticks in its own colour', () => {
    const commands = rects(draw('Bar', {}, [{ ...candle, color: '#010101' }]));
    expect(commands.map((r) => r.color)).toEqual(['#010101', '#010101', '#010101']);
  });
});

describe('the last value line', () => {
  const line = (over: object, items = values([10, 20])) => priceLine('Line', options('Line', over), rows('Line', items), view);

  it.each([
    [LineStyle.Solid, 'solid'],
    [LineStyle.Dotted, 'dotted'],
    [LineStyle.SparseDotted, 'dotted'],
    [LineStyle.Dashed, 'dashed'],
    [LineStyle.LargeDashed, 'dashed'],
  ])('crosses the plot in the colour and width given, with style %s as %s', (priceLineStyle, dash) => {
    expect(line({ priceLineStyle, priceLineColor: '#123456', priceLineWidth: 3 })).toEqual([
      { type: 'line', x1: 0, y1: 180.5, x2: 200, y2: 180.5, color: '#123456', width: 3, dash },
    ]);
  });

  it('takes the last bar’s colour without one of its own', () => {
    expect(line({}, [{ value: 10 }, { value: 20, color: '#ff0000' }] as never)).toMatchObject([{ color: '#ff0000' }]);
  });

  it('is at the last bar, or at the last one in view when asked for', () => {
    const many = values(Array.from({ length: 30 }, (_, i) => i));
    expect(line({}, many)).toMatchObject([{ y1: 171.5 }]);
    expect(line({ priceLineSource: PriceLineSource.LastVisible }, many)).toMatchObject([{ y1: 191.5 }]);
  });

  it('is not there when not visible', () => {
    expect(line({ priceLineVisible: false })).toEqual([]);
  });
});

describe('the crosshair’s dot', () => {
  const dot = (over: object, time = 1, items: object[] = values([10, 20])) =>
    crosshairDot('Line', options('Line', over), rows('Line', items), time as Time, '#fafafa', view);

  it('is ringed in the background’s colour around the bar’s', () => {
    expect(dot({})).toEqual([{ type: 'icon', shape: 'circle', x: 30, y: 180, size: 12, color: '#2196f3', border: '#fafafa', borderWidth: 2 }]);
  });

  it('takes the radius, width and colours given', () => {
    const over = {
      crosshairMarkerRadius: 6,
      crosshairMarkerBorderWidth: 0,
      crosshairMarkerBackgroundColor: '#010101',
    };
    expect(dot(over)).toEqual([{ type: 'icon', shape: 'circle', x: 30, y: 180, size: 12, color: '#010101' }]);
    expect(dot({ crosshairMarkerBorderColor: '#020202' })).toMatchObject([{ border: '#020202' }]);
  });

  it('is not there when hidden, or off the series’ data', () => {
    expect(dot({ crosshairMarkerVisible: false })).toEqual([]);
    expect(dot({ visible: false })).toEqual([]);
    expect(dot({}, 7)).toEqual([]);
    expect(dot({}, 1, [{ value: 10 }, {}, { value: 30 }])).toEqual([]);
  });
});
