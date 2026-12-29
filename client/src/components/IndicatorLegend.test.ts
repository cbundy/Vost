import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { defaultIndicator } from '../lib/indicatorCompute';
import { sideItems } from './IndicatorLegend';
import { LegendMenuButtons } from './IndicatorLegendMenu';

const markup = (items: ReturnType<typeof sideItems>) => renderToStaticMarkup(createElement(LegendMenuButtons, { items, onClose: () => undefined }));

describe('the legend menu’s Move to', () => {
  const spec = defaultIndicator('flow-by-strike');

  it('lists both sides of a Flow by Strike row, the current one checked', () => {
    const items = sideItems(spec, () => undefined);
    expect(items.map((i) => [i.label, i.checked])).toEqual([['Move to left', false], ['Move to right', true]]);
    expect(markup(items)).toContain('role="menuitemradio" aria-checked="false" class="legend-menu-item">Move to left</button>');
    expect(markup(items)).toContain('role="menuitemradio" aria-checked="true" class="legend-menu-item">Move to right<span aria-hidden="true">✓</span>');
    expect(sideItems({ ...spec, params: { side: 1 } }, () => undefined).map((i) => i.checked)).toEqual([true, false]);
  });

  it('sets the side when the other one is chosen, and nothing for the current one', () => {
    const update = vi.fn();
    const [left, right] = sideItems(spec, update);
    right.onChoose();
    expect(update).not.toHaveBeenCalled();
    left.onChoose();
    expect(update.mock.calls).toEqual([[spec.id, { params: { side: 1 } }]]);
  });

  it('adds nothing to another indicator’s menu, whose items stay plain menu items', () => {
    expect(sideItems(defaultIndicator('gex-profile'), () => undefined)).toEqual([]);
    expect(sideItems(undefined, () => undefined)).toEqual([]);
    expect(markup([{ label: 'Remove', onChoose: () => undefined }])).toBe('<button role="menuitem" class="legend-menu-item">Remove</button>');
  });
});
