import { useState, type Ref } from 'react';
import { SettingsDialog } from './SettingsDialog';
import { TopBarOpenMarket } from './TopBarOpenMarket';
import type { PanelOpenersProps } from './PanelOpeners';
import { useTopBarControls } from './topBarControls';

export function TopBar({
  onImportCsv,
  onOpenInbox,
  onOpenAlerts,
  alertsRef,
  pineToggleRef,
  panels,
}: {
  onImportCsv: () => void;
  onOpenInbox: () => void;
  onOpenAlerts: () => void;
  alertsRef?: Ref<HTMLButtonElement>;
  pineToggleRef?: Ref<HTMLButtonElement>;
  /** The side panel openers, which the top bar holds. */
  panels: PanelOpenersProps;
}) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const c = useTopBarControls({ onImportCsv, onOpenInbox });

  return (
    <header className="topbar topbar-om">
      <TopBarOpenMarket
        controls={c}
        onOpenInbox={onOpenInbox}
        onOpenAlerts={onOpenAlerts}
        alertsRef={alertsRef}
        onOpenSettings={() => setSettingsOpen(true)}
        pineToggleRef={pineToggleRef}
        panels={panels}
      />
      {settingsOpen && <SettingsDialog onClose={() => setSettingsOpen(false)} />}
    </header>
  );
}
