import { describe, expect, it } from 'vitest';
import { topBarOmSlots } from './topBarSlots';

const rows = (w: number) => Object.entries(topBarOmSlots(w).more).filter(([, v]) => v).map(([k]) => k);

const WIDTHS = [360, 390, 600, 601, 768, 1160, 1161, 1440, 1600, 1700];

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

  it('in OpenMarket never has a Range, Undo, GitHub or Help row: the footer holds them at every width', () => {
    for (const w of WIDTHS) {
      for (const gone of ['range', 'undo', 'github', 'help']) {
        expect(Object.keys(topBarOmSlots(w).more)).not.toContain(gone);
        expect(Object.keys(topBarOmSlots(w).toolbar)).not.toContain(gone);
      }
      expect(topBarOmSlots(w, 'openmarket')).toStrictEqual(topBarOmSlots(w));
    }
  });

  it('in Flat keeps Undo and Range on the toolbar row above 600px', () => {
    for (const w of WIDTHS.filter((w) => w > 600)) {
      const s = topBarOmSlots(w, 'flat');
      expect(s.toolbar).toEqual({ ...topBarOmSlots(w).toolbar, undo: true, range: true });
      expect(s.more).toEqual({ ...topBarOmSlots(w).more, undo: false, range: false });
      expect(s.showMore).toBe(topBarOmSlots(w).showMore);
    }
  });

  it('in Flat folds Undo and Range into More at 600px and below', () => {
    for (const w of WIDTHS.filter((w) => w <= 600)) {
      const s = topBarOmSlots(w, 'flat');
      expect(s.toolbar).toEqual({ ...topBarOmSlots(w).toolbar, undo: false, range: false });
      expect(Object.entries(s.more).filter(([, v]) => v).map(([k]) => k)).toEqual(['version', 'provider', 'chartType', 'live', 'replay', 'undo', 'range']);
      expect(s.showMore).toBe(true);
    }
  });

  it('never has an Import CSV row: it is in the profile menu', () => {
    for (const w of [390, 600, 768, 1160, 1440, 1700]) expect(Object.keys(topBarOmSlots(w).more)).not.toContain('import');
  });
});
