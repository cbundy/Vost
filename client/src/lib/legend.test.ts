import { describe, expect, it } from 'vitest';
import { FakeElement } from './fakeDom';
import { legendAdjustment, legendHtml, writeLegend } from './legend';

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

const CHIP = '<button type="button" class="legend-interval" aria-haspopup="dialog" title="Change interval">1h</button>';

describe('the interval chip', () => {
  it('wraps the interval at the end of the title, whose text stays the same', () => {
    const el = new FakeElement('div');
    el.innerHTML = legendHtml(bar, 'Demo · DEMO · 1h', 'UTC', null, null, '1h');
    expect(el.innerHTML).toContain(`<span class="legend-title">Demo · DEMO · ${CHIP}</span>`);
    expect(el.querySelector('.legend-title')!.textContent).toBe('Demo · DEMO · 1h');
  });

  it('comes before the price adjustment', () => {
    expect(legendHtml(bar, 'China · SSE:600519 · 1h', 'UTC', null, 'fwd adj', '1h')).toContain(`<span class="legend-title adjusted">China · SSE:600519 · ${CHIP} · fwd adj</span>`);
  });

  it('is left out when the title does not end with the interval', () => {
    expect(legendHtml(bar, 'My file', 'UTC', null, null, '1h')).not.toContain('legend-interval');
    expect(legendHtml(bar, 'Demo · DEMO · 1d', 'UTC', null, null, '1h')).not.toContain('legend-interval');
  });
});

describe('writeLegend', () => {
  const market = { currency: 'EUR', badge: { state: 'delayed' as const, label: 'Delayed', title: 't' } };
  const html = (close: number, over: Partial<{ interval: string; market: typeof market | null; adjustment: string }> = {}) => {
    const { interval = '1h', market: m = market, adjustment = null } = over as { interval?: string; market?: typeof market | null; adjustment?: string | null };
    return legendHtml({ ...bar, close }, `Demo · DEMO · ${interval}`, 'UTC', m, adjustment, interval);
  };
  const open = (first: string) => {
    const el = new FakeElement('div');
    const write = (h: string) => writeLegend(el as unknown as HTMLElement, h);
    write(first);
    return { el, write, chip: el.querySelector('.legend-interval')!, badge: el.querySelector('.legend-badge') };
  };

  it('keeps the chip and badge nodes in the page when only the price changes', () => {
    const { el, write, chip, badge } = open(html(110));
    write(html(95));
    expect(el.innerHTML).toBe(html(95));
    expect(el.querySelector('.legend-interval')).toBe(chip);
    expect(el.querySelector('.legend-badge')).toBe(badge);
    expect([chip.detached, chip.parentElement!.detached, badge!.detached]).toEqual([false, false, false]);
  });

  it('keeps the chip without a market, and as the rest of the title changes', () => {
    const { el, write, chip } = open(html(110, { market: null }));
    write(html(95, { market: null }));
    write(html(95));
    write(html(95, { adjustment: 'fwd adj' }));
    expect(el.innerHTML).toBe(html(95, { adjustment: 'fwd adj' }));
    expect(el.querySelector('.legend-interval')).toBe(chip);
    expect(chip.detached).toBe(false);
  });

  it('writes a new chip for another interval', () => {
    const { el, write, chip, badge } = open(html(110));
    write(html(110, { interval: '4h' }));
    expect(el.innerHTML).toBe(html(110, { interval: '4h' }));
    expect(el.querySelector('.legend-interval')).not.toBe(chip);
    expect(el.querySelector('.legend-badge')).toBe(badge);
  });
});
