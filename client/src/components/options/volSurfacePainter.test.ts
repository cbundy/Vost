import { describe, expect, it, vi } from 'vitest';
import type { MouseEventParams, Time } from 'lightweight-charts';
import type { OptionsSnapshot } from '../../../../shared/options.ts';
import { defaultIndicator } from '../../lib/indicatorCompute';
import { optionsStudies, STUDY_PLOTS } from '../../lib/optionsStudies';
import type { IndicatorStyle } from '../../lib/plotStyle';
import { theme } from '../../lib/theme';
import { OptionsPrimitive, type OptionsDrawing } from './optionsPrimitive';
import { NO_IMPLIED_VOLATILITY, studyNotes } from './studyPainters';
import { followPointer } from './useOptionsStudies';

const asOf = Date.UTC(2026, 0, 2, 8);
const option = (strike: number, day: number, markIv: number | null) => ({ type: 'call', strike, expiry: Date.UTC(2026, 0, day, 8), markIv, forward: 100, delta: null });
const snapshot = { asOf, instruments: [option(110, 9, 0.5), option(130, 9, 0.6), option(110, 30, 0.55)] } as unknown as OptionsSnapshot;
const plots = STUDY_PLOTS['volatility-surface'];
const ends: IndicatorStyle = { plots: { [plots.low.key]: { color: '#000000', opacity: 20 }, [plots.high.key]: { color: '#ffffff' } } };

function paint(pointer: OptionsDrawing['pointer'] = null, style: IndicatorStyle = ends, held: OptionsSnapshot | null = snapshot) {
  const drawing: OptionsDrawing = { studies: optionsStudies([{ ...defaultIndicator('volatility-surface'), style }]), snapshot: held, times: [], closes: [], pointer };
  const prim = new OptionsPrimitive(() => drawing);
  prim.attached({ chart: { panes: () => [{}] }, series: { priceToCoordinate: (price: number) => 500 - price }, requestUpdate: () => undefined } as never);
  const fills: [string, ...number[]][] = [];
  const written: Array<[string, number, number]> = [];
  const ctx = {
    fillStyle: '',
    save: () => undefined,
    restore: () => undefined,
    fillRect(...box: number[]) {
      fills.push([this.fillStyle, ...box]);
    },
    fillText: (text: string, x: number, y: number) => void written.push([text, x, y]),
    strokeText: () => undefined,
  };
  const target = { useMediaCoordinateSpace: (f: (s: unknown) => void) => f({ context: ctx, mediaSize: { width: 400, height: 500 } }) };
  for (const view of prim.paneViews()) view.renderer()!.draw(target as never);
  return { fills, written };
}

const headers: Array<[string, number, number]> = [
  ['Jan 9', 334, 56],
  ['Jan 30', 378, 56],
];

describe('Volatility Surface painter', () => {
  it('fills each cell at its strike and column, coloured from Low to High, under the expiry dates', () => {
    const { fills, written } = paint();
    expect(fills).toEqual([
      ['rgba(0,0,0,0.2)', 313, 383, 43, 14],
      ['rgba(128,128,128,0.6)', 357, 383, 43, 14],
      ['rgba(255,255,255,1)', 313, 363, 43, 14],
    ]);
    expect(written).toEqual(headers);
  });

  it('writes the readout of the cell under the crosshair left of the board, and none off it', () => {
    expect(paint({ x: 370, y: 390 }).written).toEqual([...headers, ['Jan 30 · 110 · 55.0%', 308, 390]]);
    // The empty cell and left of the board.
    expect(paint({ x: 370, y: 370 }).written).toEqual(headers);
    expect(paint({ x: 100, y: 390 }).written).toEqual(headers);
  });

  it('draws nothing with Low or High turned off', () => {
    for (const plot of [plots.low, plots.high]) {
      const off = paint({ x: 370, y: 390 }, { plots: { [plot.key]: { visible: false } } });
      expect([off.fills, off.written]).toEqual([[], []]);
    }
  });

  it('notes a surface without any IV, and paints nothing of it or without a snapshot', () => {
    const empty = { asOf, instruments: [option(110, 9, null)] } as unknown as OptionsSnapshot;
    const [study] = optionsStudies([{ ...defaultIndicator('volatility-surface'), id: 'v' }]);
    expect(studyNotes([study], empty).v).toBe(NO_IMPLIED_VOLATILITY);
    expect(studyNotes([study], snapshot).v).toBeUndefined();
    for (const held of [empty, null]) {
      const none = paint(null, ends, held);
      expect([none.fills, none.written]).toEqual([[], []]);
    }
  });

  it('defaults to a blue Low and an amber High', () => {
    expect([plots.low.color(), plots.high.color()]).toEqual(['#3b82f6', theme.amber]);
  });
});

describe('followPointer', () => {
  it('reports the price pane’s point when it changes, null off that pane, until unsubscribed', () => {
    let handler: ((param: MouseEventParams<Time>) => void) | null = null;
    const chart = {
      subscribeCrosshairMove: (h: (param: MouseEventParams<Time>) => void) => void (handler = h),
      unsubscribeCrosshairMove: (h: (param: MouseEventParams<Time>) => void) => {
        if (h === handler) handler = null;
      },
    };
    const onPoint = vi.fn();
    const unfollow = followPointer(chart, onPoint);
    const move = (param: object) => handler!(param as MouseEventParams<Time>);
    move({ point: { x: 5, y: 6 }, paneIndex: 0 });
    move({ point: { x: 5, y: 6 }, paneIndex: 0 });
    move({ point: { x: 5, y: 6 }, paneIndex: 1 });
    move({});
    move({ point: { x: 7, y: 8 } });
    move({});
    expect(onPoint.mock.calls).toEqual([[{ x: 5, y: 6 }], [null], [{ x: 7, y: 8 }], [null]]);
    unfollow();
    expect(handler).toBeNull();
  });
});
