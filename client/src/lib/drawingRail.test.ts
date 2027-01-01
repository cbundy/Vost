import { describe, expect, it } from 'vitest';
import { TOOLS } from '../components/chart/tools';
import {
  CURSOR,
  ERASER,
  GROUP_LABELS,
  GROUP_ORDER,
  MEASURE_ENTRY,
  allEntries,
  clampBarPos,
  entryPressed,
  flyoutStep,
  groupEntry,
  groupPressed,
  railGroups,
  sanitizeBarPos,
  sanitizeCursorKind,
  sanitizeFavorites,
  sanitizeLastTool,
  sanitizeRecentTools,
  toolSearchSections,
  withRecentTool,
} from './drawingRail';

describe('railGroups', () => {
  const groups = railGroups();

  /* The families as the design lists them: reference rows first, then the tools only Vost has. */
  const FAMILIES: [string, string, [string, string[]][]][] = [
    ['cursor', 'Cursor', [['', ['cursor.cross', 'cursor.arrow', 'cursor.dot', 'eraser']]]],
    ['lines', 'Lines', [
      ['Lines', ['trendLine', 'ray', 'extendedLine', 'horizontalLine', 'horizontalRay', 'verticalLine', 'crossLine', 'infoLine', 'trendAngle']],
      ['Channels', ['parallelChannel', 'regressionTrend', 'flatTopBottom', 'disjointChannel']],
      ['Pitchforks', ['pitchfork', 'schiffPitchfork', 'modifiedSchiffPitchfork', 'insidePitchfork']],
    ]],
    ['fib-gann', 'Fibonacci and Gann', [
      ['Fibonacci', ['fibRetracement', 'fibExtension', 'fibChannel', 'fibTimeZone', 'fibSpeedFan', 'fibTrendTime', 'fibCircles', 'fibSpiral', 'fibSpeedArcs', 'fibWedge', 'pitchfan']],
      ['Gann', ['gannBox', 'gannSquareFixed', 'gannSquare', 'gannFan']],
    ]],
    ['patterns', 'Patterns', [
      ['Chart patterns', ['xabcdPattern', 'cypherPattern', 'headAndShoulders', 'abcdPattern', 'trianglePattern', 'threeDrives']],
      ['Elliott waves', ['elliottImpulse', 'elliottCorrection', 'elliottTriangle', 'elliottDoubleCombo', 'elliottTripleCombo']],
      ['Cycles', ['cyclicLines', 'timeCycles', 'sineLine']],
    ]],
    ['forecasting', 'Forecasting', [
      ['Forecasting', ['longPosition', 'shortPosition', 'forecast', 'ghostFeed', 'barsPattern', 'sector', 'projection']],
      ['Volume-based', ['anchoredVwap', 'fixedRangeVolumeProfile', 'anchoredVolumeProfile']],
      ['Ranges', ['priceRange', 'dateRange', 'datePriceRange']],
    ]],
    ['brush', 'Brush', [['', ['brush', 'highlighter', 'path']]]],
    ['shapes', 'Shapes', [
      ['Shapes', ['rectangle', 'rotatedRectangle', 'ellipse', 'circle', 'triangle']],
      ['Curves', ['polyline', 'arc', 'curve', 'doubleCurve']],
    ]],
    ['arrows', 'Arrows', [
      ['Arrows', ['arrowMarker', 'arrow', 'arrowMarkLeft', 'arrowMarkRight', 'arrowMarkUp', 'arrowMarkDown', 'flagMark']],
      ['Stylized', ['stylizedPulse', 'stylizedWind', 'stylizedFlame', 'stylizedFeather', 'stylizedWaves', 'stylizedFork', 'stylizedRoute', 'stylizedBranch', 'stylizedMerge', 'stylizedTriangle']],
    ]],
    ['text', 'Text', [
      ['Text and notes', ['text', 'anchoredText', 'note', 'anchoredNote', 'callout', 'table']],
      ['Labels', ['priceLabel', 'priceNote', 'signpost', 'comment']],
      ['Content', ['image', 'emoji', 'icon', 'sticker']],
    ]],
  ];

  it('lists the families, their sections and their rows in the design order', () => {
    expect(groups.map((g) => [g.id, g.label, g.sections.map((s) => [s.title, s.entries.map((e) => e.key)])])).toEqual(FAMILIES);
    expect(GROUP_ORDER).toEqual(FAMILIES.map(([id]) => id));
    for (const g of groups) expect(g.entries).toEqual(g.sections.flatMap((s) => s.entries));
  });

  /* Every row's wording, by family and section, in the order of FAMILIES. */
  const WORDING: [string, string[]][] = [
    ['', ['Crosshair', 'Arrow', 'Dot', 'Eraser']],
    ['Lines', ['Trend Line', 'Ray', 'Extended Line', 'Horizontal Line', 'Horizontal Ray', 'Vertical Line', 'Cross Line', 'Info Line', 'Trend Angle']],
    ['Channels', ['Parallel Line', 'Regression Trend', 'Flat Top/Bottom', 'Disjoint Channel']],
    ['Pitchforks', ['Pitchfork', 'Schiff Pitchfork', 'Modified Schiff Pitchfork', 'Inside Pitchfork']],
    ['Fibonacci', ['Fibonacci Retracement', 'Fibonacci Trend', 'Fib Channel', 'Fib Time Zone', 'Fib Speed Resistance Fan', 'Trend-Based Fib Time', 'Fib Circles', 'Fib Spiral', 'Fib Speed Resistance Arcs', 'Fib Wedge', 'Pitchfan']],
    ['Gann', ['Gann Box', 'Gann Square Fixed', 'Gann Square', 'Gann Fan']],
    ['Chart patterns', ['XABCD Pattern', 'Cypher Pattern', 'Head and Shoulders', 'ABCD Pattern', 'Triangle Pattern', 'Three Drives Pattern']],
    ['Elliott waves', ['Elliott Impulse Wave', 'Elliott Correction Wave', 'Elliott Triangle Wave', 'Elliott Double Combo', 'Elliott Triple Combo']],
    ['Cycles', ['Cyclic Lines', 'Time Cycles', 'Sine Line']],
    ['Forecasting', ['Long Position', 'Short Position', 'Forecast', 'Ghost Feed', 'Bar Pattern', 'Sector', 'Projection']],
    ['Volume-based', ['Anchored VWAP', 'Fixed Range Volume Profile', 'Anchored Volume Profile']],
    ['Ranges', ['Price Range', 'Date Range', 'Date and Price Range']],
    ['', ['Brush', 'Highlighter', 'Path']],
    ['Shapes', ['Rectangle', 'Rotated Rectangle', 'Ellipse', 'Circle', 'Triangle']],
    ['Curves', ['Polyline', 'Arc', 'Curve', 'Double Curve']],
    ['Arrows', ['Arrow Marker', 'Arrow', 'Arrow Mark Left', 'Arrow Mark Right', 'Arrow Mark Top', 'Arrow Mark Bottom', 'Flag Mark']],
    ['Stylized', ['Pulse', 'Wind', 'Flame', 'Feather', 'Waves', 'Fork', 'Route', 'Branch', 'Merge', 'Triangle']],
    ['Text and notes', ['Text', 'Anchored Text', 'Note', 'Anchored Note', 'Callout', 'Table']],
    ['Labels', ['Price Label', 'Price Note', 'Signpost', 'Comment']],
    ['Content', ['Image', 'Emoji', 'Icons', 'Stickers']],
  ];

  it('words every row as the reference does, the rows only Vost has in the same style', () => {
    expect(groups.flatMap((g) => g.sections.map((s) => [s.title, s.entries.map((e) => e.label)]))).toEqual(WORDING);
  });

  /* docs/spikes/openmarket-toolbar/README.md, "Flyouts, row by row". */
  const REFERENCE: [string, string][] = [
    ['', 'Crosshair; Arrow'],
    ['Lines', 'Trend Line; Ray; Extended Line; Horizontal Line; Horizontal Ray; Vertical Line; Cross Line'],
    ['Channels', 'Parallel Line; Regression Trend; Flat Top/Bottom; Disjoint Channel'],
    ['Pitchforks', 'Pitchfork'],
    ['Fibonacci', 'Fibonacci Retracement; Fibonacci Trend; Fib Channel; Fib Time Zone; Fib Speed Resistance Fan; Trend-Based Fib Time; Fib Circles; Fib Spiral; Fib Speed Resistance Arcs; Fib Wedge; Pitchfan'],
    ['Gann', 'Gann Box; Gann Square Fixed; Gann Square; Gann Fan'],
    ['Chart patterns', 'XABCD Pattern; Cypher Pattern; Head and Shoulders; ABCD Pattern; Triangle Pattern; Three Drives Pattern'],
    ['Elliott waves', 'Elliott Impulse Wave; Elliott Correction Wave; Elliott Triangle Wave; Elliott Double Combo; Elliott Triple Combo'],
    ['Cycles', 'Cyclic Lines; Time Cycles; Sine Line'],
    ['Forecasting', 'Long Position; Short Position; Forecast; Ghost Feed; Bar Pattern; Sector'],
    ['Volume-based', 'Anchored VWAP; Fixed Range Volume Profile'],
    ['Ranges', 'Price Range; Date Range; Date and Price Range'],
    ['', 'Brush; Highlighter; Path'],
    ['Shapes', 'Rectangle; Rotated Rectangle; Ellipse; Circle; Triangle'],
    ['Curves', 'Polyline; Arc; Curve; Double Curve'],
    ['Arrows', 'Arrow Marker; Arrow; Arrow Mark Left; Arrow Mark Right; Arrow Mark Top; Arrow Mark Bottom; Flag Mark'],
    ['Stylized', 'Pulse; Wind; Flame; Feather; Waves; Fork; Route; Branch; Merge; Triangle'],
    ['Text and notes', 'Text; Anchored Text; Note; Anchored Note; Callout'],
    ['Labels', 'Price Label; Price Note; Signpost; Comment'],
    ['Content', 'Image; Emoji'],
  ];

  it('holds the reference rows in the reference order within each section', () => {
    const sections = groups.flatMap((g) => g.sections);
    expect(sections.map((s) => s.title)).toEqual(REFERENCE.map(([title]) => title));
    sections.forEach((s, i) => {
      const rows = REFERENCE[i][1].split('; ');
      expect(s.entries.map((e) => e.label).filter((l) => rows.includes(l))).toEqual(rows);
    });
  });

  it('carries the tile mark onto the Stylized entries alone', () => {
    const entries = groups.flatMap((g) => g.entries);
    expect(entries.filter((e) => e.tile).map((e) => e.key)).toEqual(entries.filter((e) => e.section === 'Stylized').map((e) => e.key));
    expect(entries.filter((e) => e.tile)).toHaveLength(10);
  });

  it('lists every registered tool but the measure in exactly one family, once', () => {
    const keys = groups.flatMap((g) => g.entries.map((e) => e.key));
    expect(new Set(keys).size).toBe(keys.length);
    for (const t of TOOLS) expect([t.id, keys.filter((k) => k === t.id).length]).toEqual([t.id, t.id === 'measure' ? 0 : 1]);
  });

  it('keeps the measure pickable outside the families', () => {
    const measure = allEntries(groups).filter((e) => e.key === 'measure');
    expect(measure).toEqual([MEASURE_ENTRY]);
    expect(MEASURE_ENTRY).toMatchObject({ toolId: 'measure', label: 'Measure', group: 'measure' });
    expect(GROUP_LABELS[MEASURE_ENTRY.group]).toBe('Measure');
    expect(allEntries(groups).at(-1)).toBe(MEASURE_ENTRY);
  });

  it('names the Icons, Emoji and Stickers rows', () => {
    const labels = groups.find((g) => g.id === 'text')!.entries.slice(-3).map((e) => e.label);
    expect(labels).toEqual(['Emoji', 'Icons', 'Stickers']);
  });

  it('holds Crosshair, Arrow, Dot and Eraser in the cursor family', () => {
    expect(groups[0].entries.map((e) => e.label)).toEqual(['Crosshair', 'Arrow', 'Dot', 'Eraser']);
    expect(groups[0].entries.at(-1)?.toolId).toBe(ERASER);
    expect(groups[0].entries.filter((e) => e.toolId === CURSOR)).toHaveLength(3);
  });

  it('shows a family by its last tool, else its first', () => {
    const lines = groups.find((g) => g.id === 'lines')!;
    expect(groupEntry(lines, {}).key).toBe('trendLine');
    expect(groupEntry(lines, { lines: 'ray' }).key).toBe('ray');
    expect(groupEntry(lines, { lines: 'rectangle' }).key).toBe('trendLine');
  });

  it('presses a family while the current tool is in it, and a cursor kind only for the current kind', () => {
    const [cursors, lines] = groups;
    expect(groupPressed(cursors, CURSOR)).toBe(true);
    expect(groupPressed(cursors, ERASER)).toBe(true);
    expect(groupPressed(lines, 'ray')).toBe(true);
    expect(groupPressed(lines, CURSOR)).toBe(false);
    const dot = cursors.entries[2];
    expect(entryPressed(dot, CURSOR, 'dot')).toBe(true);
    expect(entryPressed(dot, CURSOR, 'cross')).toBe(false);
    expect(entryPressed(cursors.entries[3], ERASER, 'dot')).toBe(true);
  });
});

