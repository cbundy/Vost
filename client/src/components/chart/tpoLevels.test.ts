import { describe, expect, it } from 'vitest';
import { profileSession, splitSessions } from '../../lib/tpo';
import { DEFAULT_TPO_SETTINGS, type TpoSettings } from '../../lib/tpoSettings';
import { levelDrawing, type LevelInput } from './tpoLevels';

const DAY0 = 1_699_920_000;
const candle = (i: number, low: number, high: number) => ({ time: DAY0 + i * 1800, open: low, high, low, close: high, volume: 1 });
/** Rows 10 wide from 100: A 100-119, B 100-109, C 110-119, D 130-139. POC row 110, value area of 50% 100 to 119. */
const profile = profileSession(splitSessions([candle(0, 100, 119), candle(1, 100, 109), candle(2, 110, 119), candle(3, 130, 139)], 1800)[0], 10, { pct: 50, method: 'two', fromVolume: false })!;
/** 2 px a price, price 200 at the top. */
const y = (price: number) => (200 - price) * 2;

const draw = (patch: Partial<TpoSettings> = {}, over: Partial<LevelInput> = {}) =>
  levelDrawing({
    profile,
    rowSize: 10,
    left: 100,
    cellWidth: 20,
    layoutWidth: 40,
    sessionEndX: 300,
    paneWidth: 1000,
    settings: { ...DEFAULT_TPO_SETTINGS, ...patch },
    colors: { text: '#ffffff', muted: '#999999' },
    y,
    format: (p) => p.toFixed(2),
    labelled: true,
    pixelRatio: 2,
    ...over,
  });
const names = (out: ReturnType<typeof draw>) => out.labels.map((l) => l.text);

describe('levelDrawing', () => {
  it('draws the defaults as the chart always did', () => {
    const line = { to: 140, color: 'rgba(255,255,255,0.8)', width: 1, dash: [6, 4] };
    expect(draw()).toEqual({
      lines: [
        // The POC's runs on from its row's two letters.
        { ...line, y: 170.5, from: 140 },
        { ...line, y: 160.5, from: 100 },
        { ...line, y: 200.5, from: 100 },
      ],
      labels: [
        { text: 'POC 115.00', x: 94, y: 170, color: '#ffffff' },
        { text: 'VAH 120.00', x: 94, y: 158, color: '#999999' },
        { text: 'VAL 100.00', x: 94, y: 200, color: '#999999' },
      ],
      marks: [],
    });
  });

  it('ends the lines at the profile, the session or the right edge, or draws none and keeps the labels', () => {
    const ends = (extendLines: TpoSettings['extendLines']) => draw({ extendLines, midpoint: true }).lines.map((l) => l.to);
    expect(ends('profile')).toEqual([140, 140, 140, 140]);
    expect(ends('session')).toEqual([300, 300, 300, 300]);
    expect(ends('right')).toEqual([1000, 1000, 1000, 1000]);
    expect(ends('none')).toEqual([]);
    expect(names(draw({ extendLines: 'none' }))).toHaveLength(3);
    // A line never runs backwards from where it starts.
    expect(draw({ extendLines: 'session' }, { sessionEndX: 120 }).lines[0]).toMatchObject({ from: 140, to: 140 });
  });

  it('draws the midpoint at the middle of the price range, muted and unlabelled', () => {
    const out = draw({ midpoint: true, levelLineStyle: 'solid' });
    expect(out.lines[3]).toEqual({ y: y(119.5) + 0.5, from: 100, to: 140, color: '#999999', width: 1, dash: [] });
    expect(out.labels).toHaveLength(3);
  });

  it('leaves out a level switched off, with its label', () => {
    const out = draw({ pocOn: false });
    expect(out.lines.map((l) => l.y)).toEqual([160.5, 200.5]);
    expect(names(out)).toEqual(['VAH 120.00', 'VAL 100.00']);
    expect(names(draw({ vahOn: false }))).toEqual(['POC 115.00', 'VAL 100.00']);
    expect(draw({ valOn: false }).lines).toHaveLength(2);
    // Without the POC's label the others stand at their own lines.
    expect(out.labels.map((l) => l.y)).toEqual([160, 200]);
  });

  it('keeps VAH and VAL apart without the POC\'s label', () => {
    const [vah, val] = draw({ pocLabel: false }, { y: (p) => (200 - p) / 10 }).labels;
    expect(val.y - vah.y).toBe(12);
  });

  it('takes each level\'s own colour for its line and label', () => {
    const out = draw({ pocColor: '#ff0000', valColor: '#00ff00' });
    expect(out.lines.map((l) => l.color)).toEqual(['#ff0000', 'rgba(255,255,255,0.8)', '#00ff00']);
    expect(out.labels.map((l) => l.color)).toEqual(['#ff0000', '#999999', '#00ff00']);
  });

  it('draws thickness 0 as one device pixel and n as n CSS pixels, on whole pixels', () => {
    const out = draw({ pocThickness: 0, vahThickness: 3, valThickness: 4 });
    expect(out.lines.map((l) => [l.width, l.y])).toEqual([
      [0.5, 170.25],
      [3, 160.5],
      [4, 200],
    ]);
  });

  it('hides a label alone', () => {
    const out = draw({ vahLabel: false });
    expect(names(out)).toEqual(['POC 115.00', 'VAL 100.00']);
    expect(out.lines).toHaveLength(3);
    expect(draw({}, { labelled: false }).labels).toEqual([]);
  });

  it('marks the initial balance left of the profile and the single prints right of their cells, only when on', () => {
    // A and B trade 100 to 119.
    expect(draw({ initialBalance: true }).marks).toEqual([{ x: 97, y: y(119), width: 2, height: y(100) - y(119), color: '#ffffff' }]);
    // Row 130 holds D alone.
    expect(draw({ singlePrints: true }).marks).toEqual([{ x: 120, y: y(140), width: 2, height: 19, color: '#999999' }]);
  });
});
