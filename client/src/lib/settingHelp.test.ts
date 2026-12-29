import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { anchorsOf } from '../../../scripts/guide-anchors.ts';
import { INDICATOR_META, type IndicatorKind } from './indicatorCompute';
import { paramHelpId, SETTING_HELP, type SettingHelp } from './settingHelp';

const anchors = anchorsOf(readFileSync(new URL('../../../docs/guide/charts.md', import.meta.url), 'utf8'));
const table: Record<string, SettingHelp> = SETTING_HELP;

const params = Object.values(INDICATOR_META).flatMap((m) => m.params.map((p) => `param.${m.kind}.${p.key}`));
// The Style tab's settings (the plot row's colour popover included), Visibility, Pine Calculation and Template.
const others = [
  ...['width', 'smoothing', 'plot', 'priceLine', 'opacity', 'thickness', 'lineStyle', 'precision', 'hideWeekends', 'nameInLegend', 'labelsOnScale', 'nameLabel', 'priceLines', 'valuesInStatusLine', 'inputsInStatusLine'].map((s) => `style.${s}`),
  'visibility.allIntervals',
  'visibility.intervals',
  'calculation.timeframe',
  'calculation.gaps',
  'template',
  'section.vwap.bands',
];

describe('setting help table', () => {
  it('has one entry with text for every setting the dialog shows, and no other', () => {
    expect(Object.keys(table).sort()).toEqual([...params, ...others].sort());
    for (const [id, e] of Object.entries(table)) expect([id, e.title.length > 0, e.text.length > 0]).toEqual([id, true, true]);
  });

  it('finds the help of every built-in param', () => {
    for (const m of Object.values(INDICATOR_META)) for (const p of m.params) expect(paramHelpId(m.kind, p.key)).toBe(`param.${m.kind}.${p.key}`);
    expect(paramHelpId('ema' as IndicatorKind, 'nope')).toBeUndefined();
  });

  it('links every Learn more to a heading of the charts guide page', () => {
    const missing = Object.entries(table).filter(([, e]) => !anchors.has(e.anchor));
    expect(missing.map(([id, e]) => `${id} -> #${e.anchor}`)).toEqual([]);
  });
});
