import { describe, expect, it } from 'vitest';
import type { FlowContract, OptionsFlow, OptionsSnapshot } from '../../../../shared/options.ts';
import { defaultIndicator } from '../../lib/indicatorCompute';
import type { OptionsStudySpec } from '../../lib/optionsStudies';
import { downColor, upColor } from '../../lib/theme';
import { AWAITING_FLOW, flowBars, flowRows } from './flowByStrike';
import { GEX_BAR_SHARE } from './gexProfile';
import { PAINTERS, studyNotes, type PaintArgs } from './studyPainters';

const contract = (strike: number, type: 'call' | 'put', expiry: number, bullish: number, bearish: number) =>
  ({ instrument: `${expiry}-${strike}-${type}`, strike, type, expiry, all: { bullish, bearish }, singleLeg: { bullish: 0, bearish: 0 } }) as FlowContract;
const flow = (contracts: FlowContract[]): OptionsFlow => ({ from: 0, to: 1, complete: true, contracts, minutes: [], strikeMinutes: [] });

// 100: two expiries, a call and a put: (50 - 10) + (5 - 15) + (0 - 90) = -60 thousand. 110: +30 thousand. 90: balanced.
const FLOW = flow([
  contract(110, 'call', 1, 30_000, 0),
  contract(100, 'call', 1, 50_000, 10_000),
  contract(100, 'put', 1, 5_000, 15_000),
  contract(100, 'call', 2, 0, 90_000),
  contract(90, 'call', 1, 0.3, 0.1),
  contract(90, 'put', 1, 0, 0.2),
]);
const priceToY = (price: number) => 1000 - price * 5;

describe('Flow by Strike', () => {
  it('nets each strike over every contract of it', () => {
    expect(flowRows(FLOW)).toEqual([
      { strike: 90, net: 0 },
      { strike: 100, net: -60_000 },
      { strike: 110, net: 30_000 },
    ]);
  });

  it('draws a bar per netted strike, as long as its share of the largest, coloured by sign, from the chosen side', () => {
    const cap = 800 * GEX_BAR_SHARE;
    const right = flowBars(FLOW, 800, priceToY, 'right');
    expect(right.map((b) => [b.strike, b.y, b.width, b.x, b.row, b.top])).toEqual([
      [100, 500, cap, 800 - cap, 'bearish', true],
      [110, 450, cap / 2, 800 - cap / 2, 'bullish', false],
    ]);
    expect(flowBars(FLOW, 800, priceToY, 'left').map((b) => [b.x, b.width])).toEqual([[0, cap], [0, cap / 2]]);
    expect(right[0].label).toBe('-$60.0K');
    expect(flowBars(flow([]), 800, priceToY, 'right')).toEqual([]);
  });

  const paint = (patch: Partial<OptionsStudySpec>, side = 0) => {
    const calls: Array<[string, ...unknown[]]> = [];
    const ctx = {
      fillStyle: '',
      textAlign: '',
      fillRect: (...args: number[]) => calls.push(['rect', ...args, ctx.fillStyle]),
      strokeText: () => undefined,
      fillText: (value: string, x: number) => calls.push(['text', value, x, ctx.textAlign, ctx.fillStyle]),
    };
    const spec = { ...defaultIndicator('flow-by-strike'), params: { side }, ...patch } as OptionsStudySpec;
    PAINTERS['flow-by-strike'].marks!({ ctx: ctx as unknown as CanvasRenderingContext2D, width: 800, height: 600, spec, snapshot: { flow: FLOW } as OptionsSnapshot, times: [], closes: [], yToPrice: () => null, priceToY, timeToX: () => null, logo: false, pointer: null } as PaintArgs);
    return calls;
  };

  it('labels the largest bar towards the middle of the chart on either side', () => {
    expect(paint({}).find((c) => c[0] === 'text')).toEqual(['text', '-$60.0K', 596, 'right', downColor()]);
    expect(paint({}, 1).find((c) => c[0] === 'text')).toEqual(['text', '-$60.0K', 204, 'left', downColor()]);
    expect(paint({}, 1).filter((c) => c[0] === 'rect').map((c) => c[1])).toEqual([0, 0]);
  });

  it('draws nothing of a plot turned off in Style', () => {
    const rects = (calls: ReturnType<typeof paint>) => calls.filter((c) => c[0] === 'rect');
    expect(rects(paint({}))).toHaveLength(2);
    const calls = paint({ style: { plots: { 'flow-by-strike_Bearish': { visible: false } } } });
    expect(rects(calls)).toHaveLength(1);
    expect(String(rects(calls)[0].at(-1))).not.toBe('');
    expect(calls.some((c) => c[0] === 'text')).toBe(false);
    expect(upColor()).not.toBe(downColor());
  });

  it('notes a flow with no contracts', () => {
    const spec = defaultIndicator('flow-by-strike') as OptionsStudySpec;
    expect(studyNotes([spec], { flow: flow([]) } as OptionsSnapshot)).toEqual({ [spec.id]: AWAITING_FLOW });
    expect(studyNotes([spec], { flow: FLOW } as OptionsSnapshot)).toEqual({});
  });
});
