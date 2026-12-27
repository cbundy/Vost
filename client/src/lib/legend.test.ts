import { describe, expect, it } from 'vitest';
import { legendAdjustment, legendHtml } from './legend';

const bar = { time: 1700000000, open: 100, high: 120, low: 90, close: 112.34, volume: 1500000 };

describe('legendHtml', () => {
  it('keeps the label exactly and escapes it', () => {
    const h = legendHtml(bar, 'Demo · DEMO · 1d', 'UTC');
    expect(h).toContain('<span class="legend-title">Demo · DEMO · 1d</span>');
    expect(legendHtml(bar, 'Local · <b>x</b>', 'UTC')).toContain('Local · &lt;b&gt;x&lt;/b&gt;');
  });
  it('colours up bars pos and down bars neg', () => {
    expect(legendHtml(bar, 'a', 'UTC')).toContain('legend-ohlc pos');
    expect(legendHtml({ ...bar, close: 90 }, 'a', 'UTC')).toContain('legend-ohlc neg');
  });
  it('shows the change as absolute and percent', () => {
    expect(legendHtml(bar, 'a', 'UTC')).toContain('+12.34 (+12.34%)');
    expect(legendHtml({ ...bar, close: 90 }, 'a', 'UTC')).toContain('-10.00 (-10.00%)');
  });
  it('gives 0% for a zero open', () => {
    expect(legendHtml({ ...bar, open: 0, close: 5 }, 'a', 'UTC')).toContain('(0.00%)');
  });
  it('puts the currency and badge after the title, which stays as it is', () => {
    const h = legendHtml(bar, 'a', 'UTC', { currency: 'EUR', badge: { state: 'delayed', label: 'Delayed 15m', title: 'XETRA\n"15"' } });
    expect(h).toContain('<span class="legend-title">a</span><span class="legend-ccy">EUR</span><span class="legend-badge" data-state="delayed" title="XETRA\n&quot;15&quot;">Delayed 15m</span><span class="legend-ohlc');
  });
  it.each([
    ['live', 'Live'],
    ['realtime', 'Real-time'],
    ['closed', 'Market closed'],
  ] as const)('renders the %s badge', (state, label) => {
    expect(legendHtml(bar, 'a', 'UTC', { currency: null, badge: { state, label, title: 't' } })).toContain(`data-state="${state}" title="t">${label}</span>`);
  });
  it('shows the currency alone when there is no badge, and neither without a market', () => {
    const alone = legendHtml(bar, 'a', 'UTC', { currency: 'USD', badge: null });
    expect(alone).toContain('<span class="legend-ccy">USD</span>');
    expect(alone).not.toContain('legend-badge');
    expect(legendHtml(bar, 'a', 'UTC', null)).not.toMatch(/legend-(ccy|badge)/);
    expect(legendHtml(bar, 'a', 'UTC')).not.toMatch(/legend-(ccy|badge)/);
  });
  it('formats volume compactly and time in the zone', () => {
    const utc = legendHtml(bar, 'a', 'UTC');
    expect(utc).toContain('<b>1.50M</b>');
    expect(utc).toContain('22:13');
    expect(legendHtml(bar, 'a', 'Asia/Tehran')).toContain('01:43');
  });
});

describe('the price adjustment in the title', () => {
  const chart = { providerId: 'cn-hk', symbol: 'SSE:600519', dataLabel: 'China and Hong Kong · SSE:600519 · 1d', activeDatasetId: null };

  it('is named for a China or Hong Kong chart', () => {
    expect(legendHtml(bar, chart.dataLabel, 'UTC', null, legendAdjustment(chart))).toContain('<span class="legend-title adjusted">China and Hong Kong · SSE:600519 · 1d · fwd adj</span>');
    expect(legendAdjustment({ ...chart, symbol: 'SSE:600519:back' })).toBe('back adj');
    expect(legendAdjustment({ ...chart, symbol: '00700:none' })).toBe('unadj');
  });

  it('is left out for other providers, datasets and a chart with no bars', () => {
    expect(legendAdjustment({ ...chart, providerId: 'yahoo' })).toBeNull();
    expect(legendAdjustment({ ...chart, activeDatasetId: 'd1' })).toBeNull();
    expect(legendAdjustment({ ...chart, dataLabel: '' })).toBeNull();
  });
});
