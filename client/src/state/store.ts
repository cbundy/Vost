/**
 * Application store (zustand): everything shared by the whole app - layout, preferences, saved datasets,
 * watchlists, toasts and the inbox - plus the registry of chart stores. A chart's own state (data, indicators,
 * replay, backtest, live stream) lives in its chart store (./chart); the app and the chart meet in `ChartEnv`.
 *
 * `prefs.v1` stays one flat object: the app writes the active chart's fields together with its own.
 */
import { toPrefixed } from '../../../shared/symbolPrefixes.ts';
import { DEFAULT_BAR_POS, sanitizeBarPos, sanitizeCursorKind, sanitizeFavorites, sanitizeRecentTools, withRecentTool, sanitizeLastTool, type BarPos, type CursorKind } from '../lib/drawingRail';
import { create } from 'zustand';
import { setLook as setActiveLook, setMode as setActiveMode, setPalette as setActivePalette } from '../lib/theme';
import { DEFAULT_LOOK_ID, DEFAULT_MODE_ID, DEFAULT_PALETTE_ID, isLookId, isModeId, isPaletteId, type LookId, type ModeId, type PaletteId } from '../../../shared/themes.ts';
import type { Dataset } from '../types';
import { uid } from '../types';
import { appendMessage, markAllRead, type InboxMessage, type MessageSeverity } from '../lib/messages';
import { sourceBase } from '../../../shared/timeframes.ts';
import { getProvider, providers, type SymbolSuggestion } from '../lib/providers';
import { loadJson, saveJson, debounce, removeKey, flushStorage, onStorageOutage, onSettingChanged, takeMigrationNotice } from '../lib/storage';
import { copyIndicatorsToCharts } from '../lib/copyIndicators';
import { browserTimeZone, isValidTimeZone } from '../lib/time';
import type { SyncChange } from '../lib/layoutSync';
import { sanitizeTimeRange } from '../lib/timeRange';
import { sanitizeIndicatorFavorites } from '../lib/indicatorCatalog';
import * as wl from '../lib/watchlist';
import { sanitizePriceScaleMode } from '../lib/priceScaleMode';
import { sanitizeChartType } from '../lib/chartTypes';
import { isDefaultFootprintSettings, sanitizeFootprintSettings } from '../lib/footprintSettings';
import { isDefaultTpoSettings, sanitizeTpoSettings } from '../lib/tpoSettings';
import { DOCK_DEFAULT, PINE_DEFAULT, SIDEBAR_DEFAULT, sanitizeStoredSize } from '../lib/paneSizes';
import {
  DEFAULT_ARRANGEMENT_ID,
  LAYOUT_KEY,
  LAYOUT_VERSION,
  DEFAULT_SYNC,
  sanitizeSync, syncRecord,
  type LayoutLook,
  type LayoutSync,
  evenSizes,
  getArrangement,
  parseLayout,
  sanitizeSizes,
  type LayoutSizes,
  type LayoutRecord,
  type ParsedLayout,
} from '../lib/layouts';
import type { HistoryLoading } from '../lib/historyPaging';
import * as sl from '../lib/savedLayouts';
import type { ScopeKind } from '../lib/drawings';
import type { HideTarget } from '../lib/hideMenu';
import * as lt from '../lib/layoutTemplates';
import { DEFAULT_SHOWN_TABS, sanitizeShownTabs, type DockTab, type OptionalDockTab } from '../lib/dockTabs';
import { createChartStore, defaultChartInitial, type ChartEnv, type ChartInitial, type ChartStore } from './chart';
import { createParkedLayouts, type ParkedFields } from './parkedLayouts';
import type { IndicatorDefault, IndicatorKind, IndicatorSpec } from '../lib/indicatorCompute';
import { cleanIndicatorDefault, sanitizeIndicatorDefaults, sanitizeIndicatorSpecs, cleanIndicatorTemplate, sanitizeIndicatorTemplates, type IndicatorTemplate, type IndicatorTemplates } from '../lib/indicatorSettings';
import type { BacktestConfig } from '../lib/backtest/types';
import { sanitizePineRoles, withoutSources } from '../lib/backtest/pineRole';
import { handoffSettingsText, type Handoff } from '../lib/backtestHandoff';
import { DEFAULT_PARAMS, getStrategy } from '../lib/backtest/strategies';
import type { Interval } from '../types';
import { servable, MAX_CUSTOM_TIMEFRAMES, sanitizeCustomTimeframes } from '../lib/customTimeframes';
import { DEFAULT_INTERVAL_FAVORITES, sanitizeIntervalFavorites } from '../lib/intervalPicker';
import { sanitizeArmed, sanitizeRecent, withRecent } from '../lib/iconSets/prefs';
import { isGlyphKind } from '../lib/iconSets/types';
import { sanitizeRecentColors } from '../lib/toolbarPickers';
import { sanitizeDefaults } from '../lib/drawingStyle';
import { toolSettings } from '../components/chart/tools';
import { canonicalInterval } from '../../../shared/market.ts';
import type { TimeRange } from '../lib/timeRange';
import { sanitizeJobSetting, type JobSetting } from '../lib/benchmark';
import type { Grouping } from '../lib/domLadder';
import { DEFAULT_DOM_SETTINGS, sanitizeDomGroupings, sanitizeDomSettings, withDomGrouping, type DomGroupings, type DomSettings } from '../lib/domSettings';
import { DEFAULT_TAPE_SETTINGS, sanitizeTapeSettings, type TapeSettings } from '../lib/tapeSettings';


export interface Toast {
  id: string;
  kind: 'info' | 'success' | 'error';
  text: string;
}

function toastSource(text: string): string {
  if (/backtest|optimiz|parameter/i.test(text)) return 'Backtest';
  return 'Data';
}

export type { DockTab };


interface Prefs {
  providerId: string;
  symbol: string;
  timeframe: Interval;
  bars: number;
  indicators: IndicatorSpec[];
  btConfig: BacktestConfig;
  showTrades: boolean;
  timeZone?: string;
  btRange?: TimeRange;
  priceScaleMode?: unknown;
  chartType?: unknown;
  footprintSettings?: unknown;
  tpoSettings?: unknown;
  sidebarWidth?: number;
  pineWidth?: number;
  dockHeight?: number;
  /** The optional trading tabs the dock shows (see lib/dockTabs). */
  dockShownTabs?: unknown;
  sidePanel?: SidePanelSection;
  sidePanelCollapsed?: boolean;
  drawingMagnet?: boolean;
  drawingMagnetStrength?: 'weak' | 'strong';
  drawingsLocked?: boolean;
  drawingStayMode?: boolean;
  drawingDragToPlace?: boolean;
  /** The old key of `drawingDragToPlace`: read when that one is absent, never written. */
  drawingDrawByHolding?: boolean;
  drawingHoldStroke?: boolean;
  drawingToolbarAfter?: boolean;
  drawingNewScope?: ScopeKind;
  drawingsHidden?: boolean;
  indicatorsOnChartHidden?: boolean;
  hideTarget?: HideTarget;
  /** The style new drawings of a tool start with, per tool id (see lib/drawingStyle). */
  drawingDefaults?: Record<string, Record<string, unknown>>;
  /** The drawing toolbar's recent colours, newest first. */
  drawingRecentColors?: string[];
  /** The params and hidden timeframe kinds a new indicator of a kind starts with, per kind (see lib/indicatorSettings). */
  indicatorDefaults?: Record<string, IndicatorDefault>;
  /** Named indicator settings, per built-in kind or Pine script title (see lib/indicatorSettings). */
  indicatorTemplates?: IndicatorTemplates;
  drawingFavorites?: string[];
  /** The drawing tools last used, newest first (see lib/drawingRail). */
  drawingRecentTools?: string[];
  intervalFavorites?: Interval[];
  /** The indicator browser's starred entries (ids of lib/indicatorCatalog). */
  indicatorFavorites?: string[];
  /** The DOM ladder's columns, marks and theme (see lib/domSettings). */
  domSettings?: DomSettings;
  /** The Tape view's speed, prints and what it shows (see lib/tapeSettings). */
  tapeSettings?: TapeSettings;
  /** The DOM ladder's grouping per market. */
  domGrouping?: DomGroupings;
  drawingLastTool?: Record<string, string>;
  glyphArmed?: Record<string, string>;
  glyphRecent?: Record<string, string[]>;
  cursorKind?: CursorKind;
  favoritesBarPos?: BarPos;
  buildTimeframes?: boolean;
  historyLoading?: HistoryLoading;
  barCountdown?: boolean;
  /** The app's look. Not the charts' layout look, which the layout keeps. */
  look?: LookId;
  mode?: ModeId;
  palette?: PaletteId;
  highLowLabels?: boolean;
  drawByHoldingIntro?: boolean;
  pineHigherBars?: 'forming' | 'finished';
  jobPlace?: JobSetting;
  customTimeframes?: Interval[];
  /** The model the assistant was last set to. */
  assistantModel?: string;
}

/** The sections of the right-hand side panel; one shows at a time. */
export type SidePanelSection = 'watchlist' | 'data' | 'indicators' | 'options' | 'orderbook' | 'objects' | 'alerts' | 'assistant';
const SIDE_PANEL_SECTIONS: readonly SidePanelSection[] = ['watchlist', 'data', 'indicators', 'options', 'orderbook', 'objects', 'alerts', 'assistant'];


const PREFS_KEY = 'prefs.v1';

/** A stored model name the server would take (at most 200 characters), else none. */
const sanitizeModel = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 && v.length <= 200 ? v : null);

