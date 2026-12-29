import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { VolatilityList } from './VolatilityTab';

const html = renderToStaticMarkup(createElement(VolatilityList, { onAdd: () => undefined }));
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

  it('the + of each of the seven studies adds it, none reads “Coming soon”, and there is no show button', () => {
    const buttons = html.match(/<button[^>]*>/g)!;
    expect(buttons).toHaveLength(7);
    for (const button of buttons) expect(button).toContain('class="options-add"');
    const enabled = buttons.filter((b) => !b.includes('disabled=""'));
    expect(enabled.map((b) => /title="([^"]*)"/.exec(b)![1])).toEqual(['Add IV Term Structure to the chart', 'Add Risk Reversal Skew to the chart', 'Add Implied Volatility to the chart', 'Add DVOL to the chart', 'Add IV Smile to the chart', 'Add Volatility Surface to the chart', 'Add IV Rank to the chart']);
    expect(buttons.filter((b) => b.includes('disabled=""') && b.includes('title="Coming soon"'))).toHaveLength(0);
  });
});
