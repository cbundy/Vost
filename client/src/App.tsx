import { useCallback, useEffect, useRef, useState } from 'react';
import { BottomDock } from './components/BottomDock';
import { ChartGrid } from './components/ChartGrid';
import { AlertPopup } from './components/AlertPopup';
import { AppFooter } from './components/AppFooter';
import { Inbox } from './components/Inbox';
import { IndicatorBrowser } from './components/IndicatorBrowser';
import { CsvImportModal } from './components/CsvImportModal';
import { DrawByHoldingIntro, introOpensAtStart } from './components/DrawByHoldingIntro';
import { PinePane } from './components/PinePane';
import { Sidebar } from './components/Sidebar';
import { Toasts } from './components/Toasts';
import { TopBar } from './components/TopBar';
import { CommandPalette } from './components/CommandPalette';
import type { SettingsPageId } from './components/SettingsDialog';
import type { CommandActions } from './lib/commands';
import { usePaletteKey } from './lib/paletteKey';
import { openPick } from './lib/providers/searchAll';
import { leaveLayout } from './state/layoutUi';
import { askAssistant } from './state/assistant';
import type { RailDrawer } from './components/sideSections';
import { Splitter } from './components/Splitter';
import { DRAWER_QUERY, PINE_DEFAULT, SIDEBAR_DEFAULT, clamp, frameSizes, pineLimits, sidebarLimits } from './lib/paneSizes';
import { useMediaQuery } from './lib/useMediaQuery';
import { takeBacktestHandoff } from './lib/backtestHandoff';
import { useViewportSize } from './lib/useViewportSize';
import { useHelpKey } from './lib/helpKey';
import { useAlerts } from './state/alerts';
import { alertTab, type Alert } from './lib/alerts';
import { useTrading } from './state/trading';
import { TradeDialogs } from './components/trading/TradeButton';
import { TradeConfirm } from './components/trading/TradeConfirm';
import { useFillSound } from './components/trading/useFillSound';
import { oneClick } from './lib/oneClick';
import { useStore } from './state/store';
import { ChartStoreProvider } from './state/chartContext';