/** A stored look as a known one; anything else is OpenMarket. */
const sanitizeAppLook = (v: unknown): LookId => (isLookId(v) ? v : DEFAULT_LOOK_ID);

/** A stored colour mode as a known one; anything else is the default mode. */
const sanitizeMode = (v: unknown): ModeId => (isModeId(v) ? v : DEFAULT_MODE_ID);

/** A stored chart palette as a known one; anything else is the default palette. */
const sanitizePalette = (v: unknown): PaletteId => (isPaletteId(v) ? v : DEFAULT_PALETTE_ID);

/**
 * Applies the saved look, colour mode and chart palette (`data-look`, `data-mode`, `data-palette`); the page calls it
 * once storage is ready, before it mounts. A saved `theme` of an older version does not count.
 */
export function applyStoredTheme(): void {
  const prefs = loadJson<Prefs>(PREFS_KEY, defaultPrefs);
  setActiveLook(sanitizeAppLook(prefs.look));
  setActiveMode(sanitizeMode(prefs.mode));
  setActivePalette(sanitizePalette(prefs.palette));
}
const DATASETS_KEY = 'datasets.v1';
const MAX_PERSISTED_DATASETS_BYTES = 4_500_000;

const defaultChart = defaultChartInitial();
const defaultPrefs: Prefs = {
  providerId: defaultChart.providerId,
  symbol: defaultChart.symbol,
  timeframe: defaultChart.timeframe,
  bars: defaultChart.bars,
  indicators: defaultChart.indicators,
  btConfig: defaultChart.btConfig,
  showTrades: defaultChart.showTrades,
};

/** A saved config's TradingView indicator roles: malformed ones dropped, and no source is ever kept. */
function sanitizeBtRoles(config: BacktestConfig): BacktestConfig {
  if (config.pineRoles === undefined) return config;
  const roles = withoutSources(sanitizePineRoles(config.pineRoles)) ?? [];
  const { pineRoles: _drop, ...rest } = config;
  return roles.length > 0 ? { ...rest, pineRoles: roles } : rest;
}

/** A chart's starting state from a saved record (`prefs.v1`, or one chart of `layout.v1`); bad fields fall back. */
function chartInitialFrom(p: Partial<Prefs>, custom: readonly Interval[]): ChartInitial {
  // A chart left on a provider that is gone opens on the default market, not on a fallback with the old symbol.
  const known = providers.some((x) => x.id === p.providerId);
  return {
    providerId: known ? (p.providerId as string) : defaultPrefs.providerId,
    symbol: known ? (p.symbol ?? defaultPrefs.symbol) : defaultPrefs.symbol,
    timeframe: known ? (typeof p.timeframe === 'string' && canonicalInterval(p.timeframe) === p.timeframe ? p.timeframe : defaultPrefs.timeframe) : defaultPrefs.timeframe,
    bars: p.bars ?? defaultPrefs.bars,
    indicators: Array.isArray(p.indicators) && p.indicators.length > 0 ? sanitizeIndicatorSpecs(p.indicators, custom) : defaultPrefs.indicators,
    btConfig: sanitizeBtRoles({ ...defaultPrefs.btConfig, ...(p.btConfig ?? {}) }),
    showTrades: p.showTrades ?? true,
    btRange: sanitizeTimeRange(p.btRange),
    priceScaleMode: sanitizePriceScaleMode(p.priceScaleMode),
    chartType: sanitizeChartType(p.chartType),
    footprintSettings: sanitizeFootprintSettings(p.footprintSettings),
    tpoSettings: sanitizeTpoSettings(p.tpoSettings),
  };
}

/**
 * A kept layout's indicators read as the charts read them, so a layout saved in an older shape does not count as
 * changed against the chart that was opened from it.
 */
function sanitizeLayoutIndicators(layout: LayoutRecord, custom: readonly Interval[]): LayoutRecord {
  return { ...layout, charts: layout.charts.map((c) => (Array.isArray(c.indicators) ? { ...c, indicators: sanitizeIndicatorSpecs(c.indicators, custom) } : c)) };
}

function sanitizeSavedIndicators(saved: sl.SavedLayoutsState, custom: readonly Interval[]): sl.SavedLayoutsState {
  return { ...saved, layouts: saved.layouts.map((entry) => ({ ...entry, layout: sanitizeLayoutIndicators(entry.layout, custom) })) };
}

/** The stored layout templates, their indicators read the same way. */
function readTemplates(custom: readonly Interval[]): lt.LayoutTemplate[] {
  return lt.loadLayoutTemplates().map((t) => ({ ...t, layout: sanitizeLayoutIndicators(t.layout, custom) }));
}

interface Leaving {
  id: string;
  /** The screen holds nothing unsaved. */
  keep: boolean;
}

/** The id of the one chart the app opens with. */
export const FIRST_CHART_ID = 'chart-1';

/** The layout as `layout.v1` and every named layout keep it: the arrangement, each chart's own fields, sizes and sync. */
export function layoutSnapshot(s: Pick<AppState, 'arrangementId' | 'activeChartId' | 'chartOrder' | 'charts' | 'layoutSizes' | 'sync' | 'look'>): LayoutRecord {
  return {
    version: LAYOUT_VERSION,
    arrangementId: s.arrangementId,
    activeChartId: s.activeChartId,
    charts: s.chartOrder.map((id) => {
      const c = s.charts[id].getState();
      return {
        id,
        providerId: c.providerId,
        symbol: c.symbol,
        timeframe: c.timeframe,
        bars: c.bars,
        indicators: c.indicators,
        btConfig: c.btConfig,
        showTrades: c.showTrades,
        btRange: c.btRange,
        ...(c.priceScaleMode === 'linear' ? {} : { priceScaleMode: c.priceScaleMode }),
        ...(c.chartType === 'candle' ? {} : { chartType: c.chartType }),
        ...(isDefaultFootprintSettings(c.footprintSettings) ? {} : { footprintSettings: c.footprintSettings }),
        ...(isDefaultTpoSettings(c.tpoSettings) ? {} : { tpoSettings: c.tpoSettings }),
      };
    }),
    sizes: s.layoutSizes,
    sync: syncRecord(s.sync),
    ...(s.look === 'clean' ? { look: s.look } : {}),
  };
}

export interface AppState {
  /** IANA zone every date on screen is shown in (candle times stay UTC). */
  timeZone: string;
  /** Bottom dock UI state (not persisted); the dock starts collapsed on every load. */
  dockTab: DockTab;
  dockCollapsed: boolean;
  /** The optional trading tabs in the dock's strip (persisted). */
  dockShownTabs: OptionalDockTab[];
  /** Whether the Pine editor pane is open (not persisted). */
  pineOpen: boolean;
  /** Pane sizes in px as the user last set them (persisted); the layout clamps them to the viewport. */
  sidebarWidth: number;
  pineWidth: number;
  dockHeight: number;
  /** The side panel's visible section and whether it is collapsed to its rail (persisted). */
  sidePanel: SidePanelSection;
  sidePanelCollapsed: boolean;
  drawingMagnet: boolean;
  /** How far the magnet reaches; an old magnet-on pref loads as weak. */
  drawingMagnetStrength: 'weak' | 'strong';
  /** Lock all drawings: none can be moved (their own lock flags are untouched). */
  drawingsLocked: boolean;
  /** Stay in drawing mode: the tool stays picked after each drawing. */
  drawingStayMode: boolean;
  /** Drag to place points: a press, drag and release places a drawing's first two points. */
  drawingDragToPlace: boolean;
  /** Draw by holding: hold still on empty chart, draw one stroke, get the drawing it looks like. */
  drawingHoldStroke: boolean;
  /** Toolbar after drawing: a new drawing is selected, so its floating toolbar shows. */
  drawingToolbarAfter: boolean;
  /** Where new drawings show. */
  drawingNewScope: ScopeKind;
  drawingsHidden: boolean;
  /** Hide onchart indicators: those on the price chart are not drawn (their own `visible` is untouched). */
  indicatorsOnChartHidden: boolean;
  /** What a click on the rail's eye hides: the last choice picked in its menu. */
  hideTarget: HideTarget;
  drawingDefaults: Record<string, Record<string, unknown>>;
  /** The drawing toolbar's swatches: theme tokens or hex colours. */
  drawingRecentColors: string[];
  /** The saved starting params and hidden timeframe kinds of a new indicator, per built-in kind. */
  indicatorDefaults: Record<string, IndicatorDefault>;
  indicatorTemplates: IndicatorTemplates;
  /** Rail entry keys (see lib/drawingRail.ts) the person starred, in the order the favourites bar shows them. */
  drawingFavorites: string[];
  drawingRecentTools: string[];
  /** Favourite intervals, each a button on the toolbar. */
  intervalFavorites: Interval[];
  indicatorFavorites: string[];
  /** The indicator browser overlay (not saved). */
  indicatorBrowserOpen: boolean;
  domSettings: DomSettings;
  tapeSettings: TapeSettings;
  domGrouping: DomGroupings;
  /** The last entry used from each rail family, shown on the family's button. */
  drawingLastTool: Record<string, string>;
  /** The icon, emoji or sticker each glyph tool places next (the entry id), by tool id. */
  glyphArmed: Record<string, string>;
  /** The last picks of each glyph tool, newest first (up to 16). */
  glyphRecent: Record<string, string[]>;
  /** How the cursor mode looks on the chart. */
  cursorKind: CursorKind;
  /** Top-left of the floating favourites bar inside the chart area, in px. */
  favoritesBarPos: BarPos;
  /** Build every timeframe above the provider's lowest from the next lower native one, instead of the exchange's own bars. */
  buildTimeframes: boolean;
  /** How a chart's history loads: the latest page and older pages on scroll, or everything at once. */
  historyLoading: HistoryLoading;
  /** Show the time left in the last bar under the last price. */
  barCountdown: boolean;
  /** The colour mode. */
  /** The app's look (`look` is the charts' layout look). */
  appLook: LookId;
  mode: ModeId;
  palette: PaletteId;
  /** Show High and Low labels on the price scale for the bars on screen. */
  highLowLabels: boolean;
  /** Open the Draw by holding box each time Vost opens. */
  drawByHoldingIntro: boolean;
  /** Pine: whether the live bar sees the forming higher-timeframe bar or only finished ones. */
  pineHigherBars: 'forming' | 'finished';
  /** Where backtests, optimizer runs and Monte Carlo runs run: in this tab or on the server. */
  jobPlace: JobSetting;
  /** The model the assistant was last set to; null takes the server's default. */
  assistantModel: string | null;
  /** Intervals the person added from the timeframe picker (canonical, at most 20; one list for the whole app). */
  customTimeframes: Interval[];

