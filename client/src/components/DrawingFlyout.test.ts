import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { railGroups } from '../lib/drawingRail';
import { DrawingFlyout } from './DrawingFlyout';

const arrows = railGroups().find((g) => g.id === 'arrows')!;
const markup = renderToStaticMarkup(
  createElement(DrawingFlyout, {
    group: arrows,
    anchor: { x: 0, y: 0, width: 36, height: 36, top: 0, left: 0, right: 36, bottom: 36 } as DOMRect,
    icon: (e) => createElement('i', { 'data-icon': e.key }),
    isPressed: (e) => e.key === 'stylizedFlame',
    isDisabled: (e) => e.key === 'stylizedWind',
    favorites: ['stylizedPulse'],
    onPick: () => undefined,
    onToggleFavorite: () => undefined,
    onClose: () => undefined,
    closing: false,
    onGone: () => undefined,
  }),
);
const [rows, stylized] = markup.split('aria-label="Stylized"');
const buttons = (html: string) => html.match(/<button[^>]*>.*?<\/button>/g) ?? [];

describe('the Arrows flyout', () => {
  it('draws the Stylized section as a grid of ten icon-only radio items, each named by its label', () => {
    expect(stylized).toContain('class="fly-grid"');
    const tiles = buttons(stylized);
    const entries = arrows.sections[1].entries;
    expect(tiles).toHaveLength(10);
    tiles.forEach((html, i) => {
      const { key, label } = entries[i];
      expect(html).toContain('role="menuitemradio"');
      expect(html).toContain(`data-entry="${key}"`);
      expect(html).toContain(`title="${label}"`);
      expect(html).toContain(`aria-label="${label}"`);
      expect(html).toContain('aria-keyshortcuts="F"');
      // the icon alone: no label, shortcut or star
      expect(html.replace(/^<button[^>]*>/, '')).toBe(`<i data-icon="${key}"></i></button>`);
    });
    expect(stylized).not.toContain('fly-star');
    expect(stylized).not.toContain('fly-row');
  });

  it('marks the picked tile and disables what cannot be picked', () => {
    const tile = (key: string) => buttons(stylized).find((b) => b.includes(`data-entry="${key}"`))!;
    expect(tile('stylizedFlame')).toContain('aria-checked="true"');
    expect(tile('stylizedFlame')).toContain('class="fly-tile active"');
    expect(tile('stylizedPulse')).toContain('aria-checked="false"');
    expect(tile('stylizedWind')).toContain('disabled=""');
  });

  it('keeps the Arrows section as rows with a label and a star each', () => {
    expect(rows).not.toContain('fly-grid');
    expect(rows.match(/class="fly-row"/g)).toHaveLength(7);
    expect(rows.match(/class="fly-star"/g)).toHaveLength(7);
    expect(rows).toContain('<span class="fly-label">Flag Mark</span>');
  });
});
