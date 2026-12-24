import type { Ref } from 'react';
import { APP_VERSION } from '../lib/constants';
import { topBarOmSlots } from '../lib/topBarSlots';
import { ChartRangeControl } from './ChartRangeControl';
import { ConnectionStatus } from './ConnectionStatus';
import { AlarmIcon, BellIcon, GearIcon, PersonIcon } from './Icons';
import { LayoutDialogs } from './LayoutDialogs';
import { LayoutMenu } from './LayoutMenu';
import { LayoutPicker } from './LayoutPicker';
import { PanelOpener, PanelsMenu, type PanelOpenersProps } from './PanelOpeners';
import { SymbolSearch } from './SymbolSearch';
import { TopBarData } from './TopBarData';
import { TopBarMore, TopBarPopover } from './TopBarMore';
import { BRAND_TITLE, BrandMark, type TopBarControls } from './topBarControls';

/**
 * The OpenMarket top of the app: a global nav row over a chart toolbar row (docs/spikes/openmarket-theme/tokens.md, "Frame
 * layout" and the placement map). The controls come from the shared hook; what folds into More is `topBarOmSlots`.
 */
export function TopBarOpenMarket({
  controls: c,
  onOpenInbox,
  onOpenAlerts,
  onOpenSettings,
  pineToggleRef,
  panels,
}: {
  controls: TopBarControls;
  onOpenInbox: () => void;
  onOpenAlerts: () => void;
  onOpenSettings: () => void;
  pineToggleRef?: Ref<HTMLButtonElement>;
  panels: PanelOpenersProps;
}) {
  const slots = topBarOmSlots(c.viewportW);
  const { toolbar, footerBound, more } = slots;
  /** Below the compact tier the openers are icon-only. */
  const compact = c.tier === 'narrow' || c.tier === 'tiny';
  return (
    <>
      <div className="topbar-nav">
        <div className="brand" title={BRAND_TITLE}>
          <span className="brand-logo">
            <BrandMark size={20} />
          </span>
          <span className="brand-name">Vost</span>
        </div>
        <LayoutMenu />
        <LayoutDialogs />
        <div className="topbar-nav-right">
          <button className="ghost icon inbox-btn" onClick={onOpenInbox} title="Inbox (messages and errors)" aria-label="Inbox">
            <BellIcon />
            {c.unread > 0 && <span className="inbox-badge">{c.unread > 99 ? '99+' : c.unread}</span>}
          </button>
          <TopBarPopover label="Menu" title="Settings and Import CSV" icon={<PersonIcon />} align="right" wrapClass="topbar-popwrap topbar-profile">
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
          {c.timeframeSelect}
          <div className="topbar-chart-controls">
            <LayoutPicker />
          </div>
          <PanelOpener section="indicators" label="Indicators" compact={compact} {...panels} />
          <PanelOpener section="objects" label="Layers" compact={compact} {...panels} />
        </div>
        <div className="topbar-pinned">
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
          <button className="ghost icon inbox-btn" onClick={onOpenAlerts} title="Alerts" aria-label="Alerts">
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
                  {more.range && (
                    <div className="more-row">
                      <span className="more-label">Range</span>
                      <ChartRangeControl />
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
                      {c.undoButtons}
                    </div>
                  )}
                  {more.github && <div className="more-row">{c.githubLink}</div>}
                  {more.help && <div className="more-row">{c.helpMoreLink}</div>}
                </>
              )}
            </TopBarMore>
          )}
        </div>
        {/* The controls the footer takes over (a later change lifts this group whole): Undo, Redo, the connection light, GitHub and Help. */}
        <div className="topbar-footer-bound">
          {footerBound.undo && c.undoButtons}
          <ConnectionStatus />
          {footerBound.github && c.githubLink}
          {footerBound.help && c.helpLink}
        </div>
      </div>
    </>
  );
}
