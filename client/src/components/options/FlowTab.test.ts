import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { FlowContract, FlowFigures, OptionInstrument, OptionsFlow } from '../../../../shared/options.ts';
import { topContracts, type TopView } from '../../../../shared/optionsFlow.ts';
import { downColor, upColor } from '../../lib/theme';
import { PremiumBar, ShowFlow, TopList, emptyText, isBearish, missingFlow, premiumTotals, valueText } from './FlowTab';
import type { IndicatorKind } from '../../lib/indicatorCompute';
import { tabTarget } from './tabKeys';

const NOW = Date.UTC(2026, 11, 27, 9);
const DEC = Date.UTC(2026, 11, 28, 8);
const JAN = Date.UTC(2027, 0, 1, 8);

const figures = (part: Partial<FlowFigures> = {}): FlowFigures => ({ volume: 0, premium: 0, bullish: 0, bearish: 0, sweeps: 0, sweepPremium: 0, ...part });
const contract = (instrument: string, strike: number, expiry: number, all: Partial<FlowFigures>, singleLeg: Partial<FlowFigures>): FlowContract => ({
  instrument,
  strike,
  expiry,
  type: instrument.endsWith('C') ? 'call' : 'put',
  all: figures(all),
  singleLeg: figures(singleLeg),
});

// A trades more in all, B more outside combos; A is net bearish over all trades and bullish over single legs.
const A = contract(
  'A-C',
  54000,
  JAN,
  { volume: 1234, premium: 100_000, bullish: 40_000, bearish: 60_000, sweeps: 2, sweepPremium: 9_000 },
  { volume: 1, premium: 1_000, bullish: 1_000 },
);
const B = contract(
  'B-P',
  50000,
  DEC,
  { volume: 12.5, premium: 50_000, bullish: 45_000, bearish: 5_000, sweeps: 1, sweepPremium: 4_000 },
  { volume: 12, premium: 40_000, bullish: 35_000, bearish: 5_000, sweeps: 1, sweepPremium: 4_000 },
);
const FLOW: OptionsFlow = { from: NOW - 86_400_000, to: NOW, complete: true, contracts: [A, B], minutes: [], strikeMinutes: [] };
const EMPTY: OptionsFlow = { ...FLOW, contracts: [] };

const instrument = (name: string, strike: number, expiry: number, openInterest: number): OptionInstrument => ({ name, strike, expiry, openInterest, type: name.endsWith('C') ? 'call' : 'put' }) as OptionInstrument;
const INSTRUMENTS = [instrument('A-C', 54000, JAN, 500), instrument('B-P', 50000, DEC, 5)];

const bar = (flow: OptionsFlow) => renderToStaticMarkup(createElement(PremiumBar, { flow }));
const text = (html: string) => html.replace(/<[^>]+>/g, '');

type Button = ReactElement<{ onClick: () => void; 'aria-label': string; children?: unknown }>;

function list(view: TopView, singleLeg = false, flow = FLOW, instruments = INSTRUMENTS, onOpen: (expiry: number) => void = () => undefined) {
  const element = TopList({ rows: topContracts(flow, instruments, view, singleLeg), flow, choice: { view, singleLeg }, now: NOW, onOpen });
  const buttons: Button[] = [];
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) return node.forEach(walk);
    const el = node as Button | null;
    if (!el || typeof el !== 'object' || !el.props) return;
    if (el.type === 'button') buttons.push(el);
    walk(el.props.children);
  };
  walk(element);
  const html = renderToStaticMarkup(element);
  const values = [...html.matchAll(/class="options-flow-value"( style="color:([^"]+)")?>([^<]*)</g)].map((m) => [m[3], m[2] ?? null]);
  return { buttons, html, values, labels: buttons.map((b) => b.props['aria-label']) };
}

describe('Flow tab premium bar', () => {
  it('totals every trade by direction and splits the bar by the bullish share', () => {
    expect(premiumTotals(FLOW)).toEqual({ bullish: 85_000, bearish: 65_000, share: 85 / 150 });
    const html = bar(FLOW);
    expect(text(html)).toBe('+$85.0K bullish+$65.0K bearish');
    expect(html).toContain(`flex-grow:${85 / 150};background:${upColor()}`);
    expect(html).toContain(`background:${downColor()}`);
  });

  it('with no trades is one grey bar and says so', () => {
    expect(premiumTotals(EMPTY).share).toBeNull();
    const html = bar(EMPTY);
    expect(html).toContain('options-flow-bar-none');
    expect(html).not.toContain('background:');
    expect(text(html)).toBe('No option trades in the last 24 hours.');
  });

  it('notes a window that is still filling, and only then', () => {
    expect(text(bar({ ...FLOW, complete: false }))).toContain('The 24 hour window is still filling.');
    expect(bar(FLOW)).not.toContain('still filling');
  });
});

