import { afterEach, describe, expect, it, vi } from 'vitest';
import { afterEachCleanup, chartOf, stubStorage, track } from './stateTestKit';

afterEach(afterEachCleanup);

describe('drawing tool request', () => {
  it('is set by requestTool, new each time, and cleared', async () => {
    vi.resetModules();
    stubStorage();
    const { useStore } = await import('./store');
    track(useStore);
    const chart = chartOf(useStore);
    expect(chart.getState().toolRequest).toBeNull();
    chart.getState().requestTool('trendLine');
    const first = chart.getState().toolRequest!;
    expect(first.key).toBe('trendLine');
    chart.getState().requestTool('trendLine');
    expect(chart.getState().toolRequest!.id).not.toBe(first.id);
    chart.getState().clearToolRequest();
    expect(chart.getState().toolRequest).toBeNull();
  });
});