  /** The chart stores by id, and which one the panels outside the chart are bound to. */
  charts: Record<string, ChartStore>;
  activeChartId: string;
  /** The layout: which arrangement (lib/layouts), the chart ids in cell order, and the grid's track sizes. */
  arrangementId: string;
  chartOrder: string[];
  /** Which changes on one chart carry to every chart of the layout (persisted with it). */
  sync: LayoutSync;
  /** The charts' look (persisted with the layout). */
  look: LayoutLook;
  layoutSizes: LayoutSizes;
  /** Counts the times the charts were rebuilt from a layout, so the grid mounts fresh panels for them. */
  layoutGen: number;
  /** The named layouts kept in the browser (lib/savedLayouts). */
  savedLayouts: sl.SavedLayoutsState;
  /** The layout templates (lib/layoutTemplates). */
  layoutTemplates: lt.LayoutTemplate[];
  /** The working layout differs from the current named layout's saved snapshot. */
  layoutDirty: boolean;

  /* saved local datasets */
  datasets: Dataset[];

  toasts: Toast[];
  messages: InboxMessage[];
  /** Full browsable symbol list per provider id, once loaded. */
  symbolCatalog: Record<string, SymbolSuggestion[]>;
  watchlists: wl.WatchlistState;

  /* actions */
  /** Applies a pure watchlist transform (see lib/watchlist.ts) and persists it. */
  updateWatchlists(fn: (s: wl.WatchlistState) => wl.WatchlistState): void;
  createWatchlist(name: string): void;
  renameWatchlist(listId: string, name: string): void;
  deleteWatchlist(listId: string): void;
  duplicateWatchlist(listId: string): void;
  setActiveWatchlist(listId: string): void;
  addWatchSection(listId: string, name: string): void;
  renameWatchSection(listId: string, sectionId: string, name: string): void;
  removeWatchSection(listId: string, sectionId: string): void;
  moveWatchSection(listId: string, sectionId: string, toIndex: number): void;
  addWatchItem(listId: string, item: { providerId: string; symbol: string; label?: string }, sectionId?: string): void;
  removeWatchItem(listId: string, providerId: string, symbol: string): void;
  moveWatchItem(listId: string, providerId: string, symbol: string, toSectionId: string, toIndex: number): void;
  setWatchNote(listId: string, providerId: string, symbol: string, note: string): void;
  setWatchItemTags(listId: string, providerId: string, symbol: string, tags: string[]): void;
  createWatchTag(name: string, color: string): void;
  renameWatchTag(tagId: string, name: string): void;
  setWatchTagColor(tagId: string, color: string): void;
  deleteWatchTag(tagId: string): void;
  /** Imports an exported list; returns an error string or null on success. */
  importWatchlist(json: string): string | null;
  init(): void;
  /** Writes the working layout into the current named layout. */
  saveLayout(): void;
  setAutosave(on: boolean): void;
  /** Keeps the working layout under a new name and makes that the current layout; false when the name is empty. */
  copyLayout(name: string): boolean;
  renameLayout(id: string, name: string): boolean;
  /** Opens a one-chart layout on the active chart's market and makes it current; false when the name is empty. */
  createLayout(name: string): boolean;
  /** Replaces every chart with the named layout's; false when there is none by that id. */
  openLayout(id: string): boolean;
  /** "New tab": a new layout under the default name, as `createLayout` makes one. */
  newTab(): void;
  /** Closes a layout's tab (the layout stays saved), showing its neighbour when it was the current one; the last tab is refused (false). */
  closeTab(id: string): boolean;
  /** Deletes a named layout; the current one is refused (false). */
  deleteLayout(id: string): boolean;
  /** Keeps the current layout as a template; false for an empty name. */
  saveAsTemplate(name: string): boolean;
  renameTemplate(id: string, name: string): boolean;
  deleteTemplate(id: string): boolean;
  setTemplateFavorite(id: string, favorite: boolean): boolean;
  /** Opens a template as a new saved layout named after it, which becomes current. */
  useTemplate(id: string): boolean;
  /** Run any pending debounced saves (prefs, watchlists, datasets) now. */
  flushPersist(): void;
  /** Shows this arrangement: new charts copy the active chart's market, dropped ones (from the end) are stopped and removed. */
  setArrangement(id: string): void;
  /** Makes a chart the one the top bar and panels act on. */
  setActiveChart(id: string): void;
  setLayoutSizes(sizes: LayoutSizes): void;
  setSync(key: keyof LayoutSync, on: boolean): void;
  setLook(look: LayoutLook): void;
  /** Gives every other chart a copy of the active chart's indicators, in place of its own; returns how many charts. */
  copyIndicatorsToOthers(): number;
  /** Turns building higher timeframes from lower ones on or off; reloads every remote chart whose source changes. */
  setBuildTimeframes(v: boolean): void;
  setHistoryLoading(v: HistoryLoading): void;
  setBarCountdown(v: boolean): void;
  /** Switches the colour mode now (charts, drawings and the editor repaint) and saves the choice. */
  setAppLook(id: string): void;
  setMode(id: string): void;
  setPalette(id: string): void;
  setHighLowLabels(v: boolean): void;
  setDrawByHoldingIntro(v: boolean): void;
  setPineHigherBars(v: 'forming' | 'finished'): void;
  setJobPlace(v: JobSetting): void;
  /** Saves a custom interval (canonical form assumed); a duplicate or a full list is a no-op. */
  addCustomTimeframe(iv: Interval): void;
  /** Forgets a custom interval and moves every chart showing it to its provider's default timeframe. */
  removeCustomTimeframe(iv: Interval): void;
  setDockTab(tab: DockTab): void;
  /** Fills the active chart's Backtest tab from a strategy maker hand-off and shows the tab. It does not run the backtest. */
  applyBacktestHandoff(h: Handoff): void;
  setDockCollapsed(collapsed: boolean): void;
  /** Shows or hides an optional trading tab; hiding the selected one selects Balances. */
  setDockTabShown(tab: OptionalDockTab, shown: boolean): void;
  setSidebarWidth(px: number): void;
  setPineWidth(px: number): void;
  setSidePanel(section: SidePanelSection): void;
  setSidePanelCollapsed(collapsed: boolean): void;
  setDomSettings(patch: Partial<DomSettings>): void;
  resetDomSettings(): void;
  setTapeSettings(patch: Partial<TapeSettings>): void;
  resetTapeSettings(): void;
  setDomGrouping(market: string, grouping: Grouping): void;
  setAssistantModel(model: string): void;
  /** Sets the expanded dock height; the collapsed state is untouched. */
  setDockHeight(px: number): void;
  /** Opens the Pine editor pane with this indicator selected on the active chart. */
  openPineEditor(id: string): void;
  openIndicatorBrowser(): void;
  closeIndicatorBrowser(): void;
  toggleIndicatorFavorite(id: string): void;
  closePineEditor(): void;
  togglePineEditor(): void;
  setDrawingMagnet(v: boolean): void;
  setDrawingMagnetStrength(v: 'weak' | 'strong'): void;
  setDrawingsLocked(v: boolean): void;
  setDrawingStayMode(v: boolean): void;
  setDrawingDragToPlace(v: boolean): void;
  setDrawingHoldStroke(v: boolean): void;
  setDrawingToolbarAfter(v: boolean): void;
  setDrawingNewScope(v: ScopeKind): void;
  setDrawingsHidden(v: boolean): void;
  setIndicatorsOnChartHidden(v: boolean): void;
  setHideTarget(v: HideTarget): void;
  /** Saves (or with null clears) the style new drawings of a tool start with. */
  setDrawingDefault(tool: string, style: Record<string, unknown> | null): void;
  setDrawingRecentColors(colors: readonly string[]): void;
  /** Saves (or with null clears) what a new indicator of a built-in kind starts with. */
  setIndicatorDefault(kind: IndicatorKind, value: IndicatorDefault | null): void;
  /** Saves a template under its key; one with the same name is replaced. */
  saveIndicatorTemplate(key: string, template: IndicatorTemplate): void;
  deleteIndicatorTemplate(key: string, name: string): void;
  toggleDrawingFavorite(key: string): void;
  toggleIntervalFavorite(iv: Interval): void;
  setDrawingLastTool(group: string, key: string): void;
  /** Puts a picked tool at the front of the recent tools. */
  addRecentTool(key: string): void;
  /** Arms a glyph tool with an entry and adds it to the tool's recent picks. */
  pickGlyph(tool: string, id: string): void;
  setCursorKind(kind: CursorKind): void;
  setFavoritesBarPos(pos: BarPos): void;
  setTimeZone(tz: string): void;
  /** Loads a provider's full symbol list once (silent fallback to popular symbols on error). */
  loadSymbolCatalog(providerId: string): Promise<void>;
  /** Adds a suggestion to the active watchlist for the active chart's provider. */
  /** Adds to the active list; `providerId` defaults to the active chart's provider. */
  addSymbolToWatchlist(s: SymbolSuggestion, providerId?: string): void;
  pushToast(kind: Toast['kind'], text: string): void;
  dismissToast(id: string): void;
  pushMessage(source: string, severity: MessageSeverity, text: string): void;
  markMessagesRead(): void;
  clearMessages(): void;
}


