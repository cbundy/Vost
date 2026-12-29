import { useId, type MutableRefObject } from 'react';
import { PanelRightIcon } from './Icons';
import { panelGroups } from '../lib/panelGroups';
import { SIDE_SECTIONS, useRail, type RailDrawer } from './sideSections';
import { TopBarPopover } from './TopBarMore';
import type { SidePanelSection } from '../state/store';

/** The chart toolbar's ways into the side panel (docs/spikes/openmarket-theme/tokens.md, "Placement map"). */
export interface PanelOpenersProps {
  /** Set on narrow screens, where the panel is a drawer. */
  drawer?: RailDrawer;
  /** The Panels button, which takes the focus when the desktop panel is closed from its header. */
  triggerRef: MutableRefObject<HTMLButtonElement | null>;
}

/** One toolbar button that opens the panel on a section: Options, Layers (the Object tree) or the Watchlist toggle. */
export function PanelOpener({ section, label, compact, drawer }: PanelOpenersProps & { section: SidePanelSection; label: string; compact: boolean }) {
  const rail = useRail(drawer);
  const sec = SIDE_SECTIONS.find((s) => s.id === section)!;
  const pressed = rail.pressed(section);
  // The accessible name is the section's, after the visible word where the two differ, so a voice command finds it.
  const name = label === sec.name ? sec.name : `${label}: ${sec.name}`;
  return (
    <button
      type="button"
      className={`ghost tb-opener tb-opener-${section}${compact ? ' icon' : ''}${pressed ? ' active' : ''}`}
      title={name}
      aria-label={name}
      aria-pressed={pressed}
      {...rail.popupProps}
      onClick={(e) => rail.click(section, e.currentTarget)}
    >
      {sec.icon}
      {!compact && <span className="btn-label">{label}</span>}
    </button>
  );
}

/** The Panels button and its menu of the side panel sections, under headings in two columns. */
export function PanelsMenu({ compact, drawer, triggerRef }: PanelOpenersProps & { compact: boolean }) {
  const rail = useRail(drawer);
  const headingId = useId();

  const row = (id: SidePanelSection, close: () => void) => {
    const sec = SIDE_SECTIONS.find((s) => s.id === id)!;
    return (
      <button
        key={id}
        type="button"
        className="ghost tb-panels-row"
        aria-pressed={rail.pressed(id)}
        {...rail.popupProps}
        onClick={() => {
          close();
          // The row goes away with the menu, so the Panels button holds the focus and gets it back from a drawer.
          const trigger = triggerRef.current!;
          trigger.focus();
          rail.click(id, trigger);
        }}
      >
        <span className="tb-panels-glyph">{sec.icon}</span>
        {sec.name}
      </button>
    );
  };

  return (
    <TopBarPopover
      label="Panels"
      icon={
        <>
          <PanelRightIcon />
          {!compact && <span className="btn-label">Panels</span>}
        </>
      }
      align="right"
      wrapClass="topbar-popwrap tb-panels"
      className="tb-panels-menu"
      buttonClassName={compact ? 'tb-panels-trigger icon' : 'tb-panels-trigger'}
      buttonRef={triggerRef}
    >
      {(close) =>
        panelGroups(SIDE_SECTIONS.map((s) => s.id)).map((column, i) => (
          <div key={i} className="tb-panels-col">
            {column.map((group) => (
              <div key={group.id} className="tb-panels-group" role="group" aria-labelledby={`${headingId}-${group.id}`}>
                <div className="tb-panels-heading" id={`${headingId}-${group.id}`}>
                  {group.label}
                </div>
                {group.sections.map((id) => row(id, close))}
              </div>
            ))}
          </div>
        ))
      }
    </TopBarPopover>
  );
}
