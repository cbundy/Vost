import { useCallback, useEffect, useRef, useState } from 'react';
import { BottomDock } from './components/BottomDock';
import { ChartGrid } from './components/ChartGrid';
import { AlertPopup } from './components/AlertPopup';
import { AppFooter } from './components/AppFooter';
import { AlertsPanel } from './components/AlertsPanel';
import { Inbox } from './components/Inbox';
import { CsvImportModal } from './components/CsvImportModal';
import { PinePane } from './components/PinePane';
import { Sidebar } from './components/Sidebar';
import { Toasts } from './components/Toasts';
import { TopBar } from './components/TopBar';
import { SideRail, type RailDrawer } from './components/SideRail';
import { Splitter } from './components/Splitter';
import { DRAWER_QUERY, PINE_DEFAULT, SIDEBAR_DEFAULT, clamp, frameSizes, pineLimits, sidebarLimits } from './lib/paneSizes';
import { useMediaQuery } from './lib/useMediaQuery';
import { takeBacktestHandoff } from './lib/backtestHandoff';
import { useViewportSize } from './lib/useViewportSize';
import { useHelpKey } from './lib/helpKey';
import { useActiveTheme } from './lib/theme';
import { useAlerts } from './state/alerts';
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
  // The Alerts panel; `level` is a price prefilled from the chart's right-click menu.
  const [alertsPanel, setAlertsPanel] = useState<{ level?: number } | null>(null);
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
  // OpenMarket has no right rail: the chart toolbar opens the panel, and the dock sits under the chart alone.
  const theme = useActiveTheme();
  const openMarket = theme === 'openmarket';
  const frame = frameSizes(theme, viewport.width);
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
  const pineLim = pineLimits(viewport.width, !isDrawer && desktopSidebarOpen ? effectiveSidebar : 0, frame.rail);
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

  useEffect(() => {
    init();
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
          onOpenAlerts={() => setAlertsPanel({})}
          panels={{ drawer: railDrawer, triggerRef: panelsTriggerRef }}
        />
        <div className="app-body">
          {drawerShown && <div className="drawer-backdrop" onMouseDown={(e) => { e.preventDefault(); closeDrawer(); }} />}
          {drawerShown && (
            <Sidebar
              drawer={{ onClose: closeDrawer }}
              openMarket={openMarket}
              onImportCsv={() => {
                setDrawerOpen(false);
                setCsvOpen(true);
              }}
            />
          )}
          <main className="chart-area">
            <ChartGrid onImportCsv={() => setCsvOpen(true)} onAddAlert={(level) => setAlertsPanel({ level })} />
            {isDrawer && pineOpen && <PinePane dialog onClose={closePine} />}
          </main>
          {openMarket && <BottomDock frameHeight={frame.top + frame.bottom} />}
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
            <Sidebar onImportCsv={() => setCsvOpen(true)} openMarket={openMarket} onCollapse={collapsePanel} />
          )}
          {!openMarket && <SideRail drawer={railDrawer} />}
        </div>
        {openMarket && <AppFooter chartId={activeChartId} />}
        {!openMarket && <BottomDock frameHeight={frame.top + frame.bottom} />}
        {csvOpen && <CsvImportModal onClose={() => setCsvOpen(false)} />}
        {inboxOpen && <Inbox onClose={() => setInboxOpen(false)} />}
        {alertsPanel && <AlertsPanel key={alertsPanel.level ?? 'none'} initialLevel={alertsPanel.level} onClose={() => setAlertsPanel(null)} />}
        <AlertPopup onOpenAlerts={() => setAlertsPanel({})} />
        <TradeDialogs />
        <TradeConfirm />
        <Toasts />
      </div>
    </ChartStoreProvider>
  );
}
