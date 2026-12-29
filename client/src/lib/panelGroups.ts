import type { SidePanelSection } from '../state/store';

export type PanelGroupId = 'lists' | 'flow' | 'stats' | 'news' | 'yours';

export interface PanelGroup {
  id: PanelGroupId;
  /** Shown upper-case. */
  label: string;
  sections: SidePanelSection[];
}

/** The Panels menu's headings by column, in OpenMarket's order (docs/spikes/openmarket-video/stills/1506-panels-menu.png). */
const COLUMNS: readonly (readonly Omit<PanelGroup, 'sections'>[])[] = [
  [
    { id: 'lists', label: 'Lists' },
    { id: 'flow', label: 'Order flow' },
    { id: 'stats', label: 'Stats' },
  ],
  [
    { id: 'news', label: 'News & chat' },
    { id: 'yours', label: 'Yours' },
  ],
];

/** A record, so a new section does not typecheck until it is placed. */
const GROUP_OF: Record<SidePanelSection, PanelGroupId> = {
  watchlist: 'lists',
  data: 'stats',
  indicators: 'yours',
  options: 'lists',
  orderbook: 'flow',
  objects: 'yours',
  alerts: 'yours',
  assistant: 'news',
};

/** The columns of headings with the given sections under them, in the input's order; a heading with none is dropped. */
export function panelGroups(sections: readonly SidePanelSection[]): PanelGroup[][] {
  return COLUMNS.map((column) =>
    column.map((group) => ({ ...group, sections: sections.filter((id) => GROUP_OF[id] === group.id) })).filter((group) => group.sections.length > 0),
  );
}