describe('flyoutStep', () => {
  it('moves and wraps', () => {
    expect(flyoutStep(0, 4, 'ArrowDown')).toBe(1);
    expect(flyoutStep(3, 4, 'ArrowDown')).toBe(0);
    expect(flyoutStep(0, 4, 'ArrowUp')).toBe(3);
    expect(flyoutStep(2, 4, 'ArrowUp')).toBe(1);
    expect(flyoutStep(2, 4, 'Home')).toBe(0);
    expect(flyoutStep(1, 4, 'End')).toBe(3);
    expect(flyoutStep(1, 4, 'a')).toBeNull();
    expect(flyoutStep(0, 0, 'ArrowDown')).toBeNull();
  });
});

describe('sanitizers', () => {
  it('drops unknown and duplicate favourites', () => {
    expect(sanitizeFavorites(['ray', 'nope', 'ray', 3, 'eraser', 'trendLine'])).toEqual(['ray', 'eraser', 'trendLine']);
    expect(sanitizeFavorites('ray')).toEqual([]);
    expect(sanitizeFavorites(undefined)).toEqual([]);
  });
  it('drops a last tool that is not in its family', () => {
    expect(sanitizeLastTool({ lines: 'ray', patterns: 'ray', bogus: 'ray', cursor: 'eraser' })).toEqual({ lines: 'ray', cursor: 'eraser' });
    expect(sanitizeLastTool({ lines: 'rectangle' })).toEqual({});
    expect(sanitizeLastTool(null)).toEqual({});
    expect(sanitizeLastTool([1])).toEqual({});
  });
  it('moves a last tool stored under an old family to the family that holds it now, dropping the measure', () => {
    expect(sanitizeLastTool({ shapes: 'brush', annotations: 'priceLabel', cursors: 'eraser', 'forecast-measure': 'measure' })).toEqual({ brush: 'brush', text: 'priceLabel', cursor: 'eraser' });
    expect(sanitizeLastTool({ 'forecast-measure': 'priceRange', icons: 'emoji' })).toEqual({ forecasting: 'priceRange', text: 'emoji' });
    expect(sanitizeLastTool({ shapes: 'rectangle' })).toEqual({ shapes: 'rectangle' });
  });
  it('prefers a last tool stored under the family that holds it over a moved one', () => {
    expect(sanitizeLastTool({ text: 'note', icons: 'sticker' })).toEqual({ text: 'note' });
    expect(sanitizeLastTool({ shapes: 'arrow', arrows: 'flagMark' })).toEqual({ arrows: 'flagMark' });
  });
  it('resolves two old families landing in one by the fixed order, whatever the stored order', () => {
    expect(sanitizeLastTool({ shapes: 'arrow', annotations: 'flagMark' })).toEqual({ arrows: 'arrow' });
    expect(sanitizeLastTool({ annotations: 'flagMark', shapes: 'arrow' })).toEqual({ arrows: 'arrow' });
    expect(sanitizeLastTool({ icons: 'sticker', annotations: 'note' })).toEqual({ text: 'note' });
  });
  it('keeps every known favourite, the measure included', () => {
    expect(sanitizeFavorites(['measure', 'icon'])).toEqual(['measure', 'icon']);
  });
  it('falls back to cross for a bad cursor kind', () => {
    expect(sanitizeCursorKind('dot')).toBe('dot');
    expect(sanitizeCursorKind('arrow')).toBe('arrow');
    expect(sanitizeCursorKind('star')).toBe('cross');
    expect(sanitizeCursorKind(undefined)).toBe('cross');
  });
  it('falls back for a bad bar position', () => {
    expect(sanitizeBarPos({ x: 10, y: 20 })).toEqual({ x: 10, y: 20 });
    const d = sanitizeBarPos(undefined);
    expect(sanitizeBarPos({ x: 'a', y: 1 })).toEqual(d);
    expect(sanitizeBarPos({ x: NaN, y: 1 })).toEqual(d);
    expect(sanitizeBarPos({ x: -4, y: 1 })).toEqual(d);
  });
  it('clamps the bar inside the area', () => {
    const size = { w: 100, h: 30 };
    const area = { w: 400, h: 300 };
    expect(clampBarPos({ x: 999, y: 999 }, size, area)).toEqual({ x: 300, y: 270 });
    expect(clampBarPos({ x: -5, y: -5 }, size, area)).toEqual({ x: 0, y: 0 });
    expect(clampBarPos({ x: 10, y: 10 }, size, { w: 50, h: 10 })).toEqual({ x: 0, y: 0 });
  });
});

