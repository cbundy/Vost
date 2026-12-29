import { describe, expect, it } from 'vitest';
import { topBarOmSlots } from './topBarSlots';

const rows = (w: number) => Object.entries(topBarOmSlots(w).more).filter(([, v]) => v).map(([k]) => k);

describe('topBarOmSlots', () => {
  it('shows everything in the rows down to 1161px, with no More menu', () => {
    for (const w of [1700, 1600, 1440, 1161]) {
      const s = topBarOmSlots(w);
      expect(s.toolbar).toEqual({ provider: true, chartType: true, live: true, replay: true });
      expect(rows(w)).toEqual([]);
      expect(s.showMore).toBe(false);
    }
  });

  it('folds Provider, Live and Replay into More at 1160px', () => {
    const s = topBarOmSlots(1160);
    expect(s.toolbar).toEqual({ provider: false, chartType: true, live: false, replay: false });
    expect(rows(1160)).toEqual(['provider', 'live', 'replay']);
    expect(s.showMore).toBe(true);
    expect(rows(768)).toEqual(['provider', 'live', 'replay']);
  });

  it('adds the version and chart type rows at 600px and below', () => {
    expect(rows(601)).toEqual(['provider', 'live', 'replay']);
    expect(rows(600)).toEqual(['version', 'provider', 'chartType', 'live', 'replay']);
    expect(topBarOmSlots(600).toolbar.chartType).toBe(false);
    expect(rows(390)).toEqual(rows(600));
  });

  it('never has a Range, Undo, GitHub or Help row: the footer holds them at every width', () => {
    for (const w of [360, 390, 600, 768, 1160, 1440, 1600, 1700]) {
      for (const gone of ['range', 'undo', 'github', 'help']) expect(Object.keys(topBarOmSlots(w).more)).not.toContain(gone);
    }
  });

  it('never has an Import CSV row: it is in the profile menu', () => {
    for (const w of [390, 600, 768, 1160, 1440, 1700]) expect(Object.keys(topBarOmSlots(w).more)).not.toContain('import');
  });
});
