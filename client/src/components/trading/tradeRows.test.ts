import { describe, expect, it } from 'vitest';
import { DEFAULT_TRADE_SETTINGS } from '../../../../shared/trading.ts';
import { filterSections, SHOW_ON_CHART_ROWS, TRADE_SECTIONS } from './tradeRows';

const found = (q: string) => filterSections(TRADE_SECTIONS, q).map((s) => [s.title, s.rows.map((r) => r.label)]);

describe('filterSections', () => {
  it('keeps everything for an empty search', () => {
    expect(filterSections(TRADE_SECTIONS, '  ')).toEqual([...TRADE_SECTIONS]);
  });

  it('matches labels and hints whatever the case, and drops empty sections', () => {
    expect(found('CANCEL')).toEqual([['Ask before sending', ['Cancels', 'Flatten, reverse and cancel all']]]);
    // "ladder" is in a hint and in a label.
    expect(found('ladder')).toEqual([['Chart', ['Size presets', 'One-click ladder orders']]]);
    expect(found('180 days')).toEqual([['Session', ['Keep the trading key on this browser']]]);
  });

  it('finds nothing for a stranger', () => {
    expect(found('zebra')).toEqual([]);
  });
});

describe('the rows', () => {
  it('reach every setting the dialog is to change, once', () => {
    const keys = TRADE_SECTIONS.flatMap((s) => s.rows).flatMap(({ control: c }) => {
      if (c.kind === 'sound') return ['fillSound', 'soundVolume', 'soundOnFill'];
      if (c.kind === 'pause') return ['pauseOneClickMinutes'];
      if (c.kind === 'presets') return ['sizePresets'];
      if (c.kind === 'show-on-chart') return SHOW_ON_CHART_ROWS.map((r) => r.key);
      return [c.key];
    });
    expect([...keys].sort()).toEqual(Object.keys(DEFAULT_TRADE_SETTINGS).sort());
  });
});