describe('recent tools', () => {
  it('keeps known tools outside the cursor family once each, in stored order, at most five', () => {
    const stored = ['rectangle', 'cursor.cross', 'eraser', 'nope', 7, null, 'trendLine', 'rectangle', 'measure', 'ray', 'text', 'brush'];
    expect(sanitizeRecentTools(stored)).toEqual(['rectangle', 'trendLine', 'measure', 'ray', 'text']);
    for (const garbage of [undefined, null, 'rectangle', 3, { 0: 'rectangle' }]) expect(sanitizeRecentTools(garbage)).toEqual([]);
  });

  it('moves a picked tool to the front, once, capped, and ignores cursor kinds and the eraser', () => {
    const list = ['rectangle', 'trendLine', 'measure', 'ray', 'text'];
    expect(withRecentTool(list, 'measure')).toEqual(['measure', 'rectangle', 'trendLine', 'ray', 'text']);
    expect(withRecentTool(list, 'brush')).toEqual(['brush', 'rectangle', 'trendLine', 'measure', 'ray']);
    for (const key of ['cursor.cross', 'cursor.arrow', 'cursor.dot', 'eraser']) expect(withRecentTool(list, key)).toEqual(list);
  });
});

describe('toolSearchSections', () => {
  const recent = ['rectangle', 'fibRetracement'];

  it('lists the recent tools in stored order and every entry in rail order with nothing typed', () => {
    const s = toolSearchSections('', recent);
    expect(s.recent.map((e) => e.key)).toEqual(recent);
    expect(s.all).toEqual(allEntries());
  });

  it('filters both by label, case-insensitively, best match first and then list order', () => {
    const s = toolSearchSections('fib', recent);
    expect(s.recent.map((e) => e.key)).toEqual(['fibRetracement']);
    const matching = allEntries().filter((e) => e.label.toLowerCase().includes('fib'));
    const starts = matching.filter((e) => e.label.toLowerCase().startsWith('fib'));
    expect(starts.length).toBeGreaterThan(0);
    expect(starts.length).toBeLessThan(matching.length);
    expect(s.all).toEqual([...starts, ...matching.filter((e) => !starts.includes(e))]);
    expect(s.all.every((e) => e.group === 'fib-gann')).toBe(true);
    expect(toolSearchSections('  FIB ', recent)).toEqual(s);
  });

  it('leaves both sections empty without a match', () => {
    expect(toolSearchSections('zzzz', recent)).toEqual({ recent: [], all: [] });
  });
});
