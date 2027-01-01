import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resolveStyle } from '../../../lib/drawingStyle';
import { parseStore } from '../../../lib/drawings';
import { ANCHOR_COUNTS, GLYPH_TOOLS, TOOLS, VALIDATORS } from './index';
import { stylizedArrows } from './stylizedArrows';
import type { DrawingTool, ToolView } from './types';

const IDS = ['stylizedPulse', 'stylizedWind', 'stylizedFlame', 'stylizedFeather', 'stylizedWaves', 'stylizedFork', 'stylizedRoute', 'stylizedBranch', 'stylizedMerge', 'stylizedTriangle'];
const LABELS = ['Pulse', 'Wind', 'Flame', 'Feather', 'Waves', 'Fork', 'Route', 'Branch', 'Merge', 'Triangle'];

function view(tool: DrawingTool, style?: Record<string, unknown>): ToolView {
  return { width: 400, height: 300, anchors: [], candles: [], text: '', cells: [], times: [], priceToY: () => null, formatPrice: String, style: resolveStyle(tool.settings ?? [], style).values, styled: false, glyph: '' };
}
/** A canvas that records the calls and property writes it receives. */
function recorder() {
  const calls: string[] = [];
  const ctx = new Proxy({}, {
    get: (_t, name) => (...args: unknown[]) => void calls.push(`${String(name)}:${args.map((a) => (a instanceof FakePath ? a.shapes.join('|') : String(a))).join(',')}`),
    set: (_t, name, value) => (calls.push(`${String(name)}=${String(value)}`), true),
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, calls };
}
/** Keeps the path data it was built from, so a stroke shows which shape it drew. */
class FakePath {
  shapes: string[] = [];
  constructor(d?: string) {
    if (d !== undefined) this.shapes.push(d);
  }
  addPath(p: FakePath) {
    this.shapes.push(...p.shapes);
  }
}
const c = { x: 200, y: 150 };

beforeEach(() => vi.stubGlobal('Path2D', FakePath));
afterEach(() => vi.unstubAllGlobals());

describe('stylized arrows', () => {
  it('are ten one-anchor tile tools of the Arrows family, in the reference order, after the Flag Mark', () => {
    expect(stylizedArrows.map((t) => t.id)).toEqual(IDS);
    expect(stylizedArrows.map((t) => t.label)).toEqual(LABELS);
    const at = TOOLS.findIndex((t) => t.id === 'flagMark');
    expect(TOOLS.slice(at + 1, at + 11).map((t) => t.id)).toEqual(IDS);
    for (const t of stylizedArrows) {
      expect(t).toMatchObject({ group: 'arrows', section: 'Stylized', tile: true, hoverPreview: true });
      expect(ANCHOR_COUNTS[t.id]).toBe(1);
      expect(GLYPH_TOOLS.has(t.id)).toBe(false);
      expect(t.settings!.map((f) => f.key)).toEqual(['size', 'angle', 'opacity', 'color']);
      expect(view(t).style).toMatchObject({ size: 40, angle: 0, opacity: 1, color: 'accent' });
    }
  });

  it('each strokes its own shape in its colour, sized, turned and faded by its style', () => {
    const drawn = stylizedArrows.map((t) => {
      const r = recorder();
      t.draw(r.ctx, [c], view(t, { size: 48, angle: 90, opacity: 0.5, color: '#ff0000' }), { selected: false });
      expect(r.calls).toContain('translate:200,150');
      expect(r.calls).toContain(`rotate:${Math.PI / 2}`);
      expect(r.calls).toContain('globalAlpha=0.5');
      expect(r.calls).toContain('scale:2,2');
      expect(r.calls).toContain('translate:-12,-12');
      expect(r.calls).toContain('lineWidth=2');
      expect(r.calls).toContain('strokeStyle=#ff0000');
      const strokes = r.calls.filter((x) => x.startsWith('stroke:'));
      expect(strokes).toHaveLength(1);
      return strokes[0].slice('stroke:'.length);
    });
    expect(new Set(drawn).size).toBe(10);
    for (const d of drawn) for (const shape of d.split('|')) expect(shape).toMatch(/^M[\d.]/);
    // Lucide's shape counts: paths and circles.
    expect(drawn.map((d) => d.split('|').length)).toEqual([1, 3, 1, 3, 3, 5, 3, 3, 3, 1]);
  });

  it('are hit inside their turned box and not outside it', () => {
    for (const t of stylizedArrows) {
      const corner = { x: c.x + 19, y: c.y - 19 };
      expect(t.hit([c], corner, view(t), 0)).toBe(true);
      expect(t.hit([c], corner, view(t, { angle: 45 }), 0)).toBe(false);
      expect(t.hit([c], { x: c.x, y: c.y - 27 }, view(t, { angle: 45 }), 0)).toBe(true);
      expect(t.hit([c], { x: c.x + 60, y: c.y }, view(t), 0)).toBe(false);
    }
  });

  it('have four corner handles and a rotation handle; a drag sizes or turns them', () => {
    const at = (deg: number) => ({ x: c.x + 60 * Math.sin((deg * Math.PI) / 180), y: c.y - 60 * Math.cos((deg * Math.PI) / 180) });
    for (const t of stylizedArrows) {
      expect(t.handles([c], view(t))).toEqual([{ x: 180, y: 130 }, { x: 220, y: 130 }, { x: 220, y: 170 }, { x: 180, y: 170 }, { x: 200, y: 106 }]);
      expect(t.dragStyle!([c], 1, { x: c.x + 50, y: c.y - 50 }, view(t), { shift: false })).toEqual({ size: 100 });
      expect(t.dragStyle!([c], 4, at(38), view(t), { shift: false })).toEqual({ angle: 38 });
      expect(t.dragStyle!([c], 4, at(38), view(t), { shift: true })).toEqual({ angle: 45 });
    }
  });

  it('are stored as tool, anchor and style, with no glyph, and load back', () => {
    const stored = IDS.map((tool, i) => ({ id: `d${i}`, tool, anchors: [{ time: 1_700_000_000, price: 100 }], style: { size: 64, angle: 30, color: '#f59e0b' } }));
    const raw: unknown = JSON.parse(JSON.stringify({ version: 2, sources: { 'X:Y': stored } }));
    expect(parseStore(raw, ANCHOR_COUNTS, undefined, undefined, undefined, undefined, VALIDATORS).sources).toEqual({ 'X:Y': stored });
  });
});
