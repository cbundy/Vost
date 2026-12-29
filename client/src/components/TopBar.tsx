import type { Ref } from 'react';
import { SettingsDialog, type SettingsPageId } from './SettingsDialog';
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
  settings,
  onOpenSettings,
  onCloseSettings,
  onOpenPalette,
}: {
  onImportCsv: () => void;
  onOpenInbox: () => void;
  onOpenAlerts: () => void;
  alertsRef?: Ref<HTMLButtonElement>;
  pineToggleRef?: Ref<HTMLButtonElement>;
  /** The side panel openers, which the top bar holds. */
  panels: PanelOpenersProps;
  /** The open Settings dialog and the page it was asked for; null while closed. It renders here, under the top bar's styles. */
  settings: { page?: SettingsPageId } | null;
  onOpenSettings: () => void;
  onCloseSettings: () => void;
  onOpenPalette: () => void;
}) {
  const c = useTopBarControls({ onImportCsv, onOpenInbox });

  return (
    <header className="topbar topbar-om">
      <TopBarOpenMarket
        controls={c}
        onOpenInbox={onOpenInbox}
        onOpenAlerts={onOpenAlerts}
        alertsRef={alertsRef}
        onOpenSettings={onOpenSettings}
        onOpenPalette={onOpenPalette}
        pineToggleRef={pineToggleRef}
        panels={panels}
      />
      {settings && <SettingsDialog onClose={onCloseSettings} initialPage={settings.page} request={settings} />}
    </header>
  );
}