describe('Flow tab Top contracts', () => {
  it('writes each view its own way', () => {
    expect([valueText('volume', 12.5), valueText('volume', 1234), valueText('volume', 144), valueText('oi', 1000.4)]).toEqual(['12.5', '1,234', '144', '1,000']);
    expect([valueText('premium', 100_000), valueText('sweeps', 9_000), valueText('unusual', 2.4)]).toEqual(['+$100.0K', '+$9.0K', '2.4x']);
  });

  it('ranks the rows with strike, side and expiry', () => {
    const { html, labels } = list('volume');
    expect(labels).toEqual(['54,000 call, Jan 1, 2027, 1,234', '50,000 put, Dec 28, 12.5']);
    expect(text(html)).toBe('154,000 CJan 1, 20271,234›250,000 PDec 2812.5›');
  });

  it('colours a net bearish contract down, a bullish one and every OI value plain', () => {
    expect(list('volume').values).toEqual([['1,234', downColor()], ['12.5', null]]);
    expect(list('oi').values).toEqual([['500', null], ['5', null]]);
    expect([isBearish(A, false), isBearish(A, true), isBearish(B, false), isBearish(undefined, false)]).toEqual([true, false, false, false]);
    expect(isBearish(contract('C-C', 1, DEC, { bullish: 5, bearish: 5 }, {}), false)).toBe(false);
  });

  it('Single leg changes every view but OI', () => {
    expect(list('volume', true).values).toEqual([['12', null], ['1', null]]);
    expect(list('premium').values).toEqual([['+$100.0K', downColor()], ['+$50.0K', null]]);
    expect(list('premium', true).values).toEqual([['+$40.0K', null], ['+$1.0K', null]]);
    // Volume over open interest: A 1,234 / 500 and B 12.5 / 5 overall; B's 12 / 5 alone once combos are out.
    expect(list('unusual').values).toEqual([['2.5x', null], ['2.5x', downColor()]]);
    expect(list('unusual', true).values).toEqual([['2.4x', null]]);
    expect(list('sweeps').values).toEqual([['+$9.0K', downColor()], ['+$4.0K', null]]);
    expect(list('sweeps', true).values).toEqual([['+$4.0K', null]]);
    expect(list('oi', true).values).toEqual(list('oi').values);
  });

  it('says why a view is empty', () => {
    const empty = (view: TopView) => text(list(view, false, EMPTY, []).html);
    expect((['volume', 'premium', 'oi', 'unusual', 'sweeps'] as const).map(empty)).toEqual([
      'No contracts traded in the last 24 hours.',
      'No contracts traded in the last 24 hours.',
      '-',
      'No unusual contracts in the last 24 hours.',
      'No sweeps in the last 24 hours.',
    ]);
    expect(emptyText('sweeps')).toBe('No sweeps in the last 24 hours.');
  });

  it('a row opens its expiry', () => {
    const onOpen = vi.fn();
    list('volume', false, FLOW, INSTRUMENTS, onOpen).buttons.forEach((b) => b.props.onClick());
    expect(onOpen.mock.calls).toEqual([[JAN], [DEC]]);
  });
});

describe('Show flow on chart', () => {
  const on = (kinds: IndicatorKind[]) => kinds.map((kind) => ({ kind }));
  const press = (indicators: Array<{ kind: IndicatorKind }>) => {
    const tree = ShowFlow({ indicators, onAdd: (kind) => void indicators.push({ kind }) }) as ReactElement<{ children: ReactElement<{ onClick: () => void }>[] }>;
    tree.props.children[0].props.onClick();
  };
  const markup = (kinds: IndicatorKind[]) => renderToStaticMarkup(createElement(ShowFlow, { indicators: on(kinds), onAdd: () => undefined }));

  it('adds only the flow studies the chart lacks, and pressed twice leaves one of each', () => {
    expect(missingFlow(on(['sma']))).toEqual(['flow-by-strike', 'net-flow']);
    expect(missingFlow(on(['net-flow']))).toEqual(['flow-by-strike']);
    const chart = on(['net-flow']);
    press(chart);
    press(chart);
    expect(chart.map((i) => i.kind)).toEqual(['net-flow', 'flow-by-strike']);
  });

  it('reads and is pressed by whether both are there, its caption counting studies', () => {
    expect(markup(['net-flow'])).toContain('aria-pressed="false">Show flow on chart<');
    expect(markup(['net-flow', 'flow-by-strike'])).toContain('aria-pressed="true">Flow on chart<');
    expect(text(markup([]))).toContain('Flow by Strike and Net Flow · 2 studies');
    expect(markup([])).not.toMatch(/slot/i);
  });
});

describe('tabTarget', () => {
  it('wraps with the arrows, jumps with Home and End and ignores other keys', () => {
    expect([tabTarget('ArrowRight', 4, 5), tabTarget('ArrowLeft', 0, 5), tabTarget('Home', 3, 5), tabTarget('End', 1, 5), tabTarget('Enter', 1, 5)]).toEqual([0, 4, 0, 4, undefined]);
  });
});
