/** The rail's Remove menu: what each item would remove, its label, and what choosing it does. */

export type RemoveKind = 'tools' | 'indicators' | 'onChart' | 'offChart' | 'all';

/** What the chart holds now. An indicator is off-chart when it has a sub pane, else on-chart. */
export interface RemoveTargets {
  /** Drawings of the chart's source. */
  drawingCount: number;
  indicatorIds: readonly string[];
  /** Ids with a sub pane in the pane registry. */
  subPaneIds: Iterable<string>;
}

export interface RemoveCounts {
  tools: number;
  indicators: number;
  onChart: number;
  offChart: number;
}

export interface RemoveItem {
  kind: RemoveKind;
  label: string;
  disabled: boolean;
}

function split({ indicatorIds, subPaneIds }: RemoveTargets) {
  const sub = new Set(subPaneIds);
  return {
    indicators: [...indicatorIds],
    onChart: indicatorIds.filter((id) => !sub.has(id)),
    offChart: indicatorIds.filter((id) => sub.has(id)),
  };
}

export function removeCounts(targets: RemoveTargets): RemoveCounts {
  const ids = split(targets);
  return { tools: targets.drawingCount, indicators: ids.indicators.length, onChart: ids.onChart.length, offChart: ids.offChart.length };
}

const plural = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`;

/** The menu's items in order. */
export function removeItems(c: RemoveCounts): RemoveItem[] {
  const item = (kind: RemoveKind, n: number, noun: string): RemoveItem => ({ kind, label: `Remove ${plural(n, noun)}`, disabled: n === 0 });
  return [
    item('tools', c.tools, 'Tool'),
    item('indicators', c.indicators, 'Indicator'),
    item('onChart', c.onChart, 'On-chart Indicator'),
    item('offChart', c.offChart, 'Off-chart Indicator'),
    { kind: 'all', label: 'Remove All', disabled: c.tools === 0 && c.indicators === 0 },
  ];
}

export interface RemoveActions {
  confirm(message: string): boolean;
  /** Removes every drawing as one undo step; asks first unless `confirm` is false. */
  removeDrawings(opts?: { confirm: boolean }): void;
  removeIndicators(ids: string[]): void;
}

/**
 * Runs one item. Indicator removals cannot be undone, so they ask first; "Remove All" asks once for both;
 * "Tools" leaves the asking to the drawings' own confirm.
 */
export function performRemove(kind: RemoveKind, targets: RemoveTargets, actions: RemoveActions): void {
  if (kind === 'tools') {
    actions.removeDrawings();
    return;
  }
  const ids = split(targets)[kind === 'all' ? 'indicators' : kind];
  const drawings = kind === 'all' ? targets.drawingCount : 0;
  if (ids.length === 0 && drawings === 0) return;
  const what = [drawings > 0 ? plural(drawings, 'drawing') : '', ids.length > 0 ? plural(ids.length, 'indicator') : ''].filter(Boolean).join(' and ');
  if (!actions.confirm(`Remove ${what} from this chart?`)) return;
  if (drawings > 0) actions.removeDrawings({ confirm: false });
  if (ids.length > 0) actions.removeIndicators(ids);
}
