import { describe, expect, it, vi } from 'vitest';
import type { OptionsSnapshot } from '../../../../shared/options.ts';
import { defaultIndicator } from '../../lib/indicatorCompute';
import { optionsStudies, STUDY_PLOTS } from '../../lib/optionsStudies';
import type { IndicatorStyle } from '../../lib/plotStyle';
import { theme } from '../../lib/theme';
import { OptionsPrimitive, type OptionsDrawing } from './optionsPrimitive';

const snapshot = {
  asOf: 250_000,
  spot: 100,
  summary: {
    expectedMove: { expiry: 500_000, strike: 100, move: 10, percent: 10 },
    expectedMoves: [],
    gexByStrike: [
      { strike: 90, call: 2e6, put: 0, net: 2e6 },
      { strike: 110, call: 0, put: -4e6, net: -4e6 },
    ],
    gexNearest: [],
  },
} as unknown as OptionsSnapshot;

/** What a paint of both layers filled, stroked and wrote. */
function paint(kind: 'gex-profile' | 'expected-move' | 'gex-curve', style?: IndicatorStyle, held: OptionsSnapshot | null = snapshot) {
  const drawing: OptionsDrawing = { studies: optionsStudies([{ ...defaultIndicator(kind), ...(style && { style }) }]), snapshot: held, times: [0, 100, 200] };
  const prim = new OptionsPrimitive(() => drawing);
  const requestUpdate = vi.fn();
  prim.attached({
    // As lightweight-charts 5.2.1: a bar index that is not whole answers 0.
    chart: { timeScale: () => ({ logicalToCoordinate: (i: number) => (Number.isInteger(i) ? i * 10 : 0) }) },
    series: { priceToCoordinate: (price: number) => 500 - price },
    requestUpdate,
  } as never);
  const fills: [string, ...number[]][] = [];
  const texts: string[] = [];
  let strokes = 0;
  /** Each stroked path with its colour, as `[x, y]` points. */
  const paths: Array<{ color: string; points: number[][] }> = [];
  let path: number[][] = [];
  const ctx = {
    fillStyle: '',
    save: () => undefined,
    restore: () => undefined,
    fillRect(...box: number[]) {
      fills.push([this.fillStyle, ...box]);
    },
    fillText: (text: string) => void texts.push(text),
    strokeText: () => undefined,
    strokeStyle: '',
    beginPath: () => void (path = []),
    moveTo: (x: number, y: number) => void path.push([x, y]),
    lineTo: (x: number, y: number) => void path.push([x, y]),
    stroke() {
      strokes++;
      paths.push({ color: this.strokeStyle, points: path });
    },
  };
  const target = { useMediaCoordinateSpace: (f: (s: unknown) => void) => f({ context: ctx, mediaSize: { width: 400, height: 500 } }) };
  for (const view of prim.paneViews()) view.renderer()!.draw(target as never);
  prim.update();
  return { fills, texts, strokes, paths, requestUpdate };
}

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(',');

describe('OptionsPrimitive', () => {
  it('paints the bars by sign with the top node in its own colour, starred', () => {
    const { fills, texts, requestUpdate } = paint('gex-profile');
    expect(fills.map((f) => [f[0], f[1], f[3]])).toEqual([
      [`rgba(${rgb(theme.green)},0.6)`, 350, 50],
      [`rgba(${rgb(theme.amber)},0.6)`, 300, 100],
    ]);
    expect(texts).toEqual(['★ -$4.0M']);
    expect(requestUpdate).toHaveBeenCalledOnce();
  });

  it('hides a turned off row: the top node falls back to its sign colour, unmarked', () => {
    const off = paint('gex-profile', { plots: { [STUDY_PLOTS['gex-profile'].top.key]: { visible: false }, [STUDY_PLOTS['gex-profile'].positive.key]: { visible: false } } });
    expect(off.fills.map((f) => f[0])).toEqual([`rgba(${rgb(theme.red)},0.6)`]);
    expect(off.texts).toEqual([]);
  });

  it('paints the band to the pane edge or the expiry, with its move, in the row’s colour and opacity', () => {
    const { fills, texts, strokes } = paint('expected-move', { plots: { [STUDY_PLOTS['expected-move'].band.key]: { color: '#ff0000', opacity: 50 } } });
    expect(fills).toEqual([['rgba(255,0,0,0.07)', 25, 390, 25, 20]]);
    expect([texts, strokes]).toEqual([['±10'], 1]);
  });

  const option = (type: 'call' | 'put', strike: number) => ({ type, strike, expiry: snapshot.asOf + 365 * 86_400_000, markIv: 0.2, forward: 100, openInterest: 10, contractSize: 1 });
  const chain = { ...snapshot, instruments: [option('call', 110), option('put', 90)] } as unknown as OptionsSnapshot;

  it('strokes the GEX curve by sign and the flip across the pane with its price, and no band', () => {
    const { fills, texts, paths } = paint('gex-curve', undefined, chain);
    expect(fills).toEqual([]);
    expect(paths.map((p) => p.color)).toEqual([theme.red, theme.green, '#a855f7']);
    const [below, above, flip] = paths.map((p) => p.points);
    // Both runs meet at the right edge, where net GEX is zero, at the flip's height; the largest takes a quarter width.
    const y = 500 - Math.sqrt(110 * 90) * Math.exp(-0.02);
    expect(below[below.length - 1]).toEqual(above[0]);
    expect(above[0][0]).toBe(400);
    expect(above[0][1]).toBeCloseTo(y, 1);
    expect(Math.min(...[...below, ...above].map(([x]) => x))).toBeCloseTo(300, 8);
    expect(flip).toEqual([[0, expect.closeTo(y, 1)], [400, expect.closeTo(y, 1)]]);
    expect(texts).toEqual(['Gamma flip 98']);
  });

  it('leaves out the flip with no crossing, and each turned off row of the curve', () => {
    const calls = { ...snapshot, instruments: [option('call', 110)] } as unknown as OptionsSnapshot;
    const none = paint('gex-curve', undefined, calls);
    expect([none.paths.map((p) => p.color), none.texts]).toEqual([[theme.green], []]);
    const off = paint('gex-curve', { plots: { [STUDY_PLOTS['gex-curve'].flip.key]: { visible: false }, [STUDY_PLOTS['gex-curve'].negative.key]: { visible: false } } }, chain);
    expect([off.paths.map((p) => p.color), off.texts]).toEqual([[theme.green], []]);
  });

  it('paints nothing without figures', () => {
    for (const kind of ['gex-profile', 'expected-move', 'gex-curve'] as const) {
      const none = paint(kind, undefined, null);
      expect([none.fills, none.texts, none.strokes]).toEqual([[], [], 0]);
    }
  });
});
