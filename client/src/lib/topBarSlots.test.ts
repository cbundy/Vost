import { describe, expect, it } from 'vitest';
import { topBarOmSlots, UNDO_IN_MORE_MAX } from './topBarSlots';

const rows = (w: number) => Object.entries(topBarOmSlots(w).more).filter(([, v]) => v).map(([k]) => k);

describe('topBarOmSlots', () => {
  it('shows everything in the rows at 1700px, with no More menu', () => {
    const s = topBarOmSlots(1700);
    expect(s.toolbar).toEqual({ provider: true, live: true, replay: true });
    expect(s.footerBound).toEqual({ undo: true, github: true, help: true });
    expect(rows(1700)).toEqual([]);
    expect(s.showMore).toBe(false);
  });

  it('folds GitHub into More at 1600px and below', () => {
    const s = topBarOmSlots(1600);
    expect(s.footerBound).toEqual({ undo: true, github: false, help: true });
    expect(s.toolbar).toEqual({ provider: true, live: true, replay: true });
    expect(rows(1600)).toEqual(['github']);
    expect(s.showMore).toBe(true);
    expect(rows(1440)).toEqual(['github']);
  });

  it('folds Provider, Live, Replay and the Range row into More at 1160px', () => {
    expect(topBarOmSlots(1161).toolbar.provider).toBe(true);
    const s = topBarOmSlots(1160);
    expect(s.toolbar).toEqual({ provider: false, live: false, replay: false });
    expect(rows(1160)).toEqual(['provider', 'range', 'live', 'replay', 'github']);
  });

  it('folds Undo and Redo into More at 768px', () => {
    expect(UNDO_IN_MORE_MAX).toBe(768);
    expect(topBarOmSlots(769).footerBound.undo).toBe(true);
    expect(topBarOmSlots(768).footerBound.undo).toBe(false);
    expect(rows(768)).toEqual(['provider', 'range', 'live', 'replay', 'undo', 'github']);
  });

  it('folds Help and adds the version row at 600px and below', () => {
    expect(topBarOmSlots(601).footerBound.help).toBe(true);
    expect(topBarOmSlots(600).footerBound).toEqual({ undo: false, github: false, help: false });
    expect(rows(600)).toEqual(['version', 'provider', 'range', 'live', 'replay', 'undo', 'github', 'help']);
    expect(rows(390)).toEqual(rows(600));
  });

  it('never has an Import CSV row: it is in the profile menu', () => {
    for (const w of [390, 600, 768, 1160, 1440, 1700]) expect(Object.keys(topBarOmSlots(w).more)).not.toContain('import');
  });
});
