import { describe, expect, it, vi } from 'vitest';
import type { OptionsSnapshot } from '../../../../shared/options.ts';
import { defaultIndicator } from '../../lib/indicatorCompute';
import { GREEK, optionsStudies, STUDY_PLOTS, type OptionsStudyKind } from '../../lib/optionsStudies';
import type { IndicatorStyle } from '../../lib/plotStyle';
import { downColor, theme, upColor } from '../../lib/theme';
import { OptionsPrimitive, type OptionsDrawing } from './optionsPrimitive';
import { studyNotes } from './studyPainters';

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
function paint(kind: OptionsStudyKind, style?: IndicatorStyle, held: OptionsSnapshot | null = snapshot, params?: Record<string, number>, panes = 1, rank: OptionsDrawing['rank'] = null) {
  const spec = defaultIndicator(kind);
  const drawing: OptionsDrawing = { studies: optionsStudies([{ ...spec, params: { ...spec.params, ...params }, ...(style && { style }) }]), snapshot: held, times: [0, 100, 200], closes: [90, 100, 110], pointer: null, rank };
  const prim = new OptionsPrimitive(() => drawing);
  const requestUpdate = vi.fn();
  prim.attached({
    // As lightweight-charts 5.2.1: a bar index that is not whole answers 0.
    chart: { panes: () => Array.from({ length: panes }), timeScale: () => ({ logicalToCoordinate: (i: number) => (Number.isInteger(i) ? i * 10 : 0) }) },
    series: { priceToCoordinate: (price: number) => 500 - price, coordinateToPrice: (y: number) => 500 - y },
    requestUpdate,
  } as never);
  const fills: [string, ...number[]][] = [];
  const texts: string[] = [];
  const written: Array<{ text: string; color: string; x: number; y: number }> = [];
  const boxes: number[][] = [];
  let strokes = 0;
  /** Each stroked path with its colour, as `[x, y]` points. */
  const paths: Array<{ color: string; points: number[][]; dash?: number[] }> = [];
  /** The centre of each dot drawn. */
  const dots: number[][] = [];
  let dash: number[] = [];
  let path: number[][] = [];
  /** Each filled path with its colour. */
  const areas: Array<{ color: string; points: number[][] }> = [];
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
    closePath: () => undefined,
    rect: (x: number, y: number, width: number, height: number) => void path.push([x, y], [x + width, y + height]),
    arc: (x: number, y: number) => void dots.push([x, y]),
    setLineDash: (next: number[]) => void (dash = next),
    fill() {
      areas.push({ color: this.fillStyle, points: path });
    },
    stroke() {
      strokes++;
      paths.push({ color: this.strokeStyle, points: path, ...(dash.length > 0 && { dash }) });
    },
  };
  const target = { useMediaCoordinateSpace: (f: (s: unknown) => void) => f({ context: ctx, mediaSize: { width: 400, height: 500 } }) };
  for (const view of prim.paneViews()) view.renderer()!.draw(target as never);
  prim.update();
  return { fills, texts, written, boxes, strokes, paths, areas, dots, requestUpdate };
}

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(',');

