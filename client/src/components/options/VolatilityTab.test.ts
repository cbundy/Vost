import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { defaultIndicator, type IndicatorKind } from '../../lib/indicatorCompute';
import { missingVolatility, VolatilityList } from './VolatilityTab';

type Button = ReactElement<{ onClick: () => void; 'aria-pressed': boolean; children: string }>;

/** The show button of the list as rendered. */
function showButton(indicators: { kind: IndicatorKind }[], onAdd: (kind: IndicatorKind) => void = () => undefined): Button['props'] {
  const root = VolatilityList({ indicators, onAdd }) as ReactElement<{ children: unknown[] }>;
  return (root.props.children.flat() as Button[]).find((el) => el.type === 'button')!.props;
}

const html = renderToStaticMarkup(createElement(VolatilityList, { indicators: [], onAdd: () => undefined }));
const texts = (cls: string): string[] => [...html.matchAll(new RegExp(`class="${cls}"[^>]*>([^<]*)<`, 'g'))].map((m) => m[1]);

describe('Volatility tab', () => {
  it('asks its question above the list', () => {
    expect(html.indexOf('Is volatility cheap or expensive?')).toBeGreaterThan(-1);
    expect(html.indexOf('Is volatility cheap or expensive?')).toBeLessThan(html.indexOf('<ul'));
  });

  it('lists the studies of the video, in its order, each with a description and a thumbnail', () => {
    expect(texts('options-study-name')).toEqual(['IV Term Structure', 'Risk Reversal Skew', 'Implied Volatility', 'DVOL', 'IV Smile', 'Volatility Surface', 'IV Rank']);
    // What the 14:57 still shows of each description before it is cut off (IV Rank's is below the fold).
    const starts = [
      'ATM implied volatility and the 25Δ risk reversal (call mi',
      'Puts (bets on a fall) against calls (bets on a rise), right n',
      'Estimates future volatility of a specific asset based on ',
      'A measure of implied or historical price volatility for a s',
      'Implied-volatility smile across strikes for the nearest ex',
      'What this symbol&#x27;s options cost at each strike (the opti',
      'Are this symbol&#x27;s options cheap ',
    ];
    texts('options-study-desc').forEach((text, i) => expect(text.startsWith(starts[i]), text).toBe(true));
    expect(texts('options-study-desc')).toHaveLength(7);
    expect(html.match(/<svg class="options-thumb"[^>]*><[a-z]/g)).toHaveLength(7);
  });

  it('the + of each of the seven studies adds it, and none reads “Coming soon”', () => {
    const all = html.match(/<button[^>]*>/g)!;
    expect(all).toHaveLength(8);
    expect(all.filter((b) => b.includes('class="options-show"'))).toHaveLength(1);
    const buttons = all.filter((b) => !b.includes('class="options-show"'));
    expect(buttons).toHaveLength(7);
    for (const button of buttons) expect(button).toContain('class="options-add"');
    const enabled = buttons.filter((b) => !b.includes('disabled=""'));
    expect(enabled.map((b) => /title="([^"]*)"/.exec(b)![1])).toEqual(['Add IV Term Structure to the chart', 'Add Risk Reversal Skew to the chart', 'Add Implied Volatility to the chart', 'Add DVOL to the chart', 'Add IV Smile to the chart', 'Add Volatility Surface to the chart', 'Add IV Rank to the chart']);
    expect(buttons.filter((b) => b.includes('disabled=""') && b.includes('title="Coming soon"'))).toHaveLength(0);
  });

  it('“Show volatility on chart” twice leaves exactly one of each study', () => {
    const indicators = [defaultIndicator('sma')];
    const press = () => showButton(indicators, (kind) => indicators.push(defaultIndicator(kind))).onClick();
    press();
    press();
    expect(indicators.map((i) => i.kind)).toEqual(['sma', 'implied-volatility', 'iv-rank']);
  });

  it('adds only the missing one, and reads as on when both are there', () => {
    expect(missingVolatility([])).toEqual(['implied-volatility', 'iv-rank']);
    expect(missingVolatility([{ kind: 'implied-volatility' }])).toEqual(['iv-rank']);
    expect(missingVolatility([{ kind: 'iv-rank' }, { kind: 'implied-volatility' }])).toEqual([]);
    const onAdd = vi.fn();
    const off = showButton([{ kind: 'iv-rank' }], onAdd);
    expect([off['aria-pressed'], off.children]).toEqual([false, 'Show volatility on chart']);
    off.onClick();
    expect(onAdd.mock.calls).toEqual([['implied-volatility']]);
    const on = showButton([{ kind: 'implied-volatility' }, { kind: 'iv-rank' }]);
    expect([on['aria-pressed'], on.children]).toEqual([true, 'Volatility on chart']);
  });

  it('the button and its caption sit between the question and the list', () => {
    const at = ['Is volatility cheap or expensive?', 'class="options-show"', 'Implied Volatility and IV Rank · 2 studies', '<ul'].map((part) => html.indexOf(part));
    expect(at).not.toContain(-1);
    expect(at).toEqual([...at].sort((a, b) => a - b));
  });
});
