import { useEffect, useRef } from 'react';
import { DOCK_DEFAULT, DOCK_MIN, clamp, dockLimits, resolveDockResize } from '../lib/paneSizes';
import { useViewportSize } from '../lib/useViewportSize';
import { useStore, type DockTab } from '../state/store';
import { Splitter } from './Splitter';
import { BacktestTab } from './BacktestTab';
import { OptimizerTab } from './OptimizerTab';
import { ResultsTab } from './ResultsTab';
import { useChart } from '../state/chartContext';
import { TRADING_TABS, type TradingTab } from '../lib/dockTabs';
import { PaperMenu } from './trading/PaperMenu';
import { ShowTabsMenu } from './trading/ShowTabsMenu';
import { TradingBody } from './trading/TradingBody';
import { TradingTabs } from './trading/TradingTabs';

const isTradingTab = (t: DockTab): t is TradingTab => (TRADING_TABS as readonly string[]).includes(t);

/** `frameHeight` is the height outside the app body (`frameSizes()` top plus bottom), which the dock's largest height leaves free. */
export function BottomDock({ frameHeight }: { frameHeight: number }) {
  const tab = useStore((s) => s.dockTab);
  const collapsed = useStore((s) => s.dockCollapsed);
  const setDockTab = useStore((s) => s.setDockTab);
  const setDockCollapsed = useStore((s) => s.setDockCollapsed);
  const btResult = useChart((s) => s.btResult);
  const btRunning = useChart((s) => s.btRunning);
  const optResult = useChart((s) => s.optResult);
  const shownTabs = useStore((s) => s.dockShownTabs);

  const dockHeight = useStore((s) => s.dockHeight);
  const setDockHeight = useStore((s) => s.setDockHeight);
  const viewport = useViewportSize();
  const limits = dockLimits(viewport.height, frameHeight);
  const effective = clamp(dockHeight, limits.min, limits.max);

  // The height the current drag started from, so collapsing by drag keeps the last expanded height.
  const dragStartHeight = useRef(dockHeight);

  const onResize = (raw: number, via: 'drag' | 'key') => {
    const r = resolveDockResize(raw, via, collapsed, dragStartHeight.current, limits);
    if (r.height !== null) setDockHeight(r.height);
    if (r.collapsed !== collapsed) setDockCollapsed(r.collapsed);
  };

  // Keep the selected tab inside the scrolling tab strip.
  const tablistRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const list = tablistRef.current;
    const el = list?.querySelector<HTMLElement>(`#dock-tab-${tab}`);
    if (!list || !el) return;
    const left = el.offsetLeft - list.offsetLeft;
    if (left < list.scrollLeft) list.scrollLeft = left;
    else if (left + el.offsetWidth > list.scrollLeft + list.clientWidth) list.scrollLeft = left + el.offsetWidth - list.clientWidth;
  }, [tab, collapsed, shownTabs]);

  const select = (t: DockTab) => setDockTab(t);
  const tabProps = (t: DockTab) => ({
    role: 'tab' as const,
    id: `dock-tab-${t}`,
    'aria-selected': tab === t && !collapsed,
    'aria-controls': 'dock-panel',
    className: `dock-tab${tab === t && !collapsed ? ' active' : ''}`,
    onClick: () => select(t),
  });

  return (
    <section className={`dock${collapsed ? ' collapsed' : ''}`} style={{ ['--dock-height' as string]: `${effective}px` }}>
      <Splitter
        orientation="horizontal"
        label="Resize bottom panel"
        value={collapsed ? DOCK_MIN : effective}
        min={limits.min}
        max={limits.max}
        onChange={onResize}
        onDragStart={() => {
          dragStartHeight.current = effective;
        }}
        onReset={() => {
          setDockHeight(DOCK_DEFAULT);
          setDockCollapsed(false);
        }}
      />
      <div className="dock-tabs">
        <div className="dock-tablist" role="tablist" aria-label="Dock" ref={tablistRef}>
          <TradingTabs tabProps={tabProps} />
          <span className="dock-tab-divider" role="presentation" />
          <button {...tabProps('backtest')}>
            <span>⚙</span> <span className="dock-tab-label">Backtest</span>
            {btRunning && <span className="spinner" />}
          </button>
          <button {...tabProps('optimizer')}>
            <span>⛭</span> <span className="dock-tab-label">Optimizer</span>
            {optResult && <span className="badge">{optResult.combos}</span>}
          </button>
          <button {...tabProps('results')}>
            <span>📊</span> <span className="dock-tab-label">Results</span>
            {btResult && <span className="badge blue">{btResult.trades.length} trades</span>}
          </button>
        </div>
        <div className="dock-spacer" />
        <PaperMenu />
        <ShowTabsMenu />
        <button className="ghost icon" title={collapsed ? 'Expand' : 'Collapse'} onClick={() => setDockCollapsed(!collapsed)}>
          {collapsed ? '▲' : '▼'}
        </button>
      </div>
      {!collapsed && (
        <div className="dock-body" role="tabpanel" id="dock-panel" aria-labelledby={`dock-tab-${tab}`}>
          {tab === 'backtest' && <BacktestTab />}
          {tab === 'optimizer' && <OptimizerTab />}
          {tab === 'results' && <ResultsTab />}
          {isTradingTab(tab) && <TradingBody tab={tab} />}
        </div>
      )}
    </section>
  );
}
