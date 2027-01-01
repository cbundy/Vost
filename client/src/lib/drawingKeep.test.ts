import { describe, expect, it } from 'vitest';
import { IMAGE_TOOL } from './drawingImages';
import { keepable, toolAfterDrawing } from './drawingKeep';
import { CURSOR, MEASURE_ENTRY, railGroups, type RailEntry } from './drawingRail';

const entries = [...railGroups().flatMap((g) => g.entries), MEASURE_ENTRY];
const byKey = (key: string): RailEntry => {
  const hit = entries.find((e) => e.key === key);
  if (!hit) throw new Error(`no rail entry ${key}`);
  return hit;
};

describe('keeping a drawing tool', () => {
  it('cannot keep the cursor kinds, the eraser, the measure or the image', () => {
    for (const key of ['cursor.cross', 'cursor.arrow', 'cursor.dot', 'eraser', MEASURE_ENTRY.key, IMAGE_TOOL]) expect(keepable(byKey(key)), key).toBe(false);
  });

  it('can keep every other entry, glyph tools too', () => {
    const not = entries.filter((e) => !keepable(e)).map((e) => e.key);
    expect(not).toEqual(['cursor.cross', 'cursor.arrow', 'cursor.dot', 'eraser', IMAGE_TOOL, MEASURE_ENTRY.key]);
  });

  it('keeps the kept tool after a drawing, with Stay in drawing mode off', () => {
    expect(toolAfterDrawing({ tool: 'rectangle', kept: 'rectangle', stay: false })).toBe('rectangle');
  });

  it('drops a tool that is not the kept one to the cursor', () => {
    expect(toolAfterDrawing({ tool: 'rectangle', kept: null, stay: false })).toBe(CURSOR);
    expect(toolAfterDrawing({ tool: 'rectangle', kept: 'brush', stay: false })).toBe(CURSOR);
  });

  it('keeps any tool while Stay in drawing mode is on', () => {
    expect(toolAfterDrawing({ tool: 'rectangle', kept: null, stay: true })).toBe('rectangle');
    expect(toolAfterDrawing({ tool: 'rectangle', kept: 'brush', stay: true })).toBe('rectangle');
  });
});
