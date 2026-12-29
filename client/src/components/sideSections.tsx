import type { ReactNode } from 'react';
import { useStore, type SidePanelSection } from '../state/store';
import { railClick, railPressed } from '../lib/sideRail';
import { AlarmIcon, ChatIcon, DatabaseIcon, IndicatorIcon, LayersIcon, ListIcon, OptionsIcon, OrderbookIcon } from './Icons';

export interface SideSection {
  id: SidePanelSection;
  name: string;
  icon: ReactNode;
}

/** The side panel's sections, in the order the openers list them. */
export const SIDE_SECTIONS: readonly SideSection[] = [
  { id: 'watchlist', name: 'Watchlist', icon: <ListIcon /> },
  { id: 'data', name: 'Data and library', icon: <DatabaseIcon /> },
  { id: 'indicators', name: 'Indicators', icon: <IndicatorIcon /> },
  { id: 'options', name: 'Options', icon: <OptionsIcon /> },
  { id: 'orderbook', name: 'Orderbook', icon: <OrderbookIcon /> },
  { id: 'objects', name: 'Object tree', icon: <LayersIcon /> },
  { id: 'alerts', name: 'Alerts', icon: <AlarmIcon /> },
  { id: 'assistant', name: 'Assistant', icon: <ChatIcon /> },
];

export interface RailDrawer {
  open: boolean;
  onOpen: (opener: HTMLButtonElement) => void;
}

/**
 * The side panel openers' state and click, shared by the toolbar openers and the Panels menu. On desktop a click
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
