import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { anchorsOf } from '../../../scripts/guide-anchors.ts';
import { FOOTPRINT_HELP, footprintHelpHref, type FootprintHelp } from './footprintHelp';

const anchors = anchorsOf(readFileSync(new URL('../../../docs/guide/order-flow.md', import.meta.url), 'utf8'));
const dialog = readFileSync(new URL('../components/FootprintSettingsDialog.tsx', import.meta.url), 'utf8');
const table: Record<string, FootprintHelp> = FOOTPRINT_HELP;

describe('footprint help table', () => {
  it('has text for every setting the dialog shows, and no other', () => {
    // The rows name their help by key, and the stats section its mark.
    const used = [...dialog.matchAll(/<(?:Row help|Help id)="(\w+)"/g)].map((m) => m[1]);
    expect([...new Set(used)].sort()).toEqual(['auctionColor', 'background', 'bigTrades', 'buyColor', 'candle', 'candlePosition', 'clusterSearch', 'display', 'highlightRows', 'imbalance', 'imbalanceBuyColor', 'imbalanceColorText', 'imbalanceMethod', 'imbalanceMinVolume', 'imbalanceNaked', 'imbalanceRatio', 'imbalanceSellColor', 'inspector', 'levelsOnScale', 'liquidations', 'minCellShown', 'minValueShown', 'minVolume', 'poc', 'pocColor', 'pocNaked', 'pocOutline', 'pocThickness', 'preset', 'resetColors', 'rowSize', 'sellColor', 'showValue', 'skipZero', 'splitRows', 'stackedMin', 'stats', 'textColor', 'thresholdUnit', 'totalProfile', 'unfinishedAuctions', 'unit', 'vah', 'vahNaked', 'val', 'valNaked', 'valueArea', 'valueAreaColor']);
    expect(Object.keys(table).sort()).toEqual([...new Set(used)].sort());
    for (const [id, e] of Object.entries(table)) expect([id, e.title.length > 0, e.text.length > 0]).toEqual([id, true, true]);
  });

  it('links every Learn more to a heading of the order flow guide page', () => {
    const missing = Object.entries(table).filter(([, e]) => !anchors.has(e.anchor));
    expect(missing.map(([id, e]) => `${id} -> #${e.anchor}`)).toEqual([]);
    expect(footprintHelpHref('footprint-data')).toBe('/docs/order-flow.html#footprint-data');
  });
});
