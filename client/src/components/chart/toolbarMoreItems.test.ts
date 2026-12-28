import { describe, expect, it, vi } from 'vitest';
import { showOnPreset } from '../../lib/drawingStyle';
import { toolbarMoreItems, type ShowOn, type ToolbarMoreEntry } from './toolbarMoreItems';

const fakes = () => ({ clone: vi.fn(), copy: vi.fn(), reorder: vi.fn(), setHidden: vi.fn() });
const showOn = (over: Partial<ShowOn> = {}): ShowOn => ({ kind: 'hours', values: {}, apply: vi.fn(), ...over });
type Item = Extract<ToolbarMoreEntry, { type: 'item' }>;
const items = (entries: ToolbarMoreEntry[]) => entries.filter((e): e is Item => e.type === 'item');
const item = (entries: ToolbarMoreEntry[], label: string) => items(entries).find((e) => e.label === label)!;

describe('toolbarMoreItems', () => {
  it('lists the menu in order, with separators and the Show on header', () => {
    expect(toolbarMoreItems('a', fakes(), showOn()).map((e) => (e.type === 'separator' ? '-' : e.label))).toEqual([
      'Duplicate', 'Copy', '-', 'Bring to front', 'Send to back', '-', 'Show on', 'All intervals', 'This and above', 'This and below', 'Only this', '-', 'Hide',
    ]);
  });
  it('runs each item on the drawing', () => {
    const a = fakes();
    const entries = toolbarMoreItems('a', a, showOn());
    for (const label of ['Duplicate', 'Copy', 'Bring to front', 'Send to back', 'Hide']) item(entries, label).run();
    expect(a.clone).toHaveBeenCalledWith(['a']);
    expect(a.copy).toHaveBeenCalledWith(['a']);
    expect(a.reorder.mock.calls).toEqual([[['a'], 'front'], [['a'], 'back']]);
    expect(a.setHidden).toHaveBeenCalledWith(['a'], true);
  });
  it('checks the matching preset and none for a custom mix', () => {
    const checked = (values: Record<string, unknown>) => items(toolbarMoreItems('a', fakes(), showOn({ values }))).filter((e) => e.checked).map((e) => e.label);
    expect(checked(showOnPreset('hours', 'below')!)).toEqual(['This and below']);
    expect(checked({ showDays: false })).toEqual([]);
  });
  it('applies a preset as all six switches', () => {
    const apply = vi.fn();
    item(toolbarMoreItems('a', fakes(), showOn({ apply })), 'This and above').run();
    expect(apply).toHaveBeenCalledWith(showOnPreset('hours', 'above'));
  });
  it('disables the relative presets when the timeframe kind is unknown', () => {
    const disabled = items(toolbarMoreItems('a', fakes(), showOn({ kind: null }))).filter((e) => e.disabled).map((e) => e.label);
    expect(disabled).toEqual(['This and above', 'This and below', 'Only this']);
  });
});