describe('OptionsPrimitive', () => {
  const traded = (strikeMinutes: Array<[number, number, number, number]>) => ({ ...snapshot, flow: { from: 0, to: 300_000, strikeMinutes } }) as unknown as OptionsSnapshot;
  // 100s bars 10 px apart; strikes 90 and 110 lie at y 410 and 390.
  const trades = traded([
    [0, 90, 4, 2],
    [120_000, 110, 0, 1],
  ]);
  const [calls, puts, total] = [upColor(), downColor(), '#3b82f6'].map((c) => `rgba(${rgb(c)},0.6)`);

  it('paints Strike Lanes’ calls above and puts below each strike, a bar wide', () => {
    expect(paint('strike-lanes', undefined, trades).fills).toEqual([
      [calls, -5, 402, 10, 8],
      [puts, -5, 410, 10, 4],
      [puts, 5, 390, 10, 2],
    ]);
  });

  it('paints one Total band a bar when Strike Lanes are merged, and nothing for a turned off plot or an empty flow', () => {
    expect(paint('strike-lanes', undefined, trades, { merge: 1 }).fills.map((f) => [f[0], f[4]])).toEqual([
      [total, 16],
      [total, expect.closeTo(16 / 6)],
    ]);
    const plots = STUDY_PLOTS['strike-lanes'];
    expect(paint('strike-lanes', { plots: { [plots.puts.key]: { visible: false } } }, trades).fills.map((f) => f[0])).toEqual([calls]);
    expect(paint('strike-lanes', { plots: { [plots.total.key]: { visible: false } } }, trades, { merge: 1 }).fills).toEqual([]);
    expect(paint('strike-lanes', undefined, traded([])).fills).toEqual([]);
  });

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
    const drawing: OptionsDrawing = { studies: optionsStudies([defaultIndicator('options-dashboard'), defaultIndicator('gex-profile')]), snapshot: figures, times: [], closes: [], pointer: null };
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

  // Ten days out, nine strikes at one IV: enough for a smile, around the spot of 100.
  const DAY = 86_400_000;
  const smile = (days: number, strikes: number[]) => strikes.map((strike) => ({ type: 'call', strike, expiry: snapshot.asOf + days * DAY, markIv: 0.5, forward: 100 }));
  const cloudy = { ...snapshot, instruments: smile(10, [80, 85, 90, 95, 100, 105, 110, 115, 120]) } as unknown as OptionsSnapshot;
  const cloud = `rgba(${rgb('#06b6d4')},0.14)`;

  it('fills the Odds Cloud’s three bands from the widest in, strokes their edges from spot and names each chance', () => {
    const { areas, paths, written } = paint('odds-cloud', undefined, cloudy);
    expect(areas.map((a) => a.color)).toEqual([cloud, cloud, cloud]);
    expect(paths.map((p) => p.color)).toEqual(Array(6).fill('#06b6d4'));
    // Every edge starts at spot, at the snapshot's time.
    for (const p of paths) expect(p.points[0]).toEqual([expect.closeTo(25, 6), 400]);
    // Upper and lower edges of each band by turns: the widest band reaches furthest from spot.
    const ends = paths.map((p) => p.points.at(-1)![1]);
    expect(ends[0]).toBeLessThan(ends[2]);
    expect(ends[2]).toBeLessThan(ends[4]);
    expect(ends[4]).toBeLessThan(400);
    expect(ends[1]).toBeGreaterThan(ends[3]);
    expect(ends[3]).toBeGreaterThan(ends[5]);
    expect(written.map((w) => w.text)).toEqual(['95%', '68%', '50%']);
    expect(written.every((w) => w.x <= 396 && w.y > 0 && w.y < 500)).toBe(true);
    expect(written[1].y - written[0].y).toBeGreaterThanOrEqual(12);
    expect(written[2].y - written[1].y).toBeGreaterThanOrEqual(12);
  });

  it('keeps the Odds Cloud’s labels below the chart’s buttons when an edge leaves the top of the pane', () => {
    // A spot of 600 stands above this pane of 500, and so does every upper edge.
    const high = { ...snapshot, spot: 600, instruments: smile(10, [600]).map((o) => ({ ...o, forward: 600 })) } as unknown as OptionsSnapshot;
    const { paths, written } = paint('odds-cloud', undefined, high);
    expect(Math.max(...paths[0].points.map(([, y]) => y))).toBeLessThan(0);
    expect(written[0].text).toBe('95%');
    expect(written[0].y).toBe(54);
  });

  it('draws nothing of the Odds Cloud with its Cloud row off, and applies the row’s colour', () => {
    const key = STUDY_PLOTS['odds-cloud'].cloud.key;
    const off = paint('odds-cloud', { plots: { [key]: { visible: false } } }, cloudy);
    expect([off.areas, off.paths, off.texts]).toEqual([[], [], []]);
    const red = paint('odds-cloud', { plots: { [key]: { color: '#ff0000' } } }, cloudy);
    expect(new Set([...red.areas.map((a) => a.color), ...red.paths.map((p) => p.color)])).toEqual(new Set(['rgba(255,0,0,0.14)', '#ff0000']));
  });

  it('notes the Odds Cloud’s expiries with too few strikes, and no implied volatility at all', () => {
    const note = (instruments: unknown[], params?: Record<string, number>) => {
      const spec = defaultIndicator('odds-cloud');
      const [study] = optionsStudies([{ ...spec, id: 'o', params: { ...spec.params, ...params } }]);
      return studyNotes([study], { ...snapshot, instruments } as unknown as OptionsSnapshot).o ?? null;
    };
    const thin = [...smile(10, [80, 90, 100, 110, 120]), ...smile(20, [90, 110]), ...smile(30, [100])];
    expect(note(thin)).toBe('Lognormal (few strikes): Jan 21, Jan 31');
    // The nearest expiry alone is drawn, and it has a smile.
    expect(note(thin, { expiry: 0 })).toBeNull();
    expect(note([])).toBe('No implied volatility to draw');
  });

  const listed = (type: 'call' | 'put', strike: number, openInterest: number) => ({ type, strike, expiry: snapshot.asOf + 29 * 3_600_000, openInterest, contractSize: 1 });
  // Max pain is 100: it pays the 90 calls and the 110 puts alone.
  const interest = {
    ...snapshot,
    expiries: [snapshot.asOf + 29 * 3_600_000],
    instruments: [listed('call', 90, 10), listed('put', 90, 20), listed('call', 100, 50), listed('put', 100, 30), listed('call', 110, 20), listed('put', 110, 10)],
  } as unknown as OptionsSnapshot;
  const atSnapshot = <T>(run: () => T): T => {
    vi.useFakeTimers({ now: snapshot.asOf });
    try {
      return run();
    } finally {
      vi.useRealTimers();
    }
  };

  it('paints Strike Breakdown’s call and put bar per strike, its max pain line and label with the time left', () => {
    const { fills, texts, paths, written } = atSnapshot(() => paint('strike-breakdown', undefined, interest));
    const calls = `rgba(${rgb(upColor())},0.6)`;
    const puts = `rgba(${rgb(downColor())},0.6)`;
    expect(fills.map((f) => [f[0], f[3]])).toEqual([[calls, 20], [puts, 40], [calls, 100], [puts, 60], [calls, 40], [puts, 20]]);
    expect(paths).toEqual([{ color: theme.amber, points: [[0, 400], [400, 400]] }]);
    expect(texts).toEqual(['C 50', 'P 30', 'Max pain 100 · Jan 2 · 29h']);
    // Both bar labels stand on the line's own strike: the max pain label stays just above the line and ends left of
    // the call's, which would stand under it.
    const [c, , pain] = written;
    expect([c.y, pain.y]).toEqual([394, 392]);
    expect(pain.x).toBeLessThanOrEqual(c.x - c.text.length * 6);
  });

  it('applies Strike Breakdown’s rows: Max pain off drops the line, Calls takes its colour', () => {
    const plots = STUDY_PLOTS['strike-breakdown'];
    const own = paint('strike-breakdown', { plots: { [plots.pain.key]: { visible: false }, [plots.calls.key]: { color: '#ff0000' } } }, interest);
    expect([own.paths, own.texts]).toEqual([[], ['C 50', 'P 30']]);
    expect(own.fills.map((f) => f[0])).toContain('rgba(255,0,0,0.6)');
    expect(own.fills.map((f) => f[0])).not.toContain(`rgba(${rgb(upColor())},0.6)`);
    const bare = paint('strike-breakdown', { plots: { [plots.calls.key]: { visible: false }, [plots.puts.key]: { visible: false } } }, interest);
    expect([bare.fills, bare.paths.length]).toEqual([[], 1]);
  });

  it('draws nothing of a Strike Breakdown expiry that does not exist, and notes it', () => {
    const none = paint('strike-breakdown', undefined, interest, { expiry: 1 });
    expect([none.fills, none.paths, none.texts]).toEqual([[], [], []]);
    const [study] = optionsStudies([{ ...defaultIndicator('strike-breakdown'), id: 's', params: { expiry: 1 } }]);
    expect(studyNotes([study], interest)).toEqual({ s: 'Only 1 expiry ahead' });
  });

  // Gamma x OI x size x spot^2 x 0.01 = gamma x 1000: the near call at 110 is +2M, the far put at 90 is -4M.
  const quoted = (type: 'call' | 'put', strike: number, days: number, gamma: number | null) => ({ ...option(type, strike), expiry: snapshot.asOf + days * 86_400_000, gamma });
  const board = { ...snapshot, instruments: [quoted('call', 110, 1, 2000), quoted('put', 90, 8, 4000)] } as unknown as OptionsSnapshot;
  const [green, red] = [rgb(theme.green), rgb(theme.red)];

  it('paints one Strike Matrix cell per strike and expiry, shaded by size, under the expiry names, the strongest starred', () => {
    const { fills, written } = paint('strike-matrix', undefined, board);
    // Two columns of 44 at the right of a pane of 400, rows at 500 - strike.
    expect(fills).toEqual([
      [`rgba(${red},1)`, 357, 403, 43, 14],
      [`rgba(${green},0.5)`, 313, 383, 43, 14],
    ]);
    expect(written.map((w) => [w.text, w.x, w.y])).toEqual([
      ['Jan 2', 334, 56],
      ['Jan 9', 378, 56],
      ['★ -$4.0M', 308, 410],
    ]);
    expect(written[2].color).toBe(theme.red);
  });

  it('hides the cells of a turned off Strike Matrix row and scales the rest without them', () => {
    const plots = STUDY_PLOTS['strike-matrix'];
    const off = paint('strike-matrix', { plots: { [plots.negative.key]: { visible: false } } }, board);
    expect(off.fills.map((f) => f[0])).toEqual([`rgba(${green},1)`]);
    expect(off.texts).toEqual(['Jan 2', 'Jan 9', '★ +$2.0M']);
    const none = paint('strike-matrix', { plots: { [plots.negative.key]: { visible: false }, [plots.positive.key]: { visible: false } } }, board);
    expect([none.fills, none.texts]).toEqual([[], []]);
  });

  it('notes a Strike Matrix without any gamma exposure, and draws nothing of it', () => {
    const empty = { ...snapshot, instruments: [quoted('call', 110, 1, null)] } as unknown as OptionsSnapshot;
    const [study] = optionsStudies([{ ...defaultIndicator('strike-matrix'), id: 'm' }]);
    expect(studyNotes([study], empty).m).toBe('No gamma exposure to draw');
    expect(studyNotes([study], board).m).toBeUndefined();
    const { fills, texts } = paint('strike-matrix', undefined, empty);
    expect([fills, texts]).toEqual([[], []]);
  });

  // Two expiries of four options each around a forward of 100, the put side richer.
  const vol = (type: 'call' | 'put', strike: number, days: number, markIv: number, delta: number) => ({ type, strike, expiry: snapshot.asOf + days * DAY, markIv, forward: 100, delta });
  const expiry = (days: number, put: number, call: number) => [
    vol('put', 90, days, put, -0.2),
    vol('put', 110, days, put, -0.6),
    vol('call', 90, days, call, 0.6),
    vol('call', 110, days, call, 0.2),
  ];
  const term = {
    ...snapshot,
    expiries: [snapshot.asOf + 10 * DAY, snapshot.asOf + 30 * DAY],
    instruments: [...expiry(10, 0.6, 0.5), ...expiry(30, 0.5, 0.6)],
  } as unknown as OptionsSnapshot;
  const termPlots = STUDY_PLOTS['iv-term-structure'];
  const smilePlots = STUDY_PLOTS['iv-smile'];

  it('paints IV Term Structure as a titled box with the ATM IV line and dots, the risk reversal bars and the days', () => {
    const { fills, texts, paths, dots, boxes, written } = paint('iv-term-structure', undefined, term);
    // Top right of a pane of 400, below the chart's buttons.
    expect(boxes).toEqual([[136, 52, 260, 150]]);
    expect(fills[0]).toEqual([theme.panel2, 136, 52, 260, 150]);
    expect(fills.slice(1).map((f) => f[0])).toEqual([`rgba(${rgb('#a855f7')},0.6)`, `rgba(${rgb('#a855f7')},0.6)`]);
    // The nearer expiry's reversal is negative (below the zero line at 160), the farther one's positive.
    expect([fills[1][2], Number(fills[2][2]) + Number(fills[2][4])]).toEqual([160, 160]);
    const zeroInk = `rgba(${rgb(theme.muted)},0.6)`;
    expect(paths.map((p) => p.color)).toEqual([zeroInk, '#3b82f6']);
    expect(dots).toEqual(paths[1].points);
    expect(texts).toEqual(['+10.0', '55.0%', 'Jan 11', 'Jan 31', 'IV Term Structure']);
    expect(written.at(-1)!.color).toBe(theme.text);
  });

  it('applies IV Term Structure’s rows, and draws nothing with every row hidden', () => {
    const noLine = paint('iv-term-structure', { plots: { [termPlots.atm.key]: { visible: false }, [termPlots.background.key]: { visible: false } } }, term);
    expect([noLine.dots, noLine.paths.map((p) => p.color), noLine.texts.filter((t) => t.includes('%'))]).toEqual([[], [`rgba(${rgb(theme.muted)},0.6)`], []]);
    expect(noLine.fills.map((f) => f[0])).toEqual(Array(2).fill(`rgba(${rgb('#a855f7')},0.6)`));
    const own = paint('iv-term-structure', { plots: { [termPlots.reversal.key]: { visible: false }, [termPlots.atm.key]: { color: '#ff0000' } } }, term);
    expect([own.fills.map((f) => f[0]), own.paths.map((p) => p.color), own.texts.includes('+10.0')]).toEqual([[theme.panel2], ['#ff0000'], false]);
    const none = paint('iv-term-structure', { plots: Object.fromEntries(Object.values(termPlots).map((p) => [p.key, { visible: false }])) }, term);
    expect([none.fills, none.texts, none.strokes, none.boxes]).toEqual([[], [], 0, []]);
  });

  it('paints IV Smile as a curve from the right edge with its end IVs, and the forward dashed with its label', () => {
    const skew = { ...term, instruments: [vol('put', 90, 10, 0.7, -0.2), vol('call', 110, 10, 0.5, 0.2)] } as unknown as OptionsSnapshot;
    const { paths, texts, written } = paint('iv-smile', undefined, skew);
    expect(paths).toEqual([
      // The lowest IV 12 from the right edge, the highest a quarter of the width; strikes at 500 - strike.
      { color: theme.amber, points: [[300, 400], [400, 400]], dash: [4, 3] },
      { color: '#06b6d4', points: [[300, 410], [388, 390]] },
    ]);
    expect(texts).toEqual(['50.0%', '70.0%', 'Fwd 100 · ATM 60.0% · Jan 11']);
    expect(written[2]).toMatchObject({ x: 296, y: 392, color: theme.amber });
  });

  it('applies IV Smile’s rows, and draws nothing with both hidden', () => {
    const noForward = paint('iv-smile', { plots: { [smilePlots.forward.key]: { visible: false }, [smilePlots.smile.key]: { color: '#ff0000' } } }, term);
    expect([noForward.paths.map((p) => p.color), noForward.texts.some((t) => t.startsWith('Fwd'))]).toEqual([['#ff0000'], false]);
    const noSmile = paint('iv-smile', { plots: { [smilePlots.smile.key]: { visible: false } } }, term);
    expect([noSmile.paths.map((p) => p.color), noSmile.texts.length]).toEqual([[theme.amber], 1]);
    const none = paint('iv-smile', { plots: { [smilePlots.smile.key]: { visible: false }, [smilePlots.forward.key]: { visible: false } } }, term);
    expect([none.texts, none.strokes]).toEqual([[], 0]);
  });

  it('notes what IV Term Structure and IV Smile cannot draw, and draws nothing of it', () => {
    const notes = (kind: 'iv-term-structure' | 'iv-smile', held: OptionsSnapshot, params?: Record<string, number>) => {
      const spec = defaultIndicator(kind);
      return studyNotes(optionsStudies([{ ...spec, id: 'v', params: { ...spec.params, ...params } }]), held).v ?? null;
    };
    const bare = { ...term, instruments: [] } as unknown as OptionsSnapshot;
    const single = { ...term, instruments: [vol('call', 110, 10, 0.5, 0.2)] } as unknown as OptionsSnapshot;
    expect([notes('iv-term-structure', term), notes('iv-term-structure', bare)]).toEqual([null, 'No implied volatility to draw']);
    expect([notes('iv-smile', term), notes('iv-smile', single), notes('iv-smile', bare)]).toEqual([null, 'No implied volatility to draw', 'No implied volatility to draw']);
    expect(notes('iv-smile', term, { expiry: 2 })).toBe('Only 2 expiries ahead');
    for (const [kind, held, params] of [['iv-term-structure', bare], ['iv-smile', single], ['iv-smile', term, { expiry: 2 }]] as const) {
      const none = paint(kind, undefined, held, params);
      expect([none.fills, none.texts, none.strokes, none.boxes]).toEqual([[], [], 0, []]);
    }
  });

  it('paints IV Rank from the year’s figures alone, with no snapshot, and its rows apply', () => {
    const rank = { rank: 25, low: 40, high: 80 };
    const drawn = paint('iv-rank', undefined, null, undefined, 1, rank);
    // Bottom right of a pane of 400 by 500, clear of the High and Low tags at its edge.
    expect(drawn.boxes).toEqual([[172, 404, 184, 92]]);
    expect(drawn.texts).toEqual(['IV Rank', '25%', '1Y low', '40.0', '1Y high', '80.0']);
    expect(drawn.paths.map((p) => p.color).at(-1)).toBe('#3b82f6');
    expect(drawn.fills.map((f) => f[0])).toEqual([theme.panel2]);
    const noGauge = paint('iv-rank', { plots: { [STUDY_PLOTS['iv-rank'].gauge.key]: { visible: false } } }, null, undefined, 1, rank);
    expect([noGauge.strokes, noGauge.texts.length]).toEqual([0, 6]);
    const off = paint('iv-rank', { plots: Object.fromEntries(Object.values(STUDY_PLOTS['iv-rank']).map((p) => [p.key, { visible: false }])) }, null, undefined, 1, rank);
    expect([off.fills, off.texts, off.boxes]).toEqual([[], [], []]);
    expect(paint('iv-rank', undefined, null).texts).toEqual([]);
  });

  it('paints Spot Exposures as cells by sign in the fills layer, each column’s close outlined', () => {
    const plots = STUDY_PLOTS['spot-exposures'];
    const { areas, paths, fills, texts } = paint('spot-exposures', undefined, chain);
    // Calls at 110, puts at 90: positive above, negative below.
    const sign = (hex: string) => areas.filter((a) => a.color.startsWith(`rgba(${rgb(hex)},`));
    expect(sign(theme.green).length).toBeGreaterThan(0);
    expect(sign(theme.red).length).toBeGreaterThan(0);
    expect(sign(theme.green).length + sign(theme.red).length).toBe(areas.length);
    // The strongest cells are 70% opaque, the weakest no fainter than 4%.
    const alphas = areas.map((a) => Number(/,([\d.]+)\)$/.exec(a.color)![1]));
    expect([Math.max(...alphas), Math.min(...alphas) >= 0.04]).toEqual([0.7, true]);
    expect([fills, texts]).toEqual([[], []]);
    // One outline, of three columns: each a pair of corners per cell.
    expect(paths.map((p) => p.color)).toEqual([theme.amber]);
    expect(paths[0].points).toHaveLength(6);
  });

  it('paints nothing of Spot Exposures in the marks layer, over the candles', () => {
    const spec = optionsStudies([defaultIndicator('spot-exposures')]);
    const prim = new OptionsPrimitive(() => ({ studies: spec, snapshot: chain, times: [0, 100, 200], closes: [90, 100, 110], pointer: null }));
    prim.attached({
      chart: { panes: () => [0], timeScale: () => ({ logicalToCoordinate: (i: number) => i * 10 }) },
      series: { priceToCoordinate: (price: number) => 500 - price, coordinateToPrice: (y: number) => 500 - y },
      requestUpdate: () => undefined,
    } as never);
    const drawn = [0, 1].map((layer) => {
      const calls: string[] = [];
      const ctx = new Proxy({} as Record<string, unknown>, { get: (target, key: string) => target[key] ?? (() => void calls.push(key)) });
      prim.paneViews()[layer].renderer()!.draw({ useMediaCoordinateSpace: (f: (s: unknown) => void) => f({ context: ctx, mediaSize: { width: 400, height: 500 } }) } as never);
      return calls.filter((c) => c === 'rect' || c === 'fill' || c === 'stroke').length;
    });
    expect([drawn[0] > 0, drawn[1]]).toEqual([true, 0]);
  });

  it('applies Spot Exposures’ rows: a sign turned off hides its cells, Spot the outline', () => {
    const plots = STUDY_PLOTS['spot-exposures'];
    const noPositive = paint('spot-exposures', { plots: { [plots.positive.key]: { visible: false } } }, chain);
    expect(noPositive.areas.length).toBeGreaterThan(0);
    expect(noPositive.areas.every((a) => a.color.startsWith(`rgba(${rgb(theme.red)},`))).toBe(true);
    expect(noPositive.paths.map((p) => p.color)).toEqual([theme.amber]);
    const noSpot = paint('spot-exposures', { plots: { [plots.spot.key]: { visible: false }, [plots.negative.key]: { color: '#0000ff' } } }, chain);
    expect(noSpot.paths).toEqual([]);
    expect(noSpot.areas.some((a) => a.color.startsWith('rgba(0,0,255,'))).toBe(true);
    const none = paint('spot-exposures', { plots: Object.fromEntries(Object.values(plots).map((p) => [p.key, { visible: false }])) }, chain);
    expect([none.areas, none.paths]).toEqual([[], []]);
  });

  it('notes Spot Exposures with nothing counted, and draws nothing of it', () => {
    const empty = { ...chain, instruments: [{ ...option('call', 110), openInterest: 0 }] } as unknown as OptionsSnapshot;
    const [study] = optionsStudies([{ ...defaultIndicator('spot-exposures'), id: 'x' }]);
    expect(studyNotes([study], empty).x).toBe('No gamma exposure to draw');
    expect(studyNotes([study], chain).x).toBeUndefined();
    const none = paint('spot-exposures', undefined, empty);
    expect([none.areas, none.paths]).toEqual([[], []]);
  });

  it('paints nothing without figures', () => {
    for (const kind of ['gex-profile', 'expected-move', 'gex-curve', 'greek-exposure', 'options-dashboard', 'odds-cloud', 'strike-breakdown', 'strike-matrix', 'iv-term-structure', 'iv-smile', 'spot-exposures'] as const) {
      const none = paint(kind, undefined, null);
      expect([none.fills, none.areas, none.texts, none.strokes]).toEqual([[], [], [], 0]);
    }
  });
});