export const useStore = create<AppState>()((set, get) => {
  /** The chart the panels outside the chart are bound to. */
  const activeChart = (): ChartStore => get().charts[get().activeChartId];

  const persistPrefs = debounce(() => {
    const s = get();
    const c = activeChart().getState();
    saveJson(PREFS_KEY, {
      providerId: c.providerId,
      symbol: c.symbol,
      timeframe: c.timeframe,
      bars: c.bars,
      indicators: c.indicators,
      btConfig: c.btConfig,
      showTrades: c.showTrades,
      timeZone: s.timeZone,
      btRange: c.btRange,
      priceScaleMode: c.priceScaleMode,
      ...(c.chartType === 'candle' ? {} : { chartType: c.chartType }),
      ...(isDefaultFootprintSettings(c.footprintSettings) ? {} : { footprintSettings: c.footprintSettings }),
      ...(isDefaultTpoSettings(c.tpoSettings) ? {} : { tpoSettings: c.tpoSettings }),
      sidebarWidth: s.sidebarWidth,
      pineWidth: s.pineWidth,
      dockHeight: s.dockHeight,
      dockShownTabs: s.dockShownTabs,
      sidePanel: s.sidePanel,
      sidePanelCollapsed: s.sidePanelCollapsed,
      drawingMagnet: s.drawingMagnet,
      drawingMagnetStrength: s.drawingMagnetStrength,
      drawingsLocked: s.drawingsLocked,
      drawingStayMode: s.drawingStayMode,
      drawingDragToPlace: s.drawingDragToPlace,
      drawingHoldStroke: s.drawingHoldStroke,
      drawingToolbarAfter: s.drawingToolbarAfter,
      drawingNewScope: s.drawingNewScope,
      drawingsHidden: s.drawingsHidden,
      indicatorsOnChartHidden: s.indicatorsOnChartHidden,
      hideTarget: s.hideTarget,
      drawingDefaults: s.drawingDefaults,
      drawingRecentColors: s.drawingRecentColors,
      indicatorDefaults: s.indicatorDefaults,
      indicatorTemplates: s.indicatorTemplates,
      drawingFavorites: s.drawingFavorites,
      drawingRecentTools: s.drawingRecentTools,
      intervalFavorites: s.intervalFavorites,
      indicatorFavorites: s.indicatorFavorites,
      domSettings: s.domSettings,
      tapeSettings: s.tapeSettings,
      domGrouping: s.domGrouping,
      drawingLastTool: s.drawingLastTool,
      glyphArmed: s.glyphArmed,
      glyphRecent: s.glyphRecent,
      cursorKind: s.cursorKind,
      favoritesBarPos: s.favoritesBarPos,
      buildTimeframes: s.buildTimeframes,
      historyLoading: s.historyLoading,
      barCountdown: s.barCountdown,
      ...(s.appLook === DEFAULT_LOOK_ID ? {} : { look: s.appLook }),
      mode: s.mode,
      palette: s.palette,
      assistantModel: s.assistantModel ?? undefined,
      highLowLabels: s.highLowLabels,
      drawByHoldingIntro: s.drawByHoldingIntro,
      pineHigherBars: s.pineHigherBars,
      jobPlace: s.jobPlace,
      customTimeframes: s.customTimeframes,
    } satisfies Prefs);
  }, 400);

  /** Stores the named layouts and keeps the "unsaved" flag in step with them. */
  function commitSaved(next: sl.SavedLayoutsState): void {
    set({ savedLayouts: next });
    sl.saveSavedLayouts(next);
    refreshDirty();
  }

  function refreshDirty(): void {
    const s = get();
    const dirty = sl.isDirty(sl.currentEntry(s.savedLayouts), layoutSnapshot(s));
    if (dirty !== s.layoutDirty) set({ layoutDirty: dirty });
  }

  const writeLayout = debounce(() => {
    const s = get();
    const snapshot = layoutSnapshot(s);
    saveJson(LAYOUT_KEY, snapshot);
    if (s.savedLayouts.autosave) {
      const cur = sl.currentEntry(s.savedLayouts);
      if (cur && sl.isDirty(cur, snapshot)) commitSaved(sl.writeSnapshot(s.savedLayouts, cur.id, snapshot));
    }
    refreshDirty();
  }, 400);

  /** A layout change: the unsaved flag follows at once, the working copy (and, with autosave on, the current named layout) is written after the debounce. */
  const persistLayout = () => {
    refreshDirty();
    writeLayout();
  };

  let stopOutageWatch: (() => void) | undefined;
  let stopWatchlistWatch: (() => void) | undefined;
  let stopTemplateWatch: (() => void) | undefined;

  /** Changes the layout templates and stores them at once; false when nothing changed. */
  function commitTemplates(fn: (list: lt.LayoutTemplate[]) => lt.LayoutTemplate[]): boolean {
    const next = fn(get().layoutTemplates);
    if (next === get().layoutTemplates) return false;
    set({ layoutTemplates: next });
    lt.saveLayoutTemplates(next);
    return true;
  }

  const persistWatchlists = debounce(() => {
    wl.saveWatchlists(get().watchlists);
  }, 400);

  const persistDatasets = debounce(() => {
    const datasets = get().datasets;
    const res = saveJson(DATASETS_KEY, datasets);
    if (!res.ok) {
      get().pushToast('error', 'The server could not store the dataset - it is kept in memory only.');
    }
  }, 600);

  /**
   * Toast texts already shown for the sync being applied: the receiving charts raise the same refusal (live on,
   * too few bars), and it should reach the person once. Cleared when every pending sync has settled.
   */
  const syncToasts = new Set<string>();
  let syncPending = 0;

  /** Resolves once the chart's load in flight (if any) has finished, so the toast window outlives the receivers' loads. */
  function loadSettled(chart: ReturnType<typeof get>['charts'][string]): Promise<void> {
    return new Promise((resolve) => {
      if (chart.getState().loadState !== 'loading') return resolve();
      const unsub = chart.subscribe((st) => {
        if (st.loadState !== 'loading') {
          unsub();
          resolve();
        }
      });
    });
  }

  /** Applies a change made on chart `sourceId` to every other chart, when its switch is on. Receivers never announce again. */
  function applySync(sourceId: string, change: SyncChange): void {
    const s = get();
    const flag = change.kind === 'range' ? s.sync.dateRange : s.sync[change.kind];
    if (!flag) return;
    const others = s.chartOrder.filter((id) => id !== sourceId && s.charts[id]);
    if (others.length === 0) return;
    const quiet = { broadcast: false };
    const pending: Array<Promise<unknown>> = [];
    const kept: string[] = [];
    syncPending++;
    for (const id of others) {
      const chart = s.charts[id].getState();
      if (change.kind === 'symbol') {
        chart.openWatchItem(change.providerId, change.symbol, quiet);
        pending.push(loadSettled(s.charts[id]));
      } else if (change.kind === 'interval') {
        if (servable(getProvider(chart.providerId), change.timeframe)) {
          chart.setTimeframe(change.timeframe, quiet);
          pending.push(loadSettled(s.charts[id]));
        } else kept.push(`Chart ${s.chartOrder.indexOf(id) + 1}`);
      } else if (change.kind === 'priceScale') chart.setPriceScaleMode(change.mode, quiet);
      else if (change.range) pending.push(chart.setChartRange(change.range, quiet));
      else pending.push(chart.clearChartRange(quiet));
    }
    if (kept.length && change.kind === 'interval') {
      get().pushToast('info', `${kept.join(', ')} kept their own interval: their data source does not serve ${change.timeframe}.`);
    }
    void Promise.allSettled(pending).then(() => {
      if (--syncPending === 0) syncToasts.clear();
    });
  }

  /** What every chart sees of the app. */
  const chartEnv: ChartEnv = {
    pushToast: (kind, text) => {
      if (syncPending > 0) {
        if (syncToasts.has(text)) return;
        syncToasts.add(text);
      }
      get().pushToast(kind, text);
    },
    pushMessage: (source, severity, text) => get().pushMessage(source, severity, text),
    timeZone: () => get().timeZone,
    buildTimeframes: () => get().buildTimeframes,
    historyLoading: () => get().historyLoading,
    pineHigherBars: () => get().pineHigherBars,
    jobPlace: () => get().jobPlace,
    indicatorDefault: (kind) => get().indicatorDefaults[kind] ?? null,
    datasets: () => get().datasets,
    addDataset(dataset) {
      if (JSON.stringify(dataset).length > MAX_PERSISTED_DATASETS_BYTES) {
        get().pushToast('error', 'Dataset too large to save on the server (kept for this session only).');
        set({ datasets: [...get().datasets, dataset] });
        return;
      }
      set({ datasets: [...get().datasets, dataset] });
      persistDatasets();
    },
    removeDataset(id) {
      set({ datasets: get().datasets.filter((d) => d.id !== id) });
      persistDatasets();
    },
    onPrefsChange: () => {
      persistPrefs();
      persistLayout();
    },
    onSync: applySync,
  };

  /** The charts of the layout tabs that are not on screen, kept for the session. */
  const parked = createParkedLayouts();

  /**
   * The layout on screen as it is about to be left. It can be kept parked only while the screen holds nothing
   * unsaved, so read this after any pending autosave and before the saved layouts change.
   */
  const leavingLayout = (): Leaving => ({ id: get().savedLayouts.currentId, keep: !get().layoutDirty });

  /** Takes the charts off the screen: parked under the layout being left, or else stopped and emptied. */
  function releaseCharts(leaving: Leaving | null): void {
    const s = get();
    const { charts, chartOrder, activeChartId, arrangementId, layoutSizes, sync, look } = s;
    if (leaving?.keep) parked.park(leaving.id, { charts, chartOrder, activeChartId, arrangementId, layoutSizes, sync, look }, layoutSnapshot(s));
    else for (const old of Object.values(charts)) old.getState().clearData();
  }

  /**
   * Builds the charts of a layout (else one chart from the saved prefs): the state fields for them, with the charts
   * not yet loading. Init and opening a named layout both use it.
   */
  function buildLayout(layout: ParsedLayout | null, prefs: Prefs, custom: readonly Interval[]) {
    const arrangement = layout?.arrangement ?? getArrangement(DEFAULT_ARRANGEMENT_ID)!;
    const records: Array<Partial<Prefs> & { id?: string }> = layout ? layout.charts : [{ ...prefs, id: FIRST_CHART_ID }];
    const built = records.map((rec) => {
      const id = rec.id ?? FIRST_CHART_ID;
      return [id, createChartStore(id, chartInitialFrom(rec, custom), chartEnv)] as const;
    });
    return {
      charts: Object.fromEntries(built),
      chartOrder: built.map(([id]) => id),
      activeChartId: layout?.activeChartId ?? built[0][0],
      arrangementId: arrangement.id,
      layoutSizes: layout?.sizes ?? evenSizes(arrangement),
      sync: layout?.sync ?? DEFAULT_SYNC,
      look: layout?.look ?? 'standard',
      layoutGen: get().layoutGen + 1,
    };
  }

  /** Puts these charts on screen as the working layout and writes `layout.v1` and the prefs. */
  function installCharts(fields: ParkedFields & { layoutGen: number }): void {
    set(fields);
    saveJson(LAYOUT_KEY, layoutSnapshot(get()));
    persistPrefs();
  }

  /** Makes a layout record the working layout: rebuilds the charts and loads each chart's data. */
  function applyLayoutRecord(record: LayoutRecord, leaving: Leaving): void {
    writeLayout.cancel();
    releaseCharts(leaving);
    const fields = buildLayout(parseLayout(record), defaultPrefs, get().customTimeframes);
    installCharts(fields);
    for (const chart of Object.values(fields.charts)) void chart.getState().loadData();
  }

  /** Shows a saved layout: its parked charts when they still match it, else charts built from its record. */
  function showLayout(entry: sl.SavedLayout, leaving: Leaving): void {
    // Taken before the leaving tab is parked, which could otherwise push this one out.
    const kept = parked.take(entry);
    if (!kept) return applyLayoutRecord(entry.layout, leaving);
    writeLayout.cancel();
    releaseCharts(leaving);
    installCharts({ ...kept, layoutGen: get().layoutGen + 1 });
    for (const chart of Object.values(kept.charts)) chart.getState().resume();
  }

  const firstCharts = { [FIRST_CHART_ID]: createChartStore(FIRST_CHART_ID, defaultChart, chartEnv) };
  const firstSizes = evenSizes(getArrangement(DEFAULT_ARRANGEMENT_ID)!);

  return {
    timeZone: browserTimeZone(),
    dockTab: 'backtest',
    dockCollapsed: true,
    dockShownTabs: [...DEFAULT_SHOWN_TABS],
    sidebarWidth: SIDEBAR_DEFAULT,
    pineWidth: PINE_DEFAULT,
    pineOpen: false,
    dockHeight: DOCK_DEFAULT,
    sidePanel: 'watchlist',
    sidePanelCollapsed: false,
    drawingMagnet: false,
    drawingMagnetStrength: 'weak',
    drawingsLocked: false,
    drawingStayMode: false,
    drawingDragToPlace: true,
    drawingHoldStroke: true,
    drawingToolbarAfter: true,
    drawingNewScope: 'chart',
    drawingsHidden: false,
    indicatorsOnChartHidden: false,
    hideTarget: 'indicators',
    drawingDefaults: {},
    drawingRecentColors: sanitizeRecentColors(undefined),
    indicatorDefaults: {},
    indicatorTemplates: {},
    drawingFavorites: [],
    drawingRecentTools: [],
    intervalFavorites: [...DEFAULT_INTERVAL_FAVORITES],
    indicatorFavorites: [],
    indicatorBrowserOpen: false,
    domSettings: { ...DEFAULT_DOM_SETTINGS },
    tapeSettings: { ...DEFAULT_TAPE_SETTINGS },
    domGrouping: {},
    drawingLastTool: {},
    glyphArmed: {},
    glyphRecent: {},
    cursorKind: 'cross',
    favoritesBarPos: { ...DEFAULT_BAR_POS },
    buildTimeframes: false,
    historyLoading: 'scroll',
    barCountdown: true,
    appLook: DEFAULT_LOOK_ID,
    mode: DEFAULT_MODE_ID,
    palette: DEFAULT_PALETTE_ID,
    highLowLabels: true,
    drawByHoldingIntro: true,
    pineHigherBars: 'forming',
    jobPlace: 'browser',
    assistantModel: null,
    customTimeframes: [],
    charts: firstCharts,
    activeChartId: FIRST_CHART_ID,
    arrangementId: DEFAULT_ARRANGEMENT_ID,
    chartOrder: [FIRST_CHART_ID],
    sync: DEFAULT_SYNC,
    look: 'standard',
    layoutSizes: firstSizes,
    layoutGen: 0,
    savedLayouts: sl.seedFrom(
      layoutSnapshot({
        arrangementId: DEFAULT_ARRANGEMENT_ID,
        activeChartId: FIRST_CHART_ID,
        chartOrder: [FIRST_CHART_ID],
        charts: firstCharts,
        layoutSizes: firstSizes,
        sync: DEFAULT_SYNC,
        look: 'standard',
      }),
    ),
    layoutDirty: false,
    layoutTemplates: [],
    datasets: [],
    toasts: [],
    messages: [],
    symbolCatalog: {},
    watchlists: wl.emptyState(),

    updateWatchlists(fn) {
      set({ watchlists: fn(get().watchlists) });
      persistWatchlists();
    },
    createWatchlist: (name) => get().updateWatchlists((s) => wl.createList(s, name)),
    renameWatchlist: (id, name) => get().updateWatchlists((s) => wl.renameList(s, id, name)),
    deleteWatchlist: (id) => get().updateWatchlists((s) => wl.deleteList(s, id)),
    duplicateWatchlist: (id) => get().updateWatchlists((s) => wl.duplicateList(s, id)),
    setActiveWatchlist: (id) => get().updateWatchlists((s) => wl.setActiveList(s, id)),
    addWatchSection: (id, name) => get().updateWatchlists((s) => wl.addSection(s, id, name)),
    renameWatchSection: (id, sec, name) => get().updateWatchlists((s) => wl.renameSection(s, id, sec, name)),
    removeWatchSection: (id, sec) => get().updateWatchlists((s) => wl.removeSection(s, id, sec)),
    moveWatchSection: (id, sec, to) => get().updateWatchlists((s) => wl.moveSection(s, id, sec, to)),
    addWatchItem: (id, item, sec) => get().updateWatchlists((s) => wl.addItem(s, id, item, sec)),
    removeWatchItem: (id, p, sym) => get().updateWatchlists((s) => wl.removeItem(s, id, p, sym)),
    moveWatchItem: (id, p, sym, sec, to) => get().updateWatchlists((s) => wl.moveItem(s, id, p, sym, sec, to)),
    setWatchNote: (id, p, sym, note) => get().updateWatchlists((s) => wl.setNote(s, id, p, sym, note)),
    setWatchItemTags: (id, p, sym, tags) => get().updateWatchlists((s) => wl.setItemTags(s, id, p, sym, tags)),
    createWatchTag: (name, color) => get().updateWatchlists((s) => wl.createTag(s, name, color)),
    renameWatchTag: (id, name) => get().updateWatchlists((s) => wl.renameTag(s, id, name)),
    setWatchTagColor: (id, color) => get().updateWatchlists((s) => wl.setTagColor(s, id, color)),
    deleteWatchTag: (id) => get().updateWatchlists((s) => wl.deleteTag(s, id)),
    importWatchlist(json) {
      const res = wl.importList(json, get().watchlists, providers);
      if (typeof res === 'string') return res;
      set({ watchlists: res });
      persistWatchlists();
      return null;
    },

    flushPersist() {
      persistPrefs.flush();
      writeLayout.flush();
      persistWatchlists.flush();
      persistDatasets.flush();
      flushStorage();
    },

    init() {
      // Saves that cannot reach the server: one error toast (and so one inbox message) per outage, one info toast when it ends.
      stopOutageWatch?.();
      stopOutageWatch = onStorageOutage((e) => {
        if (e.kind === 'down') get().pushToast('error', e.message);
        else if (e.kind === 'up') get().pushToast('info', 'Settings saved again');
        else get().pushToast('error', e.message);
      });
      const migrated = takeMigrationNotice();
      if (migrated) {
        const archived = migrated.archived > 0 ? ` Already on the server, so kept aside: ${migrated.archived}, in ${migrated.file ?? 'an import file'} in the data folder.` : '';
        get().pushMessage('Settings', 'info', `Moved ${migrated.adopted} saved item${migrated.adopted === 1 ? '' : 's'} from this browser to the server.${archived}`);
      }
      // The exchange symbol lists used to be cached in the browser; the server caches them now.
      for (const id of ['binance', 'coinbase', 'kraken', 'bybit', 'okx']) removeKey(`${id}.symbols.v1`);
      const prefs = loadJson<Prefs>(PREFS_KEY, defaultPrefs);
      const datasets = loadJson<Dataset[]>(DATASETS_KEY, []);
      // The charts are built from the saved layout, else from the saved prefs as one chart: they replace the placeholder the store opened with.
      const layout = parseLayout(loadJson<unknown>(LAYOUT_KEY, null));
      const customTimeframes = sanitizeCustomTimeframes(prefs.customTimeframes);
      parked.clearAll();
      releaseCharts(null);
      const fields = buildLayout(layout, prefs, customTimeframes);
      set({
        watchlists: wl.loadWatchlists(providers),
        timeZone: isValidTimeZone(prefs.timeZone) ? prefs.timeZone : browserTimeZone(),
        sidebarWidth: sanitizeStoredSize(prefs.sidebarWidth, SIDEBAR_DEFAULT),
        pineWidth: sanitizeStoredSize(prefs.pineWidth, PINE_DEFAULT),
        dockHeight: sanitizeStoredSize(prefs.dockHeight, DOCK_DEFAULT),
        dockShownTabs: sanitizeShownTabs(prefs.dockShownTabs),
        sidePanel: SIDE_PANEL_SECTIONS.includes(prefs.sidePanel as SidePanelSection) ? (prefs.sidePanel as SidePanelSection) : 'watchlist',
        sidePanelCollapsed: typeof prefs.sidePanelCollapsed === 'boolean' ? prefs.sidePanelCollapsed : false,
        drawingMagnet: prefs.drawingMagnet === true,
        drawingMagnetStrength: prefs.drawingMagnetStrength === 'strong' ? 'strong' : 'weak',
        drawingsLocked: prefs.drawingsLocked === true,
        drawingStayMode: prefs.drawingStayMode === true,
        drawingDragToPlace: (prefs.drawingDragToPlace !== undefined ? prefs.drawingDragToPlace : prefs.drawingDrawByHolding) !== false,
        drawingHoldStroke: prefs.drawingHoldStroke !== false,
        drawingToolbarAfter: prefs.drawingToolbarAfter !== false,
        drawingNewScope: prefs.drawingNewScope === 'layout' || prefs.drawingNewScope === 'all' ? prefs.drawingNewScope : 'chart',
        drawingsHidden: prefs.drawingsHidden === true,
        indicatorsOnChartHidden: prefs.indicatorsOnChartHidden === true,
        hideTarget: prefs.hideTarget === 'drawings' ? 'drawings' : 'indicators',
        drawingDefaults: sanitizeDefaults(prefs.drawingDefaults, toolSettings),
        drawingRecentColors: sanitizeRecentColors(prefs.drawingRecentColors),
        indicatorDefaults: sanitizeIndicatorDefaults(prefs.indicatorDefaults, customTimeframes),
        indicatorTemplates: sanitizeIndicatorTemplates(prefs.indicatorTemplates, customTimeframes),
        drawingFavorites: sanitizeFavorites(prefs.drawingFavorites),
        drawingRecentTools: sanitizeRecentTools(prefs.drawingRecentTools),
        intervalFavorites: sanitizeIntervalFavorites(prefs.intervalFavorites),
        indicatorFavorites: sanitizeIndicatorFavorites(prefs.indicatorFavorites),
        domSettings: sanitizeDomSettings(prefs.domSettings),
        tapeSettings: sanitizeTapeSettings(prefs.tapeSettings),
        domGrouping: sanitizeDomGroupings(prefs.domGrouping),
        drawingLastTool: sanitizeLastTool(prefs.drawingLastTool),
        glyphArmed: sanitizeArmed(prefs.glyphArmed),
        glyphRecent: sanitizeRecent(prefs.glyphRecent),
        cursorKind: sanitizeCursorKind(prefs.cursorKind),
        favoritesBarPos: sanitizeBarPos(prefs.favoritesBarPos),
        buildTimeframes: prefs.buildTimeframes === true,
        historyLoading: prefs.historyLoading === 'all' ? 'all' : 'scroll',
        barCountdown: prefs.barCountdown !== false,
        appLook: sanitizeAppLook(prefs.look),
        mode: sanitizeMode(prefs.mode),
        palette: sanitizePalette(prefs.palette),
        highLowLabels: prefs.highLowLabels !== false,
        drawByHoldingIntro: prefs.drawByHoldingIntro !== false,
        pineHigherBars: prefs.pineHigherBars === 'finished' ? 'finished' : 'forming',
        jobPlace: sanitizeJobSetting(prefs.jobPlace),
        customTimeframes,
        assistantModel: sanitizeModel(prefs.assistantModel),
        datasets: Array.isArray(datasets) ? datasets : [],
        ...fields,
      });
      // The named layouts: the first run, or a corrupt key, makes one "Unnamed" from the working layout (nothing else is touched).
      const stored = sl.loadSavedLayouts();
      const saved = stored && sanitizeSavedIndicators(stored, customTimeframes);
      if (saved) set({ savedLayouts: saved, layoutDirty: sl.isDirty(sl.currentEntry(saved), layoutSnapshot(get())) });
      else commitSaved(sl.seedFrom(layoutSnapshot(get())));
      // Templates are only read here: nothing is written until one is made.
      set({ layoutTemplates: readTemplates(customTimeframes) });
      stopTemplateWatch?.();
      stopTemplateWatch = onSettingChanged(lt.LAYOUT_TEMPLATES_KEY, () => set({ layoutTemplates: readTemplates(get().customTimeframes) }));
      // Another tab or an AI app changed the watchlists. An edit still waiting to be saved here is kept: its save wins.
      stopWatchlistWatch?.();
      stopWatchlistWatch = onSettingChanged(wl.WATCHLISTS_KEY, () => {
        if (!persistWatchlists.pending()) set({ watchlists: wl.loadWatchlists(providers) });
      });
      for (const chart of Object.values(fields.charts)) void chart.getState().loadData();
    },

    saveLayout() {
      const s = get();
      const cur = sl.currentEntry(s.savedLayouts);
      if (!cur) return;
      writeLayout.flush();
      commitSaved(sl.writeSnapshot(get().savedLayouts, cur.id, layoutSnapshot(get())));
    },

    setAutosave(on) {
      const next = sl.setAutosave(get().savedLayouts, on);
      if (next === get().savedLayouts) return;
      commitSaved(next);
      // Turning it on brings the saved layout up to date, so what it holds is never older than the screen.
      if (on) get().saveLayout();
    },

    copyLayout(name) {
      // Flush first: a pending autosave writes into the saved layouts, and the copy must build on that.
      writeLayout.flush();
      const next = sl.copyLayout(get().savedLayouts, name, layoutSnapshot(get()));
      if (next === get().savedLayouts) return false;
      commitSaved(next);
      return true;
    },

    renameLayout(id, name) {
      const next = sl.renameLayout(get().savedLayouts, id, name);
      if (next === get().savedLayouts) return false;
      commitSaved(next);
      return true;
    },

    createLayout(name) {
      if (!sl.cleanName(name)) return false;
      if (get().savedLayouts.autosave) writeLayout.flush();
      const leaving = leavingLayout();
      const from = activeChart().getState();
      const id = FIRST_CHART_ID;
      const record: LayoutRecord = {
        version: LAYOUT_VERSION,
        arrangementId: DEFAULT_ARRANGEMENT_ID,
        activeChartId: id,
        charts: [
          {
            id,
            providerId: from.providerId,
            symbol: from.symbol,
            timeframe: from.timeframe,
            bars: from.bars,
            indicators: defaultChart.indicators,
            btConfig: defaultChart.btConfig,
            showTrades: defaultChart.showTrades,
          },
        ],
        sizes: evenSizes(getArrangement(DEFAULT_ARRANGEMENT_ID)!),
        sync: DEFAULT_SYNC,
      };
      applyLayoutRecord(record, leaving);
      // The entry holds what the rebuilt charts say, so it starts out saved.
      commitSaved(sl.createLayout(get().savedLayouts, name, layoutSnapshot(get())));
      return true;
    },

    openLayout(id) {
      const target = get().savedLayouts.layouts.find((l) => l.id === id);
      if (!target) return false;
      if (id === get().savedLayouts.currentId) return true;
      // With autosave on the pending change reaches the layout being left first; with it off the person was asked.
      if (get().savedLayouts.autosave) writeLayout.flush();
      const leaving = leavingLayout();
      commitSaved(sl.setCurrent(get().savedLayouts, id));
      showLayout(target, leaving);
      refreshDirty();
      return true;
    },

    newTab() {
      get().createLayout(sl.DEFAULT_LAYOUT_NAME);
    },

    closeTab(id) {
      // As in openLayout: with autosave on the pending change reaches the layout being left first.
      if (get().savedLayouts.autosave) writeLayout.flush();
      const before = get().savedLayouts;
      const next = sl.closeTab(before, id);
      if (next === before) return false;
      commitSaved(next);
      parked.drop(id);
      if (next.currentId !== before.currentId) {
        showLayout(sl.currentEntry(next)!, { id, keep: false });
        refreshDirty();
      }
      return true;
    },

    deleteLayout(id) {
      const next = sl.deleteLayout(get().savedLayouts, id);
      if (next === get().savedLayouts) return false;
      commitSaved(next);
      parked.drop(id);
      return true;
    },

    saveAsTemplate(name) {
      return commitTemplates((list) => lt.addTemplate(list, name, layoutSnapshot(get())));
    },

    renameTemplate: (id, name) => commitTemplates((list) => lt.renameTemplate(list, id, name)),
    deleteTemplate: (id) => commitTemplates((list) => lt.deleteTemplate(list, id)),
    setTemplateFavorite: (id, favorite) => commitTemplates((list) => lt.setFavorite(list, id, favorite)),

    useTemplate(id) {
      const template = get().layoutTemplates.find((t) => t.id === id);
      if (!template) return false;
      // As with "New layout": a pending autosave reaches the layout being left first.
      if (get().savedLayouts.autosave) writeLayout.flush();
      applyLayoutRecord(template.layout, leavingLayout());
      commitSaved(sl.createLayout(get().savedLayouts, template.name, layoutSnapshot(get())));
      return true;
    },

    setArrangement(id) {
      const arrangement = getArrangement(id);
      const s = get();
      if (!arrangement || arrangement.id === s.arrangementId) return;
      const charts = { ...s.charts };
      let order = [...s.chartOrder];
      const created: ChartStore[] = [];
      if (arrangement.count > order.length) {
        const from = activeChart().getState();
        while (order.length < arrangement.count) {
          const cid = uid('chart-');
          const store = createChartStore(
            cid,
            { ...defaultChartInitial(), providerId: from.providerId, symbol: from.symbol, timeframe: from.timeframe, bars: from.bars },
            chartEnv,
          );
          charts[cid] = store;
          created.push(store);
          order.push(cid);
        }
      } else {
        for (const cid of order.slice(arrangement.count)) {
          charts[cid].getState().clearData();
          delete charts[cid];
        }
        order = order.slice(0, arrangement.count);
      }
      set({
        arrangementId: arrangement.id,
        chartOrder: order,
        charts,
        activeChartId: order.includes(s.activeChartId) ? s.activeChartId : order[0],
        layoutSizes: evenSizes(arrangement),
      });
      for (const store of created) void store.getState().loadData();
      persistPrefs();
      persistLayout();
    },

    setActiveChart(id) {
      if (!get().charts[id] || id === get().activeChartId) return;
      set({ activeChartId: id });
      persistPrefs();
      persistLayout();
    },

    setSync(key, on) {
      if (get().sync[key] === on) return;
      set({ sync: sanitizeSync({ ...get().sync, [key]: on }) });
      persistLayout();
    },

    setLook(look) {
      if (get().look === look) return;
      set({ look });
      persistLayout();
    },

    copyIndicatorsToOthers() {
      const { charts, chartOrder, activeChartId } = get();
      // Each chart's own prefs change persists the layout and prefs; both writes are debounced into one.
      const count = copyIndicatorsToCharts(charts, chartOrder, activeChartId);
      if (count > 0) get().pushToast('success', `Indicators copied to ${count} ${count === 1 ? 'chart' : 'charts'}`);
      return count;
    },

    setLayoutSizes(sizes) {
      const arrangement = getArrangement(get().arrangementId);
      if (!arrangement) return;
      set({ layoutSizes: sanitizeSizes(sizes, arrangement) });
      persistLayout();
    },

    setBarCountdown(v) {
      set({ barCountdown: v !== false });
      persistPrefs();
    },

    setAppLook(id) {
      const next = sanitizeAppLook(id);
      setActiveLook(next);
      set({ appLook: next });
      persistPrefs();
    },

    setMode(id) {
      const next = sanitizeMode(id);
      setActiveMode(next);
      set({ mode: next });
      persistPrefs();
    },

    setPalette(id) {
      const next = sanitizePalette(id);
      setActivePalette(next);
      set({ palette: next });
      persistPrefs();
    },

    setHighLowLabels(v) {
      set({ highLowLabels: v !== false });
      persistPrefs();
    },

    setDrawByHoldingIntro(v) {
      set({ drawByHoldingIntro: v !== false });
      persistPrefs();
    },

    setHistoryLoading(v) {
      const was = get().historyLoading;
      const next = v === 'all' ? 'all' : 'scroll';
      set({ historyLoading: next });
      persistPrefs();
      if (was === next) return;
      parked.clearAll(); // their bars were loaded the old way
      // The mode changes how many bars a load asks for; a dataset, a chart range and a replay never follow it.
      for (const chart of Object.values(get().charts)) {
        const { activeDatasetId, chartRange, replay } = chart.getState();
        if (activeDatasetId != null || chartRange != null || replay != null) continue;
        void chart.getState().loadData();
      }
    },

    setPineHigherBars(v) {
      const was = get().pineHigherBars;
      const next = v === 'finished' ? 'finished' : 'forming';
      set({ pineHigherBars: next });
      persistPrefs();
      if (was === next) return;
      // A parked chart holds the run back until its tab is shown again.
      for (const chart of [...Object.values(get().charts), ...parked.charts()]) chart.getState().rerunPine();
    },

    setJobPlace(v) {
      set({ jobPlace: sanitizeJobSetting(v) });
      persistPrefs();
    },

    setBuildTimeframes(v) {
      const was = get().buildTimeframes;
      set({ buildTimeframes: v });
      persistPrefs();
      if (was === v) return;
      parked.clearAll(); // their bars were loaded the old way
      for (const chart of Object.values(get().charts)) {
        const { providerId, timeframe, activeDatasetId } = chart.getState();
        const provider = getProvider(providerId);
        if (provider.offline || activeDatasetId != null) continue;
        const native = provider.timeframes.filter((tf) => !(provider.builtTimeframes ?? []).includes(tf));
        if (sourceBase(native, timeframe, 'native') === sourceBase(native, timeframe, 'built')) continue;
        void chart.getState().loadData(); // keeps Live on: it stays set and loadData reconnects it
      }
    },

    addCustomTimeframe(iv) {
      const list = get().customTimeframes;
      if (list.includes(iv) || list.length >= MAX_CUSTOM_TIMEFRAMES) return;
      set({ customTimeframes: [...list, iv] });
      persistPrefs();
    },

    removeCustomTimeframe(iv) {
      set({ customTimeframes: get().customTimeframes.filter((x) => x !== iv) });
      persistPrefs();
      for (const chart of Object.values(get().charts)) {
        const { timeframe, providerId, activeDatasetId } = chart.getState();
        if (timeframe !== iv) continue;
        chart.getState().setTimeframe(getProvider(providerId).defaultTimeframe, { load: activeDatasetId == null, broadcast: false });
      }
    },

    setDockTab(tab) {
      set({ dockTab: tab, dockCollapsed: false });
    },

    applyBacktestHandoff(h) {
      const chart = get().charts[get().activeChartId];
      if (h.providerId && h.symbol && h.timeframe) {
        // One load: the timeframe is set quietly, then the market opens and loads.
        chart.getState().setTimeframe(h.timeframe, { load: false, broadcast: false });
        chart.getState().openWatchItem(h.providerId, h.symbol, { broadcast: false });
      }
      chart.getState().setBtConfig({
        strategyId: h.strategyId,
        params: { ...DEFAULT_PARAMS[h.strategyId], ...h.params },
        feeBps: h.feeBps,
        slippageBps: h.slippageBps,
        stopLossPct: h.stopLossPct,
        takeProfitPct: h.takeProfitPct,
        allowShort: h.allowShort,
        initialCapital: h.initialCapital,
        positionSizePct: h.positionSizePct,
        riskPct: h.riskPct,
        // A link without the volatility exits clears them.
        stopMode: h.stopMode,
        stopAtrMult: h.stopAtrMult,
        takeProfitMode: h.takeProfitMode,
        takeProfitAtrMult: h.takeProfitAtrMult,
        takeProfitR: h.takeProfitR,
        trailMode: h.trailMode,
        trailPct: h.trailPct,
        trailAtrMult: h.trailAtrMult,
        atrLength: h.atrLength,
        atrTimeframe: h.atrTimeframe,
        pineInputs: undefined,
        // A link without indicator roles clears them.
        pineRoles: h.pineRoles,
      });
      get().setDockTab('backtest');
      const settings = handoffSettingsText(h);
      const market = h.providerId && h.symbol && h.timeframe ? ` on ${h.symbol} ${h.timeframe}` : '';
      get().pushToast(
        'info',
        `Backtest set from the strategy maker${market}: ${getStrategy(h.strategyId).name}${settings ? ` (${settings})` : ''}.${h.source ? ` It was found on ${h.source}; run` : ' Run'} it on the same data to see the same trades.`,
      );
    },

    setDockCollapsed(collapsed) {
      set({ dockCollapsed: collapsed });
    },

    setDockTabShown(tab, shown) {
      const next = sanitizeShownTabs(shown ? [...get().dockShownTabs, tab] : get().dockShownTabs.filter((t) => t !== tab));
      set({ dockShownTabs: next, ...(!shown && get().dockTab === tab ? { dockTab: 'balances' as const } : {}) });
      persistPrefs();
    },

    setSidebarWidth(px) {
      set({ sidebarWidth: sanitizeStoredSize(px, SIDEBAR_DEFAULT) });
      persistPrefs();
    },

    setPineWidth(px) {
      set({ pineWidth: sanitizeStoredSize(px, PINE_DEFAULT) });
      persistPrefs();
    },

    setSidePanel(section) {
      if (!SIDE_PANEL_SECTIONS.includes(section)) return;
      set({ sidePanel: section });
      persistPrefs();
    },

    setAssistantModel(model) {
      set({ assistantModel: sanitizeModel(model) });
      persistPrefs();
    },

    setSidePanelCollapsed(collapsed) {
      set({ sidePanelCollapsed: collapsed === true });
      persistPrefs();
    },

    setTapeSettings(patch) {
      set({ tapeSettings: sanitizeTapeSettings({ ...get().tapeSettings, ...patch }) });
      persistPrefs();
    },

    resetTapeSettings() {
      set({ tapeSettings: { ...DEFAULT_TAPE_SETTINGS } });
      persistPrefs();
    },

    setDomSettings(patch) {
      set({ domSettings: sanitizeDomSettings({ ...get().domSettings, ...patch }) });
      persistPrefs();
    },

    resetDomSettings() {
      set({ domSettings: { ...DEFAULT_DOM_SETTINGS } });
      persistPrefs();
    },

    setDomGrouping(market, grouping) {
      set({ domGrouping: withDomGrouping(get().domGrouping, market, grouping) });
      persistPrefs();
    },

    setDockHeight(px) {
      set({ dockHeight: sanitizeStoredSize(px, DOCK_DEFAULT) });
      persistPrefs();
    },

    openIndicatorBrowser() {
      set({ indicatorBrowserOpen: true });
    },

    closeIndicatorBrowser() {
      set({ indicatorBrowserOpen: false });
    },

    toggleIndicatorFavorite(id) {
      const cur = get().indicatorFavorites;
      const next = cur.includes(id) ? cur.filter((x) => x !== id) : sanitizeIndicatorFavorites([...cur, id]);
      set({ indicatorFavorites: next });
      persistPrefs();
    },

    openPineEditor(id) {
      activeChart().setState({ selectedPineId: id });
      set({ pineOpen: true });
    },

    closePineEditor() {
      set({ pineOpen: false });
    },

    togglePineEditor() {
      set((s) => ({ pineOpen: !s.pineOpen }));
    },

    setTimeZone(tz) {
      if (!isValidTimeZone(tz)) return;
      set({ timeZone: tz });
      persistPrefs();
    },

    setDrawingMagnet(v) {
      set({ drawingMagnet: v });
      persistPrefs();
    },

    setDrawingMagnetStrength(v) {
      set({ drawingMagnetStrength: v });
      persistPrefs();
    },

    setDrawingsLocked(v) {
      set({ drawingsLocked: v });
      persistPrefs();
    },

    setDrawingStayMode(v) {
      set({ drawingStayMode: v });
      persistPrefs();
    },

    setDrawingDragToPlace(v) {
      set({ drawingDragToPlace: v });
      persistPrefs();
    },

    setDrawingHoldStroke(v) {
      set({ drawingHoldStroke: v });
      persistPrefs();
    },

    setDrawingToolbarAfter(v) {
      set({ drawingToolbarAfter: v });
      persistPrefs();
    },

    setDrawingNewScope(v) {
      set({ drawingNewScope: v });
      persistPrefs();
    },

    setDrawingsHidden(v) {
      set({ drawingsHidden: v });
      persistPrefs();
    },

    setIndicatorsOnChartHidden(v) {
      set({ indicatorsOnChartHidden: v });
      persistPrefs();
    },

    setHideTarget(v) {
      set({ hideTarget: v });
      persistPrefs();
    },

    setDrawingRecentColors(colors) {
      set({ drawingRecentColors: sanitizeRecentColors(colors) });
      persistPrefs();
    },

    setDrawingDefault(tool, style) {
      const fields = toolSettings(tool);
      if (!fields) return;
      const next = { ...get().drawingDefaults };
      delete next[tool];
      const valid = style ? sanitizeDefaults({ [tool]: style }, toolSettings)[tool] : undefined;
      if (valid) next[tool] = valid;
      set({ drawingDefaults: next });
      persistPrefs();
    },

    setIndicatorDefault(kind, value) {
      const next = { ...get().indicatorDefaults };
      delete next[kind];
      const valid = value ? cleanIndicatorDefault(kind, value, get().customTimeframes) : null;
      if (valid) next[kind] = valid;
      set({ indicatorDefaults: next });
      persistPrefs();
    },

    saveIndicatorTemplate(key, template) {
      const valid = cleanIndicatorTemplate(key, template, get().customTimeframes);
      if (!valid) return;
      const list = get().indicatorTemplates[key] ?? [];
      const next = list.some((t) => t.name === valid.name) ? list.map((t) => (t.name === valid.name ? valid : t)) : [...list, valid];
      set({ indicatorTemplates: { ...get().indicatorTemplates, [key]: next } });
      persistPrefs();
    },

    deleteIndicatorTemplate(key, name) {
      const { [key]: list = [], ...rest } = get().indicatorTemplates;
      const next = list.filter((t) => t.name !== name);
      set({ indicatorTemplates: next.length > 0 ? { ...rest, [key]: next } : rest });
      persistPrefs();
    },

    toggleDrawingFavorite(key) {
      const cur = get().drawingFavorites;
      const next = cur.includes(key) ? cur.filter((k) => k !== key) : sanitizeFavorites([...cur, key]);
      set({ drawingFavorites: next });
      persistPrefs();
    },

    toggleIntervalFavorite(iv) {
      const cur = get().intervalFavorites;
      const next = cur.includes(iv) ? cur.filter((x) => x !== iv) : sanitizeIntervalFavorites([...cur, iv]);
      set({ intervalFavorites: next });
      persistPrefs();
    },

    setDrawingLastTool(group, key) {
      const cur = get().drawingLastTool;
      const next = sanitizeLastTool({ ...cur, [group]: key });
      if (next[group] !== key) return; // not an entry of that family
      set({ drawingLastTool: { ...cur, [group]: key } });
      persistPrefs();
    },

    addRecentTool(key) {
      const cur = get().drawingRecentTools;
      const next = withRecentTool(cur, key);
      if (next.join() === cur.join()) return;
      set({ drawingRecentTools: next });
      persistPrefs();
    },

    pickGlyph(tool, id) {
      if (!isGlyphKind(tool) || !id) return;
      const { glyphArmed, glyphRecent } = get();
      set({ glyphArmed: { ...glyphArmed, [tool]: id }, glyphRecent: sanitizeRecent({ ...glyphRecent, [tool]: withRecent(glyphRecent[tool], id) }) });
      persistPrefs();
    },

    setCursorKind(kind) {
      set({ cursorKind: sanitizeCursorKind(kind) });
      persistPrefs();
    },

    setFavoritesBarPos(pos) {
      set({ favoritesBarPos: sanitizeBarPos(pos) });
      persistPrefs();
    },

    async loadSymbolCatalog(providerId) {
      if (get().symbolCatalog[providerId]) return;
      const provider = getProvider(providerId);
      if (!provider.listSymbols) return;
      let list: SymbolSuggestion[];
      try {
        list = await provider.listSymbols();
        if (list.length === 0) list = provider.popularSymbols;
      } catch {
        list = provider.popularSymbols;
      }
      set({ symbolCatalog: { ...get().symbolCatalog, [providerId]: list } });
    },

    addSymbolToWatchlist(sug, providerId = activeChart().getState().providerId) {
      const { watchlists } = get();
      const list = watchlists.lists.find((l) => l.id === watchlists.activeListId);
      if (!list) return;
      const exists = list.sections.some((sec) =>
        sec.items.some((it) => it.providerId === providerId && it.symbol === sug.symbol),
      );
      const name = toPrefixed(providerId, sug.symbol);
      if (exists) {
        get().pushToast('info', `${name} is already in ${list.name}.`);
        return;
      }
      get().updateWatchlists((s) =>
        wl.addItem(s, s.activeListId, { providerId, symbol: sug.symbol, label: sug.label }),
      );
      get().pushToast('success', `Added ${name} to ${list.name}.`);
    },

    pushToast(kind, text) {
      const id = uid('toast_');
      set({ toasts: [...get().toasts, { id, kind, text }] });
      if (kind === 'error') get().pushMessage(toastSource(text), 'error', text);
      setTimeout(() => get().dismissToast(id), kind === 'error' ? 9000 : 5000);
    },

    pushMessage(source, severity, text) {
      const msg: InboxMessage = { id: uid('msg_'), time: Date.now(), source, severity, text, read: false };
      set({ messages: appendMessage(get().messages, msg) });
    },

    markMessagesRead() {
      set({ messages: markAllRead(get().messages) });
    },

    clearMessages() {
      set({ messages: [] });
    },

    dismissToast(id) {
      set({ toasts: get().toasts.filter((t) => t.id !== id) });
    },
  };
});

/** The chart the panels outside the chart are bound to, for imperative callers. */
export function getActiveChart(): ChartStore {
  const s = useStore.getState();
  return s.charts[s.activeChartId];
}
