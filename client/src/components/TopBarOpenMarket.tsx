import type { Ref } from 'react';
import { APP_VERSION } from '../lib/constants';
import { topBarOmSlots } from '../lib/topBarSlots';
import { IS_MAC } from '../lib/layoutKeys';
import { keyCap } from '../lib/shortcuts';
import { AlarmIcon, BellIcon, GearIcon, IndicatorIcon, PersonIcon, SearchIcon } from './Icons';
import { AppearanceMenu } from './AppearanceMenu';
import { ChartRangeControl } from './ChartRangeControl';
import { ConnectionStatus } from './ConnectionStatus';
import { IntervalPicker } from './IntervalPicker';
import { LayoutDialogs } from './LayoutDialogs';
import { LayoutMenu } from './LayoutMenu';
import { LayoutTabs } from './LayoutTabs';
import { LayoutPicker } from './LayoutPicker';
import { PanelOpener, PanelsMenu, type PanelOpenersProps } from './PanelOpeners';
import { SymbolSearch } from './SymbolSearch';
import { TapeToggle } from './TapeToggle';
import { TradeButton } from './trading/TradeButton';
import { useStore } from '../state/store';
import { TopBarData } from './TopBarData';
import { TopBarMore, TopBarPopover } from './TopBarMore';
import { BRAND_TITLE, BrandMark, GitHubLink, HelpLink, UndoRedoButtons, type TopBarControls } from './topBarControls';

const paletteCaps = `${keyCap('Mod', IS_MAC)} K`;

/** Opens the indicator browser, and says how many studies the active chart has (there is no limit). */
export function IndicatorsButton({ count, compact, onOpen }: { count: number; compact: boolean; onOpen: () => void }) {
  return (
    <button
      type="button"
      className={`ghost tb-opener tb-opener-indicators${compact ? ' icon' : ''}`}
      title={`Indicators - ${count} on this chart`}
      aria-label="Indicators"
      aria-haspopup="dialog"
      onClick={(e) => {
        // Safari does not focus a clicked button; the browser gives the focus back to it.
        e.currentTarget.focus();
        onOpen();
      }}
    >
      <IndicatorIcon />
      {!compact && <span className="btn-label">Indicators</span>}
      {count > 0 && <span className={compact ? 'badge' : 'tb-count'}>{count}</span>}
    </button>
  );
}

/**
 * The OpenMarket top of the app: a global nav row over a chart toolbar row (docs/spikes/openmarket-theme/tokens.md, "Frame
 * layout" and the placement map). The controls come from the shared hook; what folds into More is `topBarOmSlots`.
 *
 * OpenMarket has Undo, Redo, GitHub, Range, the connection light and Help in `AppFooter`. The Flat look has no footer, so
 * they are here: Undo, Redo and Range on the toolbar row (in More on a phone), the connection light on the nav row, and
 * Help and GitHub in the profile menu. Range is keyed by the active chart, so a draft is never applied to another one.
 */
