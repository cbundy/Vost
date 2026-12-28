import { useState, type Ref } from 'react';
import { IntervalDialog } from './IntervalDialog';
import { SettingsDialog } from './SettingsDialog';
import { TopBarOpenMarket } from './TopBarOpenMarket';
import type { PanelOpenersProps } from './PanelOpeners';
import { useTopBarControls } from './topBarControls';

export function TopBar({
  onImportCsv,
  onOpenInbox,
  onOpenAlerts,
  pineToggleRef,
  panels,
}: {
  onImportCsv: () => void;
  onOpenInbox: () => void;
  onOpenAlerts: () => void;
  pineToggleRef?: Ref<HTMLButtonElement>;
  /** The side panel openers, which the top bar holds. */
  panels: PanelOpenersProps;
}) {
  const [intervalOpen, setIntervalOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const c = useTopBarControls({ onImportCsv, onOpenInbox, onAddInterval: () => setIntervalOpen(true) });
  const { provider, source, pickerEntries } = c;

  return (
    <header className="topbar topbar-om">
      <TopBarOpenMarket
        controls={c}
        onOpenInbox={onOpenInbox}
        onOpenAlerts={onOpenAlerts}
        onOpenSettings={() => setSettingsOpen(true)}
        pineToggleRef={pineToggleRef}
        panels={panels}
      />
      {settingsOpen && <SettingsDialog onClose={() => setSettingsOpen(false)} />}
      {intervalOpen && <IntervalDialog provider={provider} entries={pickerEntries} source={source} onClose={() => setIntervalOpen(false)} />}
    </header>
  );
}
