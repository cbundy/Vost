import { OPTIONAL_DOCK_TABS, TRADING_TAB_LABEL } from '../../lib/dockTabs';
import { useStore } from '../../state/store';
import { DockPopover } from './DockPopover';

const Icon = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" aria-hidden="true">
    <path d="M2 4h6M12 4h2M2 8h2M8 8h6M2 12h7M13 12h1" />
    <circle cx="10" cy="4" r="1.6" />
    <circle cx="6" cy="8" r="1.6" />
    <circle cx="11" cy="12" r="1.6" />
  </svg>
);

export function ShowTabsMenu() {
  const shown = useStore((s) => s.dockShownTabs);
  const setShown = useStore((s) => s.setDockTabShown);
  return (
    <DockPopover label="Show tabs" title="Show tabs" className="ghost icon" popClass="tabs-menu" button={<Icon />}>
      {() => (
        <>
          <div className="dock-pop-head">Show tabs</div>
          {OPTIONAL_DOCK_TABS.map((t) => (
            <label key={t} className="dock-pop-check">
              <input type="checkbox" checked={shown.includes(t)} onChange={(e) => setShown(t, e.target.checked)} />
              {TRADING_TAB_LABEL[t]}
            </label>
          ))}
        </>
      )}
    </DockPopover>
  );
}
