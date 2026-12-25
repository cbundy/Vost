import type { ReactNode } from 'react';
import { useStore, type SidePanelSection } from '../state/store';
import { railClick, railPressed } from '../lib/sideRail';
import { ChatIcon, DatabaseIcon, IndicatorIcon, LayersIcon, ListIcon } from './Icons';

export interface SideSection {
  id: SidePanelSection;
  name: string;
  icon: ReactNode;
}

/** The side panel's sections in rail order. */
export const SIDE_SECTIONS: readonly SideSection[] = [
  { id: 'watchlist', name: 'Watchlist', icon: <ListIcon /> },
  { id: 'data', name: 'Data and library', icon: <DatabaseIcon /> },
  { id: 'indicators', name: 'Indicators', icon: <IndicatorIcon /> },
  { id: 'objects', name: 'Object tree', icon: <LayersIcon /> },
  { id: 'assistant', name: 'Assistant', icon: <ChatIcon /> },
];

export interface RailDrawer {
  open: boolean;
  onOpen: (opener: HTMLButtonElement) => void;
}

/**
 * The side panel openers' state and click, shared by the rail and the OpenMarket toolbar openers. On desktop a click
 * picks the panel's section and collapses the panel on the active one; on narrow screens (`drawer` set) it opens the
 * drawer on that section.
 */
export function useRail(drawer?: RailDrawer) {
  const active = useStore((s) => s.sidePanel);
  const collapsed = useStore((s) => s.sidePanelCollapsed);
  const setSidePanel = useStore((s) => s.setSidePanel);
  const setCollapsed = useStore((s) => s.setSidePanelCollapsed);
  const mode = drawer ? 'drawer' : 'panel';
  const state = { active, collapsed, drawerOpen: drawer?.open };

  return {
    pressed: (id: SidePanelSection) => railPressed(mode, state, id),
    popupProps: drawer ? { 'aria-haspopup': 'dialog' as const, 'aria-controls': 'sidebar', 'aria-expanded': drawer.open } : {},
    /** `opener` is the button the drawer gives focus back to when it closes. */
    click: (id: SidePanelSection, opener: HTMLButtonElement) => {
      const r = railClick(mode, state, id);
      setSidePanel(r.section);
      if (r.openDrawer) drawer?.onOpen(opener);
      else setCollapsed(r.collapsed);
    },
  };
}

/** The slim icon rail at the right edge (Classic; OpenMarket has the openers in the chart toolbar instead). */
export function SideRail({ drawer }: { drawer?: RailDrawer }) {
  const rail = useRail(drawer);

  return (
    <div className="side-rail" role="toolbar" aria-label="Side panel" aria-orientation="vertical">
      {SIDE_SECTIONS.map((sec) => {
        const pressed = rail.pressed(sec.id);
        return (
          <button
            key={sec.id}
            type="button"
            className={`ghost icon rail-btn${pressed ? ' active' : ''}`}
            title={sec.name}
            aria-label={sec.name}
            aria-pressed={pressed}
            {...rail.popupProps}
            onClick={(e) => rail.click(sec.id, e.currentTarget)}
          >
            {sec.icon}
          </button>
        );
      })}
    </div>
  );
}
