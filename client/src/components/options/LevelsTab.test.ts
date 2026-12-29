import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { IndicatorKind } from '../../lib/indicatorCompute';
import { defaultIndicator } from '../../lib/indicatorCompute';
import { LevelsList, missingLevels, studiesLabel } from './LevelsTab';

type Button = ReactElement<{ onClick?: () => void; disabled?: boolean; className?: string; 'aria-label'?: string; 'aria-pressed'?: boolean; children?: unknown }>;

/** Every button of the list as rendered. */
function buttons(indicators: { kind: IndicatorKind }[], onAdd: (kind: IndicatorKind) => void = () => undefined): Button[] {
  const found: Button[] = [];
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) return node.forEach(walk);
    const el = node as Button | null;
    if (!el || typeof el !== 'object' || !el.props) return;
    if (el.type === 'button') found.push(el);
    walk(el.props.children);
  };
  walk(LevelsList({ indicators, onAdd }));
  return found;
}

describe('Levels tab', () => {
  it('“Show levels on chart” twice leaves exactly one of each study', () => {
    const indicators = [defaultIndicator('sma')];
    const press = () => buttons(indicators, (kind) => indicators.push(defaultIndicator(kind)))[0].props.onClick!();
    press();
    press();
    expect(indicators.map((i) => i.kind)).toEqual(['sma', 'gex-profile', 'expected-move']);
  });

  it('adds only the missing one, and reads as on when both are there', () => {
    expect(missingLevels([{ kind: 'expected-move' }])).toEqual(['gex-profile']);
    const off = buttons([{ kind: 'gex-profile' }])[0].props;
    expect([off['aria-pressed'], off.children]).toEqual([false, 'Show levels on chart']);
    const on = buttons([{ kind: 'gex-profile' }, { kind: 'expected-move' }])[0].props;
    expect([on['aria-pressed'], on.children]).toEqual([true, 'Levels on chart']);
  });

  it('the caption counts the levels studies, with no slot wording', () => {
    const html = renderToStaticMarkup(createElement(LevelsList, { indicators: [], onAdd: () => undefined }));
    expect(html).toContain('GEX Profile and Expected Move · 2 studies');
    expect(html).not.toContain('slot');
    expect([studiesLabel(1), studiesLabel(3)]).toEqual(['1 study', '3 studies']);
  });

  it('each + of the eleven studies adds one more, and the other stays disabled', () => {
    const onAdd = vi.fn();
    const adds = buttons([{ kind: 'gex-profile' }], onAdd).filter((b) => b.props.className === 'options-add');
    const open = adds.filter((b) => !b.props.disabled);
    expect(open.map((b) => b.props['aria-label'])).toEqual(['Add GEX Profile', 'Add Expected Move', 'Add GEX Curve', 'Add Strike Lanes', 'Add Greek Exposure', 'Add Options Heatmap', 'Add Exposure History', 'Add Options Dashboard', 'Add Options Odds Cloud', 'Add Strike Breakdown', 'Add Strike Matrix']);
    open.forEach((b) => b.props.onClick!());
    expect(onAdd.mock.calls).toEqual([['gex-profile'], ['expected-move'], ['gex-curve'], ['strike-lanes'], ['greek-exposure'], ['options-heatmap'], ['exposure-history'], ['options-dashboard'], ['odds-cloud'], ['strike-breakdown'], ['strike-matrix']]);
    expect(adds.filter((b) => b.props.disabled)).toHaveLength(1);
    expect(renderToStaticMarkup(createElement(LevelsList, { indicators: [], onAdd })).match(/title="Coming soon"/g)).toHaveLength(1);
  });
});
