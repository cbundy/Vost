import { Fragment, useState, type Ref } from 'react';
import { APP_VERSION } from '../lib/constants';
import { useActiveTheme } from '../lib/theme';
import { UNDO_IN_MORE_MAX } from '../lib/topBarSlots';
import { IntervalDialog } from './IntervalDialog';
import { ChartRangeControl } from './ChartRangeControl';
import { BellIcon, GearIcon, InboxIcon } from './Icons';
import { ConnectionStatus } from './ConnectionStatus';
import { LayoutDialogs } from './LayoutDialogs';
import { LayoutMenu } from './LayoutMenu';
import { LayoutPicker } from './LayoutPicker';
import { SettingsDialog } from './SettingsDialog';
import { SymbolSearch } from './SymbolSearch';
import { TradeButton } from './trading/TradeButton';
import { TopBarData } from './TopBarData';
import { TopBarMore } from './TopBarMore';
import { TopBarOpenMarket } from './TopBarOpenMarket';
import type { PanelOpenersProps } from './PanelOpeners';
import { BRAND_TITLE, BrandMark, useTopBarControls } from './topBarControls';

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
  /** The side panel openers, which only the OpenMarket layout puts in the top bar. */
  panels: PanelOpenersProps;
}) {
  const openMarket = useActiveTheme() === 'openmarket';
  // The dialogs' state lives here, above the layout branch, so a theme switch made inside Settings does not close it.
  const [intervalOpen, setIntervalOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const c = useTopBarControls({ onImportCsv, onOpenInbox, onAddInterval: () => setIntervalOpen(true) });
  const { tier, viewportW, provider, source, pickerEntries, providerSelect, timeframeSelect, liveButton, replayButton, undoButtons, importButton, githubLink, helpLink, helpMoreLink } = c;
  const { unread, activeAlerts, pineOpen, pineCount, pineRunning, togglePineEditor } = c;
  const providerInMore = tier === 'narrow' || tier === 'tiny';
  const importInMore = tier !== 'full';
  /** Undo and Redo sit in the More menu once the row has no room for them (a tablet and below). */
  const undoInMore = viewportW <= UNDO_IN_MORE_MAX;

  const classic = (
    <>
      <LayoutPicker />
      {!providerInMore && <LayoutMenu />}
      <LayoutDialogs />
      <div className="brand" title={BRAND_TITLE}>
        <span className="brand-logo">
          <BrandMark size={16} />
        </span>
        <span className="brand-name">Vost</span>
      </div>

      <div className="topbar-sep" />

      {!providerInMore && providerSelect}

      <SymbolSearch />

      {timeframeSelect}

      <TopBarData />

      {!providerInMore && liveButton}

      {!providerInMore && replayButton()}

      {!undoInMore && undoButtons}

      <ConnectionStatus />

      <div className="topbar-right">
        <TradeButton />
        <button className="ghost icon inbox-btn" onClick={onOpenInbox} title="Inbox (messages and errors)" aria-label="Inbox">
          <InboxIcon />
          {unread > 0 && <span className="inbox-badge">{unread > 99 ? '99+' : unread}</span>}
        </button>
        <button
          ref={pineToggleRef}
          className={`pine-toggle${pineOpen ? ' active' : ''}`}
          aria-pressed={pineOpen}
          aria-label="Pine Editor"
          title="Pine Editor"
          onClick={togglePineEditor}
        >
          <span aria-hidden="true">{'{ }'}</span>
          {tier === 'full' && <span className="btn-label">Pine Editor</span>}
          {pineRunning && <span className="spinner" />}
          {pineCount > 0 && <span className="badge">{pineCount}</span>}
        </button>
        <button className="ghost icon inbox-btn" onClick={onOpenAlerts} title="Alerts" aria-label="Alerts">
          <BellIcon />
          {activeAlerts > 0 && <span className="inbox-badge alerts-badge" data-testid="alerts-badge">{activeAlerts > 99 ? '99+' : activeAlerts}</span>}
        </button>
        {!importInMore && importButton()}
        {!importInMore && githubLink}
        {importInMore && (
          <TopBarMore>
            {(close) => (
              <>
                {tier === 'tiny' && (
                  <div className="more-row more-version">
                    <span className="brand-name-plain">Vost</span> <span className="muted-2">v{APP_VERSION}</span>
                  </div>
                )}
                {providerInMore && (
                  <div className="more-row more-layout">
                    <span className="more-label">Layout</span>
                    <LayoutMenu inline onDone={close} />
                  </div>
                )}
                {providerInMore && (
                  <div className="more-row">
                    <span className="more-label">Provider</span>
                    {providerSelect}
                  </div>
                )}
                {providerInMore && (
                  <div className="more-row">
                    <span className="more-label">Range</span>
                    <ChartRangeControl />
                  </div>
                )}
                {providerInMore && liveButton && (
                  <div className="more-row">
                    <span className="more-label">Live</span>
                    {liveButton}
                  </div>
                )}
                {providerInMore && (
                  <div className="more-row">
                    <span className="more-label">Replay</span>
                    {replayButton(close)}
                  </div>
                )}
                {undoInMore && (
                  <div className="more-row">
                    <span className="more-label">Undo</span>
                    {undoButtons}
                  </div>
                )}
                <div className="more-row">{importButton(close)}</div>
                <div className="more-row">{githubLink}</div>
                {tier === 'tiny' && (
                  <div className="more-row">
                    {helpMoreLink}
                  </div>
                )}
              </>
            )}
          </TopBarMore>
        )}
        {tier !== 'tiny' && helpLink}
        <button className="ghost icon inbox-btn" onClick={() => setSettingsOpen(true)} title="Vost settings" aria-label="Settings">
          <GearIcon />
        </button>
      </div>
    </>
  );

  return (
    <header className={openMarket ? 'topbar topbar-om' : 'topbar'}>
      {openMarket ? (
        <TopBarOpenMarket
          key="openmarket"
          controls={c}
          onOpenInbox={onOpenInbox}
          onOpenAlerts={onOpenAlerts}
          onOpenSettings={() => setSettingsOpen(true)}
          pineToggleRef={pineToggleRef}
          panels={panels}
        />
      ) : (
        <Fragment key="classic">{classic}</Fragment>
      )}
      {settingsOpen && <SettingsDialog onClose={() => setSettingsOpen(false)} />}
      {intervalOpen && <IntervalDialog provider={provider} entries={pickerEntries} source={source} onClose={() => setIntervalOpen(false)} />}
    </header>
  );
}