export default function App() {
  useHelpKey();
  const activeChartId = useStore((s) => s.activeChartId);
  const chart = useStore((s) => s.charts[s.activeChartId]);
  const init = useStore((s) => s.init);
  const [csvOpen, setCsvOpen] = useState(false);
  const [inboxOpen, setInboxOpen] = useState(false);
  /** Closed until init() has applied the saved prefs, so it never flashes open while its switch is off. */
  const [introOpen, setIntroOpen] = useState(false);
  // The desktop panel's collapsed state is a saved pref; the narrow-screen drawer's open state is local.
  const panelCollapsed = useStore((s) => s.sidePanelCollapsed);
  const desktopSidebarOpen = !panelCollapsed;
  const [drawerOpen, setDrawerOpen] = useState(false);
  const isDrawer = useMediaQuery(DRAWER_QUERY);
  const openerRef = useRef<HTMLButtonElement | null>(null);
  const drawerShown = isDrawer && drawerOpen;

  const sidebarWidth = useStore((s) => s.sidebarWidth);
  const setSidebarWidth = useStore((s) => s.setSidebarWidth);
  const viewport = useViewportSize();
  const limits = sidebarLimits(viewport.width);
  const effectiveSidebar = clamp(sidebarWidth, limits.min, limits.max);
  // The Flat look has no footer: the top bar holds its controls.
  const appLook = useStore((s) => s.appLook);
  const frame = frameSizes(viewport.width, appLook);
  const setPanelCollapsed = useStore((s) => s.setSidePanelCollapsed);
  const panelsTriggerRef = useRef<HTMLButtonElement | null>(null);
  const collapsePanel = useCallback(() => {
    setPanelCollapsed(true);
    panelsTriggerRef.current?.focus();
  }, [setPanelCollapsed]);

  const pineOpen = useStore((s) => s.pineOpen);
  const pineWidth = useStore((s) => s.pineWidth);
  const setPineWidth = useStore((s) => s.setPineWidth);
  const closePineEditor = useStore((s) => s.closePineEditor);
  const pineToggleRef = useRef<HTMLButtonElement>(null);
  const pineLim = pineLimits(viewport.width, !isDrawer && desktopSidebarOpen ? effectiveSidebar : 0);
  const effectivePine = clamp(pineWidth, pineLim.min, pineLim.max);
  const closePine = useCallback(() => {
    closePineEditor();
    if (isDrawer) pineToggleRef.current?.focus();
  }, [closePineEditor, isDrawer]);

  useEffect(() => {
    if (!isDrawer) setDrawerOpen(false);
  }, [isDrawer]);

  const closeDrawer = useCallback(() => {
    setDrawerOpen(false);
    openerRef.current?.focus();
  }, []);

  const browserOpen = useStore((s) => s.indicatorBrowserOpen);
  /** Shows the Assistant section: the desktop panel, or the drawer, which gives the focus back to what holds it now. */
  const openAssistant = useCallback(() => {
    useStore.getState().setSidePanel('assistant');
    if (!isDrawer) return setPanelCollapsed(false);
    if (document.activeElement instanceof HTMLButtonElement) openerRef.current = document.activeElement;
    setDrawerOpen(true);
  }, [isDrawer, setPanelCollapsed]);
  // Every way into alerts: the side panel's Alerts section, on the create view when a level is given (the chart menu's
  // "Add alert at"), else on the list, on the tab that holds `alert` when one is named (the popup).
  const setSidePanel = useStore((s) => s.setSidePanel);
  const alertsButtonRef = useRef<HTMLButtonElement>(null);
  const openAlerts = useCallback(
    ({ level, alert }: { level?: number; alert?: Alert } = {}) => {
      const alerts = useAlerts.getState();
      if (level !== undefined) alerts.openCreate(level);
      else alerts.showList(alert && alertTab(alerts.alerts.find((a) => a.id === alert.id) ?? alert));
      setSidePanel('alerts');
      if (!isDrawer) return setPanelCollapsed(false);
      // The popup and the menu item are gone once used: the top bar's Alerts button gets the focus back.
      if (!drawerShown) openerRef.current = alertsButtonRef.current;
      setDrawerOpen(true);
    },
    [isDrawer, drawerShown, setSidePanel, setPanelCollapsed],
  );

  const [settings, setSettings] = useState<{ page?: SettingsPageId } | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  /** What had the focus when the palette opened: it gets it back, before a picked command moves it on. */
  const paletteOpener = useRef<HTMLElement | null>(null);
  const openPalette = () => {
    paletteOpener.current = document.activeElement as HTMLElement | null;
    setPaletteOpen(true);
  };
  const closePalette = () => {
    setPaletteOpen(false);
    paletteOpener.current?.focus();
  };
  usePaletteKey(() => (paletteOpen ? closePalette() : openPalette()));

  /** What a command shows must not open behind a dialog or the drawer. */
  const uncover = () => {
    setSettings(null);
    setInboxOpen(false);
    setCsvOpen(false);
    setIntroOpen(false);
    setDrawerOpen(false);
    useStore.getState().closeIndicatorBrowser();
  };
  const paletteActions: CommandActions = {
    openMarket: (pick) => {
      uncover();
      openPick(chart.getState(), pick);
    },
    pickTool: (key) => {
      uncover();
      chart.getState().requestTool(key);
    },
    openSettings: (page) => {
      uncover();
      setSettings({ page });
    },
    openLink: (href) => void window.open(href, '_blank', 'noopener'),
    openLayout: (id) => {
      uncover();
      leaveLayout(() => useStore.getState().openLayout(id));
    },
    openAlerts: () => {
      uncover();
      openAlerts();
    },
    toggleReplay: () => {
      uncover();
      const st = chart.getState();
      if (st.replay) st.exitReplay();
      else st.startReplayPick();
    },
    openPineEditor: () => {
      uncover();
      const app = useStore.getState();
      if (!app.pineOpen) app.togglePineEditor();
    },
    openAssistant: () => {
      uncover();
      openAssistant();
    },
    ask: (text) => {
      uncover();
      openAssistant();
      askAssistant(text);
    },
  };

  useEffect(() => {
    init();
    setIntroOpen(introOpensAtStart(useStore.getState().drawByHoldingIntro));
    const taken = takeBacktestHandoff();
    if (!taken) return;
    if (taken.handoff) useStore.getState().applyBacktestHandoff(taken.handoff);
    else useStore.getState().pushToast('error', 'This strategy maker link could not be read.');
  }, [init]);

  useEffect(() => {
    useAlerts.getState().start();
    return () => useAlerts.getState().stop();
  }, []);

  useFillSound();
  // Created at start, so that input in this tab holds off the one-click pause of every tab.
  useEffect(() => void oneClick(), []);

  useEffect(() => {
    useTrading.getState().start();
    return () => useTrading.getState().stop();
  }, []);

  const railDrawer: RailDrawer | undefined = isDrawer
    ? { open: drawerShown, onOpen: (btn) => { openerRef.current = btn; setDrawerOpen(true); } }
    : undefined;

  return (
    <ChartStoreProvider store={chart}>
      <div className="app" style={{ ['--sidebar-width' as string]: `${effectiveSidebar}px`, ['--pine-width' as string]: `${effectivePine}px` }}>
        <TopBar onImportCsv={() => setCsvOpen(true)}
          pineToggleRef={pineToggleRef}
          onOpenInbox={() => setInboxOpen(true)}
          onOpenAlerts={() => openAlerts()}
          alertsRef={alertsButtonRef}
          panels={{ drawer: railDrawer, triggerRef: panelsTriggerRef }}
          settings={settings}
          onOpenSettings={() => setSettings({})}
          onCloseSettings={() => setSettings(null)}
          onOpenPalette={openPalette}
        />
        <div className="app-body">
          {drawerShown && <div className="drawer-backdrop" onMouseDown={(e) => { e.preventDefault(); closeDrawer(); }} />}
          {drawerShown && (
            <Sidebar
              drawer={{ onClose: closeDrawer }}
              onImportCsv={() => {
                setDrawerOpen(false);
                setCsvOpen(true);
              }}
            />
          )}
          <main className="chart-area">
            <ChartGrid onImportCsv={() => setCsvOpen(true)} onAddAlert={(level) => openAlerts({ level })} />
            {isDrawer && pineOpen && <PinePane dialog onClose={closePine} />}
          </main>
          <BottomDock frameHeight={frame.top + frame.bottom} />
          {!isDrawer && pineOpen && (
            <Splitter
              orientation="vertical"
              grow="start"
              label="Resize Pine editor"
              value={effectivePine}
              min={pineLim.min}
              max={pineLim.max}
              onChange={(n) => setPineWidth(clamp(n, pineLim.min, pineLim.max))}
              onReset={() => setPineWidth(PINE_DEFAULT)}
            />
          )}
          {!isDrawer && pineOpen && <PinePane dialog={false} onClose={closePine} />}
          {!isDrawer && desktopSidebarOpen && (
            <Splitter
              orientation="vertical"
              grow="start"
              label="Resize sidebar"
              value={effectiveSidebar}
              min={limits.min}
              max={limits.max}
              onChange={(n) => setSidebarWidth(clamp(n, limits.min, limits.max))}
              onReset={() => setSidebarWidth(SIDEBAR_DEFAULT)}
            />
          )}
          {!isDrawer && desktopSidebarOpen && (
            <Sidebar onImportCsv={() => setCsvOpen(true)} onCollapse={collapsePanel} />
          )}
        </div>
        {appLook !== 'flat' && <AppFooter chartId={activeChartId} />}
        {browserOpen && <IndicatorBrowser onOpenAssistant={openAssistant} onOpenEditor={drawerShown ? closeDrawer : undefined} />}
        {csvOpen && <CsvImportModal onClose={() => setCsvOpen(false)} />}
        {inboxOpen && <Inbox onClose={() => setInboxOpen(false)} />}
        <AlertPopup onOpenAlerts={(alert) => openAlerts({ alert })} />
        <TradeDialogs />
        <TradeConfirm />
        {introOpen && <DrawByHoldingIntro onClose={() => setIntroOpen(false)} />}
        <Toasts />
        {paletteOpen && <CommandPalette actions={paletteActions} onClose={closePalette} />}
      </div>
    </ChartStoreProvider>
  );
}
