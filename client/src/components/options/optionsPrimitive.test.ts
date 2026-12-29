import { describe, expect, it, vi } from 'vitest';
import type { OptionsSnapshot } from '../../../../shared/options.ts';
import { defaultIndicator } from '../../lib/indicatorCompute';
import { GREEK, optionsStudies, STUDY_PLOTS, type OptionsStudyKind } from '../../lib/optionsStudies';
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
function paint(kind: OptionsStudyKind, style?: IndicatorStyle, held: OptionsSnapshot | null = snapshot, params?: Record<string, number>, panes = 1) {
  const spec = defaultIndicator(kind);
  const drawing: OptionsDrawing = { studies: optionsStudies([{ ...spec, params: { ...spec.params, ...params }, ...(style && { style }) }]), snapshot: held, times: [0, 100, 200] };
  const prim = new OptionsPrimitive(() => drawing);
  const requestUpdate = vi.fn();
  prim.attached({
    // As lightweight-charts 5.2.1: a bar index that is not whole answers 0.
    chart: { panes: () => Array.from({ length: panes }), timeScale: () => ({ logicalToCoordinate: (i: number) => (Number.isInteger(i) ? i * 10 : 0) }) },
    series: { priceToCoordinate: (price: number) => 500 - price },
    requestUpdate,
  } as never);
  const fills: [string, ...number[]][] = [];
  const texts: string[] = [];
  const written: Array<{ text: string; color: string; x: number; y: number }> = [];
  const boxes: number[][] = [];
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
    fillText(text: string, x: number, y: number) {
      texts.push(text);
      written.push({ text, color: this.fillStyle, x, y });
    },
    font: '',
    // Six pixels a character at 10px, in the size of the font set.
    measureText(text: string) {
      return { width: text.length * 0.6 * Number(/(\d+)px/.exec(this.font)![1]) };
    },
    strokeRect: (...box: number[]) => void boxes.push(box),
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
  return { fills, texts, written, boxes, strokes, paths, requestUpdate };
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

  // Gamma x OI x size x spot^2 x 0.01: the call at 110 is +2M, the put at 90 is -4M.
  const held = {
    ...snapshot,
    instruments: [
      { ...option('call', 110), delta: 0.4, gamma: 2000 },
      { ...option('put', 90), delta: -0.2, gamma: 4000 },
    ],
  } as unknown as OptionsSnapshot;
  const gamma = { greek: GREEK.gamma };

  it('paints one Greek Exposure bar per strike, the largest starred', () => {
    const { fills, texts } = paint('greek-exposure', undefined, held, gamma);
    expect(fills.map((f) => [f[0], f[1], f[3]])).toEqual([
      [`rgba(${rgb(theme.amber)},0.6)`, 300, 100],
      [`rgba(${rgb(theme.green)},0.6)`, 350, 50],
    ]);
    expect(texts).toEqual(['★ -$4.0M']);
  });

  it('paints the chosen greek: delta is positive for the call and the put', () => {
    // 0.4 x 10 x 100 = 400 and -1 x -0.2 x 10 x 100 = 200.
    const { fills, texts } = paint('greek-exposure', undefined, held);
    expect(fills.map((f) => f[0])).toEqual([`rgba(${rgb(theme.green)},0.6)`, `rgba(${rgb(theme.amber)},0.6)`]);
    expect(texts).toEqual(['★ +$400']);
  });

  it('leaves out each turned off row of Greek Exposure', () => {
    const plots = STUDY_PLOTS['greek-exposure'];
    const off = paint('greek-exposure', { plots: { [plots.top.key]: { visible: false }, [plots.positive.key]: { visible: false } } }, held, gamma);
    expect([off.fills.map((f) => f[0]), off.texts]).toEqual([[`rgba(${rgb(theme.red)},0.6)`], []]);
    const noNegative = paint('greek-exposure', { plots: { [plots.top.key]: { visible: false }, [plots.negative.key]: { visible: false } } }, held, gamma);
    expect(noNegative.fills.map((f) => f[0])).toEqual([`rgba(${rgb(theme.green)},0.6)`]);
  });

  const figures = {
    ...chain,
    summary: { ...snapshot.summary, totalGex: -2e6, regime: 'short-gamma', putCallRatio: 0.85, riskReversal25: null, topNode: null, aboveSpot: 2e6, belowSpot: -4e6 },
  } as unknown as OptionsSnapshot;

  it('paints the dashboard as a filled, ruled table of nine labels, values and notes in the theme’s inks', () => {
    const { fills, written, boxes } = paint('options-dashboard', undefined, figures);
    expect(written).toHaveLength(27);
    expect(written.filter((w) => w.color === theme.text).map((w) => w.text)).toEqual(['±10 ±10.0%', 'Short gamma', '0.85', '-', '-', '+$2.0M / -$4.0M', '-$2.0M', '98', '90']);
    expect(written.filter((w) => w.color === theme.muted)).toHaveLength(18);
    expect(written.filter((_w, i) => i % 3 === 0).map((w) => w.text)).toEqual(['Expected move', 'Dealer regime', 'P/C ratio', '25Δ RR', 'Top node', 'Above / below spot', 'Total GEX', 'Gamma flip', 'Max pain']);
    expect(fills.map((f) => f[0])).toEqual([theme.panel2]);
    expect(boxes).toHaveLength(9);
  });

  it('stands the dashboard on the attribution mark only on the lowest pane', () => {
    const bottom = (panes: number) => {
      const [[, , y, , height]] = paint('options-dashboard', undefined, figures, undefined, panes).fills;
      return y + height;
    };
    expect([bottom(1), bottom(2)]).toEqual([500 - 29 - 4, 500 - 4]);
  });

  it('applies the dashboard’s Background and Text rows', () => {
    const plots = STUDY_PLOTS['options-dashboard'];
    const own = paint('options-dashboard', { plots: { [plots.background.key]: { visible: false }, [plots.text.key]: { color: '#ff0000' } } }, figures);
    expect(own.fills).toEqual([]);
    expect(new Set(own.written.map((w) => w.color))).toEqual(new Set(['#ff0000']));
    const faded = paint('options-dashboard', { plots: { [plots.background.key]: { color: '#00ff00', opacity: 50 }, [plots.text.key]: { opacity: 50 } } }, figures);
    expect(faded.fills.map((f) => f[0])).toEqual(['rgba(0,255,0,0.5)']);
    expect(new Set(faded.written.map((w) => w.color))).toEqual(new Set([`rgba(${rgb(theme.text)},0.5)`, `rgba(${rgb(theme.muted)},0.5)`]));
    expect(paint('options-dashboard', { plots: { [plots.text.key]: { visible: false } } }, figures).written).toEqual([]);
  });

  it('paints the dashboard over every other study, whatever order they were added in', () => {
    const drawing: OptionsDrawing = { studies: optionsStudies([defaultIndicator('options-dashboard'), defaultIndicator('gex-profile')]), snapshot: figures, times: [] };
    const prim = new OptionsPrimitive(() => drawing);
    prim.attached({ chart: { panes: () => [0] }, series: { priceToCoordinate: (price: number) => 500 - price }, requestUpdate: () => undefined } as never);
    const texts: string[] = [];
    const ctx = new Proxy({ measureText: () => ({ width: 10 }), fillText: (text: string) => void texts.push(text) } as Record<string, unknown>, {
      get: (target, key: string) => target[key] ?? (() => undefined),
    });
    prim.paneViews()[1].renderer()!.draw({ useMediaCoordinateSpace: (f: (s: unknown) => void) => f({ context: ctx, mediaSize: { width: 400, height: 500 } }) } as never);
    expect(texts[0]).toBe('★ -$4.0M');
    expect(texts.at(-1)).toBe('all expiries');
  });

  it('paints nothing without figures', () => {
    for (const kind of ['gex-profile', 'expected-move', 'gex-curve', 'greek-exposure', 'options-dashboard'] as const) {
      const none = paint(kind, undefined, null);
      expect([none.fills, none.texts, none.strokes]).toEqual([[], [], 0]);
    }
  });
});
