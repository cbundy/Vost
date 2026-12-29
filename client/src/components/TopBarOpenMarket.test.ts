import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { afterEachCleanup, chartOf, stubStorage, track } from '../state/stateTestKit';
import { IndicatorsButton } from './TopBarOpenMarket';

const render = (count: number, compact: boolean) => renderToStaticMarkup(createElement(IndicatorsButton, { count, compact, onOpen: () => undefined }));

afterEach(afterEachCleanup);

describe('Indicators button', () => {
  it.each([false, true])('keeps its accessible name and says the count in its tooltip (compact: %s)', (compact) => {
    for (const count of [0, 1, 2]) {
      expect(render(count, compact)).toContain('aria-label="Indicators"');
      expect(render(count, compact)).toContain(`title="Indicators - ${count} on this chart"`);
    }
  });

  it('shows the count after the label, or as a badge when icon-only', () => {
    expect(render(2, false)).toContain('<span class="btn-label">Indicators</span><span class="tb-count">2</span>');
    expect(render(12, true)).toContain('<span class="badge">12</span>');
    expect(render(12, true)).not.toContain('btn-label');
  });

  it('shows no count on a chart with no studies', () => {
    for (const compact of [false, true]) expect(render(0, compact)).not.toMatch(/tb-count|badge/);
  });

  it('counts every study the chart holds, with no limit', async () => {
    vi.resetModules();
    stubStorage();
    const { useStore } = await import('../state/store');
    track(useStore);
    const chart = chartOf(useStore);
    const count = () => chart.getState().indicators.length;
    const before = count();
    const added = [chart.getState().addIndicator('gex-profile'), chart.getState().addIndicator('expected-move')];
    expect(count()).toBe(before + 2);
    for (let i = 0; i < 10; i++) chart.getState().addIndicator('sma');
    expect(count()).toBe(before + 12);
    chart.getState().removeIndicators(added);
    expect(count()).toBe(before + 10);
  });
});