export function TopBarOpenMarket({
  controls: c,
  onOpenInbox,
  onOpenAlerts,
  alertsRef,
  onOpenSettings,
  onOpenPalette,
  pineToggleRef,
  panels,
}: {
  controls: TopBarControls;
  onOpenInbox: () => void;
  onOpenAlerts: () => void;
  alertsRef?: Ref<HTMLButtonElement>;
  onOpenSettings: () => void;
  onOpenPalette: () => void;
  pineToggleRef?: Ref<HTMLButtonElement>;
  panels: PanelOpenersProps;
}) {
  const openIndicatorBrowser = useStore((s) => s.openIndicatorBrowser);
  const look = useStore((s) => s.appLook);
  const activeChartId = useStore((s) => s.activeChartId);
  const flat = look === 'flat';
  const slots = topBarOmSlots(c.viewportW, look);
  const { toolbar, more } = slots;
  /** Below the compact tier the openers are icon-only. */
  const compact = c.tier === 'narrow' || c.tier === 'tiny';
  /** A phone's nav row has no room for the tab strip: the layout menu lists the tabs there. */
  const phone = c.tier === 'tiny';
  return (
    <>
      <div className="topbar-nav">
        <div className="brand" title={BRAND_TITLE}>
          <span className="brand-logo">
            <BrandMark size={20} />
          </span>
          <span className="brand-name">Vost</span>
        </div>
        <LayoutMenu named={phone} />
        {!phone && <LayoutTabs />}
        <LayoutDialogs />
        <div className="topbar-nav-right">
          <button
            type="button"
            className={`ghost palette-box${compact ? ' icon' : ''}`}
            title={`Search or ask anything (${paletteCaps})`}
            aria-label="Search or ask anything"
            aria-haspopup="dialog"
            onClick={(e) => {
              // Safari does not focus a clicked button; the palette gives the focus back to it.
              e.currentTarget.focus();
              onOpenPalette();
            }}
          >
            <SearchIcon />
            {!compact && (
              <>
                <span className="palette-box-text">Search or ask anything</span>
                <kbd className="kbd">{paletteCaps}</kbd>
              </>
            )}
          </button>
          {flat && <ConnectionStatus />}
          <TradeButton />
          <button className="ghost icon inbox-btn" onClick={onOpenInbox} title="Inbox (messages and errors)" aria-label="Inbox">
            <BellIcon />
            {c.unread > 0 && <span className="inbox-badge">{c.unread > 99 ? '99+' : c.unread}</span>}
          </button>
          <TopBarPopover label="Menu" title="Settings and Import CSV" icon={<PersonIcon />} align="right" wrapClass="topbar-popwrap topbar-profile" className="profile-menu">
            {(close) => (
              <>
                <div className="more-row">
                  <button
                    onClick={() => {
                      close();
                      onOpenSettings();
                    }}
                    title="Vost settings"
                  >
                    <GearIcon />
                    Settings
                  </button>
                </div>
                <div className="more-row">{c.importButton(close)}</div>
                {flat && (
                  <>
                    <div className="more-row">
                      <HelpLink label onClick={() => close(true)} />
                    </div>
                    <div className="more-row">
                      <GitHubLink label onClick={() => close(true)} />
                    </div>
                  </>
                )}
                <AppearanceMenu close={close} />
              </>
            )}
          </TopBarPopover>
        </div>
      </div>
      <div className="topbar-toolbar">
        <div className="topbar-scroll">
          <div className="topbar-symbol">
            <SymbolSearch />
            {toolbar.provider && c.providerSelect}
          </div>
          <TapeToggle />
          <IntervalPicker />
          {toolbar.chartType && c.chartTypeMenu()}
          <div className="topbar-chart-controls">
            <LayoutPicker />
          </div>
          <IndicatorsButton count={c.studyCount} compact={compact} onOpen={openIndicatorBrowser} />
          <PanelOpener section="options" label="Options" compact={compact} {...panels} />
          <PanelOpener section="objects" label="Layers" compact={compact} {...panels} />
          {toolbar.range && <ChartRangeControl key={activeChartId} />}
        </div>
        <div className="topbar-pinned">
          {toolbar.undo && <UndoRedoButtons />}
          <TopBarData />
          <PanelOpener section="watchlist" label="Watchlist" compact {...panels} />
          {toolbar.live && c.liveButton}
          {toolbar.replay && c.replayButton(undefined, true)}
          <button
            ref={pineToggleRef}
            className={`pine-toggle${c.pineOpen ? ' active' : ''}`}
            aria-pressed={c.pineOpen}
            aria-label="Pine Editor"
            title="Pine Editor"
            onClick={c.togglePineEditor}
          >
            <span aria-hidden="true">{'{ }'}</span>
            {c.tier === 'full' && <span className="btn-label">Pine Editor</span>}
            {c.pineRunning && <span className="spinner" />}
            {c.pineCount > 0 && <span className="badge">{c.pineCount}</span>}
          </button>
          <button ref={alertsRef} className="ghost icon inbox-btn" onClick={onOpenAlerts} title="Alerts" aria-label="Alerts">
            <AlarmIcon />
            {c.activeAlerts > 0 && <span className="inbox-badge alerts-badge" data-testid="alerts-badge">{c.activeAlerts > 99 ? '99+' : c.activeAlerts}</span>}
          </button>
          <PanelsMenu compact={compact} {...panels} />
          {slots.showMore && (
            <TopBarMore>
              {(close) => (
                <>
                  {more.version && (
                    <div className="more-row more-version">
                      <span className="brand-name-plain">Vost</span> <span className="muted-2">v{APP_VERSION}</span>
                    </div>
                  )}
                  {more.provider && (
                    <div className="more-row">
                      <span className="more-label">Provider</span>
                      {c.providerSelect}
                    </div>
                  )}
                  {more.chartType && (
                    <div className="more-row">
                      <span className="more-label">Chart type</span>
                      {c.chartTypeMenu(close)}
                    </div>
                  )}
                  {more.live && c.liveButton && (
                    <div className="more-row">
                      <span className="more-label">Live</span>
                      {c.liveButton}
                    </div>
                  )}
                  {more.replay && (
                    <div className="more-row">
                      <span className="more-label">Replay</span>
                      {c.replayButton(close)}
                    </div>
                  )}
                  {more.undo && (
                    <div className="more-row">
                      <span className="more-label">Undo</span>
                      <span className="more-undo">
                        <UndoRedoButtons />
                      </span>
                    </div>
                  )}
                  {more.range && (
                    <div className="more-row">
                      <span className="more-label">Range</span>
                      <ChartRangeControl key={activeChartId} />
                    </div>
                  )}
                </>
              )}
            </TopBarMore>
          )}
        </div>
      </div>
    </>
  );
}
