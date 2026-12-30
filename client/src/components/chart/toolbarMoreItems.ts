import { SCOPE_CHOICES, type ScopeKind } from '../../lib/drawings';
import { matchShowOnPreset, showOnPreset, SHOW_ON_PRESETS, type TimeframeKind } from '../../lib/drawingStyle';
import type { DrawingActions } from './useDrawingActions';

export type ToolbarMoreEntry =
  | { type: 'item'; key: string; label: string; disabled?: boolean; checked?: boolean; run(): void }
  | { type: 'separator'; key: string }
  | { type: 'header'; key: string; label: string };

export type ShowOn = {
  kind: TimeframeKind | null;
  /** The drawing's visibility switches. */
  values: Record<string, unknown>;
  apply(values: Record<string, boolean>): void;
};

/** The floating toolbar's "More" menu for one drawing, in order. The right-click menu has its own list. */
export function toolbarMoreItems(id: string, actions: Pick<DrawingActions, 'clone' | 'copy' | 'reorder' | 'setHidden' | 'setScope'>, showOn: ShowOn, scope: ScopeKind): ToolbarMoreEntry[] {
  const current = matchShowOnPreset(showOn.values, showOn.kind);
  return [
    { type: 'item', key: 'duplicate', label: 'Duplicate', run: () => actions.clone([id]) },
    { type: 'item', key: 'copy', label: 'Copy', run: () => actions.copy([id]) },
    { type: 'separator', key: 'order' },
    { type: 'item', key: 'front', label: 'Bring to front', run: () => actions.reorder([id], 'front') },
    { type: 'item', key: 'back', label: 'Send to back', run: () => actions.reorder([id], 'back') },
    { type: 'separator', key: 'show' },
    { type: 'header', key: 'showOn', label: 'Show on' },
    ...SHOW_ON_PRESETS.map((p): ToolbarMoreEntry => {
      const values = showOnPreset(showOn.kind, p.id);
      return { type: 'item', key: p.id, label: p.label, checked: current === p.id, disabled: !values, run: () => values && showOn.apply(values) };
    }),
    { type: 'separator', key: 'sync' },
    { type: 'header', key: 'syncHeader', label: 'Sync' },
    ...SCOPE_CHOICES.map((c): ToolbarMoreEntry => ({ type: 'item', key: `sync-${c.kind}`, label: c.label, checked: scope === c.kind, run: () => actions.setScope(id, c.kind) })),
    { type: 'separator', key: 'end' },
    { type: 'item', key: 'hide', label: 'Hide', run: () => actions.setHidden([id], true) },
  ];
}
