import { describe, expect, it } from 'vitest';
import { TOOLS, getTool } from '../components/chart/tools';
import { showOnPreset, TIMEFRAME_KINDS } from './drawingStyle';
import { anchorCountText, anchorRows, groupStyleFields, locateRange, showOnState, utcText } from './objectProperties';

const groups = (id: string) => groupStyleFields(getTool(id)!.settings);
const strokeKeys = (id: string) => Object.fromEntries(Object.entries(groups(id).stroke ?? {}).map(([k, f]) => [k, f.key]));

describe('groupStyleFields', () => {
  it('gives every tool exactly the dialog Style tab, no field lost or twice', () => {
    for (const t of TOOLS) {
      const { stroke, rest } = groupStyleFields(t.settings);
      const all = [...Object.values(stroke ?? {}), ...rest].map((f) => f.key).sort();
      expect(all, t.id).toEqual((t.settings ?? []).filter((f) => f.tab === 'style').map((f) => f.key).sort());
    }
  });

  it('takes colour, opacity, style and width as the stroke of a line tool', () => {
    const full = { color: 'color', opacity: 'opacity', width: 'width', lineStyle: 'lineStyle' };
    expect(strokeKeys('trendLine')).toEqual(full);
    expect(strokeKeys('path')).toEqual(full);
    expect(strokeKeys('brush')).toEqual({ color: 'color', opacity: 'opacity', width: 'width' });
    expect(strokeKeys('highlighter')).toEqual({ color: 'color', opacity: 'opacity', width: 'width' });
    expect(groups('brush').rest.map((f) => f.key)).toEqual(['smoothing', 'fill', 'fillColor', 'fillOpacity']);
  });

  it('does not take a fill opacity or an image opacity for the stroke opacity', () => {
    expect(strokeKeys('rectangle').opacity).toBeUndefined();
    expect(strokeKeys('image')).toEqual({ color: 'borderColor', width: 'borderWidth' });
  });

  it('leaves a tool without a stroke its own fields only', () => {
    for (const id of ['text', 'table', 'note', 'fibRetracement']) {
      const { stroke, rest } = groups(id);
      expect(stroke, id).toBeNull();
      expect(rest.map((f) => f.key), id).toEqual(getTool(id)!.settings!.filter((f) => f.tab === 'style').map((f) => f.key));
    }
  });
});

describe('anchor read-outs', () => {
  const anchors = (n: number) => Array.from({ length: n }, (_, i) => ({ time: 1_700_000_000 + i * 3600, price: 100 + i }));

  it('counts the points', () => {
    expect(anchorCountText(1)).toBe('1 anchor point');
    expect(anchorCountText(25)).toBe('25 anchor points');
  });

  it('lists price and UTC time of up to three points', () => {
    expect(anchorRows(anchors(1), false, (p) => p.toFixed(2))).toEqual([{ label: 'Point', value: '100.00 · 2023-11-14 22:13 UTC' }]);
    expect(anchorRows(anchors(3), false, String).map((r) => r.label)).toEqual(['Point 1', 'Point 2', 'Point 3']);
    expect(anchorRows(anchors(4), false, String)).toEqual([]);
    expect(anchorRows(anchors(25), false, String)).toEqual([]);
  });

  it('shows pane fractions as percentages', () => {
    expect(anchorRows([{ time: 0.25, price: 0.5004 }], true, String)).toEqual([{ label: 'Point', value: 'X 25% · Y 50%' }]);
  });

  it('is empty for a time no date can hold', () => {
    expect(utcText(1e20)).toBe('');
  });
});

describe('locateRange', () => {
  const view = { from: 800, to: 900 };

  it('keeps the span and centres a drawing that fits', () => {
    expect(locateRange(view, [200, 240], 1000)).toEqual({ from: 170, to: 270 });
    expect(locateRange(view, [500], 1000)).toEqual({ from: 450, to: 550 });
  });

  it('fits a longer drawing with a margin', () => {
    expect(locateRange(view, [500, 300], 1000)).toEqual({ from: 280, to: 520 });
  });

  it('stays inside the loaded bars', () => {
    expect(locateRange(view, [0, 10], 1000)).toEqual({ from: 0, to: 100 });
    expect(locateRange(view, [995, 1200], 1000)).toEqual({ from: 753, to: 999 });
    expect(locateRange(view, [-500, 2000], 1000)).toEqual({ from: 0, to: 999 });
    expect(locateRange(view, [5, 6], 50)).toEqual({ from: 0, to: 49 });
  });

  it('has nowhere to go without bars or anchors', () => {
    expect(locateRange(view, [1], 1)).toBeNull();
    expect(locateRange(view, [], 100)).toBeNull();
    expect(locateRange(view, [NaN], 100)).toBeNull();
  });
});

describe('showOnState', () => {
  const chips = (values: Record<string, unknown>) => showOnState(values, 'hours').chips.map((c) => c.on);
  const pressed = (values: Record<string, unknown>) => showOnState(values, 'hours').presets.filter((p) => p.pressed).map((p) => p.id);

  it('is all on, with no preset pressed, for a drawing that says nothing', () => {
    const state = showOnState({}, 'hours');
    expect(state.all).toBe(true);
    expect(state.chips.map((c) => c.label)).toEqual(['Seconds', 'Minutes', 'Hours', 'Days', 'Weeks', 'Months']);
    expect(chips({})).toEqual(TIMEFRAME_KINDS.map(() => true));
    expect(pressed({})).toEqual([]);
  });

  it.each([
    ['above', [false, false, true, true, true, true]],
    ['below', [true, true, true, false, false, false]],
    ['only', [false, false, true, false, false, false]],
  ] as const)('shows the %s preset as pressed with its chips', (id, on) => {
    const values = showOnPreset('hours', id)!;
    expect(chips(values)).toEqual(on);
    expect(pressed(values)).toEqual([id]);
    expect(showOnState(values, 'hours').all).toBe(false);
  });

  it('presses no preset for a custom mix', () => {
    expect(pressed({ showDays: false })).toEqual([]);
  });

  it('disables the presets when the timeframe kind is unknown', () => {
    const state = showOnState({}, null);
    expect(state.presets.map((p) => [p.disabled, p.pressed])).toEqual([[true, false], [true, false], [true, false]]);
  });
});
