import { describe, expect, it } from 'vitest';
import { MESSAGES, IMAGE_TOOL } from './drawingImages';
import { railGroups, type RailEntry } from './drawingRail';
import { entryTip, magnetTitle, measureTip, shortcutKeys } from './railTooltip';

const entries = railGroups().flatMap((g) => g.entries);
const byLabel = (label: string): RailEntry => {
  const hit = entries.find((e) => e.label === label);
  if (!hit) throw new Error(`no rail entry ${label}`);
  return hit;
};

describe('rail tooltip', () => {
  it('gives a tool with a shortcut its label and a chip per key, Option for Alt on a Mac', () => {
    expect(entryTip(byLabel('Trend Line'), {}, false)).toEqual({ label: 'Trend Line', keys: ['Alt', 'T'], hint: 'Double-click to keep active' });
    expect(entryTip(byLabel('Trend Line'), {}, true)).toEqual({ label: 'Trend Line', keys: ['Option', 'T'], hint: 'Double-click to keep active' });
  });

  it('gives Rectangle a chip for each of its three keys', () => {
    expect(entryTip(byLabel('Rectangle'), {}, false).keys).toEqual(['Alt', 'Shift', 'R']);
    expect(entryTip(byLabel('Rectangle'), {}, true).keys).toEqual(['Option', 'Shift', 'R']);
  });

  it('has no chips for a tool without a shortcut', () => {
    expect(entryTip(byLabel('Ray'), {}, false)).toEqual({ label: 'Ray', keys: [], hint: 'Double-click to keep active' });
    expect(entryTip(byLabel('Crosshair'), {}, false).keys).toEqual([]);
  });

  it('splits a three key shortcut into three chips', () => {
    expect(shortcutKeys('Alt+Shift+R', false)).toEqual(['Alt', 'Shift', 'R']);
    expect(shortcutKeys('Alt+Shift+R', true)).toEqual(['Option', 'Shift', 'R']);
  });

  it('says why the Image tool is off', () => {
    const image = entries.find((e) => e.toolId === IMAGE_TOOL)!;
    expect(entryTip(image, { imagesOff: true }, false).label).toBe(MESSAGES.unavailable);
    expect(entryTip(image, {}, false).label).toBe(image.label);
  });

  it('names the Shift+drag gesture on the measure, with its two chips', () => {
    expect(measureTip()).toEqual({ label: 'Measure (Shift+drag on chart)', keys: ['Shift', 'Left Click'] });
  });

  it('names the state of the magnet', () => {
    expect([magnetTitle('off'), magnetTitle('weak'), magnetTitle('strong')]).toEqual(['Magnet: Off', 'Magnet: Weak magnet', 'Magnet: Strong magnet']);
  });

  it('adds the keep line to the tools a double-click keeps', () => {
    for (const label of ['Brush', 'Rectangle']) expect(entryTip(byLabel(label), {}, false).hint).toBe('Double-click to keep active');
  });

  it('has one line for the cursor, the eraser, the image and the measure', () => {
    for (const tip of [...['Crosshair', 'Eraser', 'Image'].map((l) => entryTip(byLabel(l), {}, false)), measureTip()]) expect(tip).not.toHaveProperty('hint');
  });
});
