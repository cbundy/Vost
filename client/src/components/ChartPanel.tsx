import { chartTheme, downColor, theme, themeFont, upColor, useAppearance } from '../lib/theme';
import {
  ColorType,
  CrosshairMode,
  LineStyle,
  LineType,
  type IChartApi,
  type ISeriesApi,
  type LogicalRange,
  type ISeriesMarkersPluginApi,
  type LineWidth,
  type MouseEventParams,
  type SeriesMarker,
  type Time,
  type UTCTimestamp,
} from 'lightweight-charts';
import { AreaSeries, HistogramSeries, LineSeries, createChart, createSeriesMarkers } from '../lib/chartEngine';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Candle } from '../types';
import { candlesToCsv, downloadDataUrl, downloadFile, sanitizeFileName } from '../lib/export';
import { fmtTime } from '../lib/format';
import { legendAdjustment, legendHtml, writeLegend, type LegendBar } from '../lib/legend';
import { IntervalList } from './IntervalList';
import { marketBadge } from '../lib/marketBadge';
import { useMarketInfo } from './useMarketInfo';
import { ChartContextMenu } from './ChartContextMenu';
import { ChartRangeBar } from './ChartRangeBar';
import { PerpStatsStrip } from './PerpStatsStrip';
import { fmtTick } from '../lib/time';
import { newPaneState, releasePanes, sizePanes, usePaneLegends, type OverlayReg, type PaneReg, type PaneState } from './usePaneLegends';
import { INDICATOR_META, hexToRgba, isSubPaneKind, type ComputedSeries, type IndicatorSpec } from '../lib/indicatorCompute';
import { includingZero } from './options/exposureHistory';
import { NO_OPTIONS_INPUTS } from './options/optionsInputs';
import { FlowHint } from './options/FlowHint';
import { compactMoney } from '../lib/options';
import { seriesFormat, styledLevel, withOpacity, type StyledBuiltin } from '../lib/plotStyle';
import { breakColors, nameTitle } from '../lib/plotStyleOptions';
import { indicatorShortName } from '../lib/indicatorSettings';
import { indicatorDrawn } from '../lib/indicatorSettings';
import { eyeClick, onChartIndicator, pickHide, type HideFlags } from '../lib/hideMenu';
import { drawnSignature } from '../lib/drawnIndicators';
import { computedIndicator, styledIndicator } from './chart/computedIndicators';
import { syncFill } from './chart/indicatorFills';
import { createSwitchScheduler, fillSteps } from './chart/switchScheduler';
import { getProvider } from '../lib/providers';
import { LARGE_DATA_BARS } from '../lib/afterPaint';
import { useStore } from '../state/store';
import { canPageOlder, selectDataCandles } from '../state/chart';
import { IndicatorSettingsDialog } from './IndicatorSettingsDialog';
import { PaneLegendActions, PriceLegendRows } from './IndicatorLegend';
import { builtinParams, priceLegendRows } from '../lib/paneLegend';
import { usePineSeries } from './usePineSeries';
import { useBarCountdown } from './chart/useBarCountdown';
import { useOptionsStudies, type FedSeries } from './options/useOptionsStudies';
import { useBookHeatmap } from './chart/useBookHeatmap';
import { useFootprint } from './chart/useFootprint';
import { ClusterSearchDialog } from './ClusterSearchDialog';
import { useTpo } from './chart/useTpo';
import { FootprintInspector } from './FootprintInspector';
import { FootprintSettingsDialog } from './FootprintSettingsDialog';
import { TpoSettingsDialog } from './TpoSettingsDialog';
import { useTradingLines } from './chart/useTradingLines';
import { chartPaint } from './chart/chartPaint';
import { useTapeMarket } from './chart/useTapeMarket';
import { TapeView } from './TapeView';
import { QuickTradePill } from './trading/QuickTradePill';
import { usePriceScale, type PriceScaleControl } from './chart/usePriceScale';
import { usePriceScaleSync } from './chart/usePriceScaleSync';
import { CameraIcon, DownloadIcon, ResetIcon, UpDownIcon } from './Icons';
import { PriceScaleButtons } from './PriceScaleButtons';
import { useVisibleHighLow } from './chart/useVisibleHighLow';
import { mergeBarColors, sameBarColors } from '../lib/pine/barColors';
import { useDrawings } from './chart/useDrawings';
import { itemAt, mainItems, tickItems, type MainItem } from '../lib/chartTypes';
import { MainSeriesView, mainSeriesColors, type MainSeriesApi } from './chart/mainSeries';
import { DrawingTextEditor } from './DrawingTextEditor';
import { DrawingToolbar } from './DrawingToolbar';
import { DrawingSettingsDialog } from './DrawingSettingsDialog';
import { IconPicker } from './IconPicker';
import { isGlyphKind } from '../lib/iconSets/types';
import { DrawingMenu, DrawingRail, type DrawingControls } from './DrawingRail';
import { performRemove, removeCounts, type RemoveTargets } from '../lib/removeMenu';
import { FavoritesBar } from './FavoritesBar';
import { useMediaQuery } from '../lib/useMediaQuery';
import { historyNeededFrom, resetLogicalRange, resetRangeKey } from '../lib/quickRange';
import { HISTORY_PREFETCH_BARS } from '../lib/historyPaging';
import { barSeconds } from '../lib/backtest/higherTimeframe';
import { carriedView, isAssetSwitch, logicalAtTime, windowBars, type SeriesIdentity } from '../lib/carryView';
import { MIN_RANGE_BARS } from '../lib/timeRange';
import { useChart, useChartStore } from '../state/chartContext';
import { captureView, restorePriceScales, restoreTimeView, type ViewMemo } from './chart/tabView';
import { registerVisibleRange } from '../lib/visibleRange';
import { barTimeAt, drivesTime, publishCrosshair, publishTimeRange, sameTimeRange, setHovered, subscribe, type TimeRangeSync } from '../lib/layoutSync';

type IndEntry = {
  series: ISeriesApi<'Line'> | ISeriesApi<'Histogram'> | ISeriesApi<'Area'>;
  kind: ComputedSeries['kind'];
};

const RIGHT_OFFSET = 3;
/** The price scale of a money pane labels its values as the Options panel does. */
const MONEY_FORMAT = { type: 'custom' as const, formatter: compactMoney, minMove: 1 };
const LINE_STYLE = { solid: LineStyle.Solid, dashed: LineStyle.Dashed, dotted: LineStyle.Dotted } as const;

function mapIndicatorPoint(st: StyledBuiltin, point: { time: number; value?: number; color?: string; breakAfter?: true }) {
  const time = point.time as UTCTimestamp;
  if (point.value === undefined) return { time };
  if (st.type === 'histogram') return { time, value: point.value, color: point.color ?? st.color };
  if (point.breakAfter && st.type !== 'circles') return { time, value: point.value, ...breakColors(st.type === 'area' ? 'area' : 'line', st.color) };
  if (point.color) return { time, value: point.value, ...(st.type === 'area' ? { lineColor: point.color } : { color: point.color }) };
  return { time, value: point.value };
}

export function ChartPanel({
  onImportCsv,
  onAddAlert,
  active = true,
}: {
  onImportCsv: () => void;
  onAddAlert: (level: number) => void;
  /** Whether this is the chart the top bar acts on: only that chart takes the drawing keyboard shortcuts. */
  active?: boolean;
}) {
  const chartStore = useChartStore();
  const candles = useChart((s) => s.candles);
  const dataKey = useChart((s) => s.dataKey);
  const dataLabel = useChart((s) => s.dataLabel);
  const activeDatasetId = useChart((s) => s.activeDatasetId);
  const chartSymbol = useChart((s) => s.symbol);
  const indicators = useChart((s) => s.indicators);
  const removeIndicators = useChart((s) => s.removeIndicators);
  const btResult = useChart((s) => s.btResult);
  const showTrades = useChart((s) => s.showTrades);
  const setShowTrades = useChart((s) => s.setShowTrades);
  const chartType = useChart((s) => s.chartType);
  const priceScaleMode = useChart((s) => s.priceScaleMode);
  const setPriceScaleMode = useChart((s) => s.setPriceScaleMode);
  const loadState = useChart((s) => s.loadState);
  const pineRuns = useChart((s) => s.pineRuns);
  const providerId = useChart((s) => s.providerId);
  const setProvider = useChart((s) => s.setProvider);
  const timeZone = useStore((s) => s.timeZone);
  const timeframe = useChart((s) => s.timeframe);
  const indicatorsHidden = useStore((s) => s.indicatorsOnChartHidden);
  const hideTarget = useStore((s) => s.hideTarget);
  /** The Pine results that say which scripts are on the price chart: read only while those are hidden. */
  const concealingRuns = indicatorsHidden ? pineRuns : null;
  /**
   * The indicators drawn at this timeframe: the one rule (see lib/indicatorSettings) every drawing site uses, less the
   * onchart ones while the rail hides them. The list stays the same object while it draws the same, so a timeframe switch
   * replaces data and rebuilds nothing.
   */
  const filtered = useMemo(
    () => indicators.filter((i) => indicatorDrawn(i, timeframe) && !(concealingRuns && onChartIndicator(i, concealingRuns[i.id]))),
    [indicators, timeframe, concealingRuns],
  );
  const signature = useMemo(() => drawnSignature(filtered), [filtered]);
  const drawn = useMemo(() => filtered, [signature]); // eslint-disable-line react-hooks/exhaustive-deps
  const replayPhase = useChart((s) => s.replay?.phase ?? null);
  /** During replay: the last visible bar's time, the cut-off for trade markers and Pine output. */
  const replayCutoff = replayPhase === 'active' ? (candles[candles.length - 1]?.time ?? null) : null;

  const containerRef = useRef<HTMLDivElement | null>(null);
  const legendRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const mainSeriesRef = useRef<MainSeriesApi | null>(null);
  /** The items the main series holds: what the legend and the countdown read the drawn values and colour from. */
  const itemsRef = useRef<MainItem[]>([]);
  const markersRef = useRef<ISeriesMarkersPluginApi<Time> | null>(null);
  const indMapRef = useRef(new Map<string, IndEntry>());
  const lastDataKeyRef = useRef('');
  const lastLeftEdgeRef = useRef<number | null>(null);
  const lastSeriesRef = useRef<SeriesIdentity | null>(null);
  /** Set from an asset switch until its carried window is shown: the views in between are not scroll backs. */
  const carryingRef = useRef(false);
  const lastIndicatorsRef = useRef<unknown>(null);
  const lastCandlesRef = useRef<typeof candles | null>(null);
  const savedRangeRef = useRef<{ from: number; to: number } | null>(null);
  /** The layout tab view being put back, until the chart shows it. */
  const restoringRef = useRef<ViewMemo | null>(null);
  const priceScaleRef = useRef<PriceScaleControl | null>(null);
  const [chartApi, setChartApi] = useState<IChartApi | null>(null);
  const paneEpochRef = useRef(0);
  /** Counts the switches whose last data has arrived: the pane legends read the series again then. */
  const [filled, setFilled] = useState(0);
  const [switcher] = useState(() => createSwitchScheduler({
    currentKey: () => chartStore.getState().dataKey,
    onBusy: (busy) => {
      // Marked on the element for whatever waits for the chart to be whole again (the captures).
      containerRef.current?.toggleAttribute('data-switching', busy);
      if (!busy) setFilled((n) => n + 1);
    },
  }));
  /** The bars the main series was last sent in full, which after a cancelled switch are not the last ones seen. */
  const shownCandlesRef = useRef<Candle[] | null>(null);
  const paneStateRef = useRef<PaneState>(newPaneState());
  const paneLegendsRef = useRef<HTMLDivElement | null>(null);
  const legendRowsRef = useRef<HTMLDivElement | null>(null);
  /** The indicator whose settings dialog is open from a legend row. */
  const settingsId = useChart((s) => s.settingsId);
  const setSettingsId = useChart((s) => s.openIndicatorSettings);

  const precision = useMemo(() => {
    const last = candles[candles.length - 1];
    if (!last) return 2;
    const p = Math.abs(last.close);
    if (p >= 1000) return 2;
    if (p >= 1) return 2;
    if (p >= 0.01) return 4;
    return 6;
  }, [candles]);

  /* ---------------- create chart once ---------------- */
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const chart = createChart(el, {
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: chartTheme.background },
        textColor: chartTheme.text,
        fontSize: 11,
        fontFamily: themeFont().ui,
        panes: { separatorColor: chartTheme.paneSeparator, separatorHoverColor: chartTheme.paneSeparatorHover },
      },
      grid: {
        vertLines: { color: chartTheme.grid },
        horzLines: { color: chartTheme.grid },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { color: chartTheme.crosshair, labelBackgroundColor: chartTheme.crosshairLabel },
        horzLine: { color: chartTheme.crosshair, labelBackgroundColor: chartTheme.crosshairLabel },
      },
      rightPriceScale: { borderColor: chartTheme.scaleBorder },
      timeScale: {
        borderColor: chartTheme.scaleBorder,
        timeVisible: true,
        secondsVisible: false,
        rightOffset: RIGHT_OFFSET,
        tickMarkFormatter: (t: Time, type: number) => fmtTick(t as number, type, useStore.getState().timeZone),
      },
      localization: {
        locale: 'en-US',
        timeFormatter: (t: Time) => fmtTime(t as number, { timeZone: useStore.getState().timeZone }),
      },
    });

    const mainSeries: MainSeriesApi = chart.addCustomSeries(new MainSeriesView(), {
      chartType: chartStore.getState().chartType,
      ...mainSeriesColors(),
      priceLineWidth: 1,
      priceLineStyle: LineStyle.Dotted,
    });

    chart.panes()[0]?.setStretchFactor(1); // the price pane is 1; a new sub pane is DEFAULT_SUB_FACTOR of it
    chartRef.current = chart;
    mainSeriesRef.current = mainSeries;
    markersRef.current = createSeriesMarkers(mainSeries, []);
    setChartApi(chart);

    return () => {
      // The view goes with the chart's store, for when its layout tab is shown again. A view still being restored is
      // not yet what the chart shows: the memo being applied stays.
      const view = restoringRef.current ?? captureView(chart, shownCandlesRef.current ?? [], lastDataKeyRef.current, savedRangeRef.current);
      if (view) chartStore.setState({ viewMemo: view });
      restoringRef.current = null;
      markersRef.current = null;
      mainSeriesRef.current = null;
      itemsRef.current = [];
      chartRef.current = null;
      indMapRef.current.clear();
      switcher.cancel();
      lastDataKeyRef.current = ''; // a new chart starts empty
      shownCandlesRef.current = null;
      setChartApi(null);
      chart.remove();
    };
  }, []);

  /* ---------------- theme change: repaint the chart in place (the main series follows in its own effect) ---------------- */
  const appearance = useAppearance();
  useEffect(() => {
    const repaint = () => chartRef.current?.applyOptions(chartPaint());
    repaint();
    // A bundled face may still be downloading: once it is ready, apply the options again so the axis text does
    // not stay on the fallback font.
    let live = true;
    const faces = themeFont().faces;
    if (faces.length && typeof document !== 'undefined' && document.fonts) {
      void Promise.all(faces.map((f) => document.fonts.load(`12px "${f}"`)))
        .then(() => { if (live) repaint(); })
        .catch(() => {});
    }
    return () => { live = false; };
  }, [appearance]);

  /* ---------------- price precision ---------------- */
  useEffect(() => {
    const series = mainSeriesRef.current;
    if (!series) return;
    series.applyOptions({
      priceFormat: { type: 'price', precision, minMove: Number(`1e-${precision}`) },
    });
  }, [precision]);

  /* What the server-fed studies are computed from, and why one of them draws nothing: set below, at each render. */
  const optionsInputsRef = useRef(NO_OPTIONS_INPUTS);
  const fedNotesRef = useRef<FedSeries['notes']>({});
  const styledNow = (spec: IndicatorSpec, bars: Candle[]) => styledIndicator(spec, bars, optionsInputsRef.current);

  /* ---------------- rebuild indicator series ---------------- */
  useEffect(() => {
    const chart = chartApi;
    if (!chart) return;
    switcher.flush(); // queued steps may write to the series removed below
    paneEpochRef.current++; // panes are dropped below: pine series must be rebuilt
    // Keep the sizes the user dragged the sub panes to, per indicator id, before removing series empties and drops them.
    releasePanes(chart, paneStateRef.current, 'all', new Set(indicators.map((i) => i.id)));
    paneStateRef.current.overlays.clear(); // the Pine ones are rebuilt too: the epoch above says so

    for (const { series } of indMapRef.current.values()) {
      try {
        chart.removeSeries(series);
      } catch {
        /* already gone */
      }
    }
    indMapRef.current.clear();

    // Drop sub panes (they are re-created below in order).
    for (let i = chart.panes().length - 1; i >= 1; i--) {
      try {
        chart.removePane(i);
      } catch {
        /* pane busy */
      }
    }

    const visible = drawn;
    const subPaned = visible.filter((s) => isSubPaneKind(s.kind));
    for (let i = 0; i < subPaned.length; i++) chart.addPane();
    sizePanes(
      chart,
      paneStateRef.current,
      subPaned.map((s, i) => ({ id: s.id, paneIndex: 1 + i })),
    );

    let subIdx = 0;
    for (const spec of visible) {
      const styled = styledNow(spec, chartStore.getState().candles);
      if (styled.length === 0) continue;
      let paneIndex = 0;
      if (styled[0].cs.pane === 'sub') {
        paneIndex = 1 + subIdx;
        subIdx++;
      }
      const legendEntries: PaneReg['entries'] = [];
      const overlayEntries: OverlayReg['entries'] = [];
      for (const { cs, st } of styled) {
        if (!st.visible) continue;
        const fmt = seriesFormat(spec.style, cs.pane !== 'volume');
        const title = nameTitle(spec.style, fmt.lastValueVisible, indicatorShortName(spec.kind, ''));
        const priceLine = { priceLineVisible: st.priceLine, ...(st.priceLine && { priceLineColor: st.color }) };
        const priceFormat = fmt.priceFormat ?? (cs.money ? MONEY_FORMAT : seriesFormat({ precision: cs.precision }, false).priceFormat);
        const zero = (cs.money || cs.zeroScale) && { autoscaleInfoProvider: includingZero };
        let series: IndEntry['series'];
        if (st.type === 'histogram') {
          series = chart.addSeries(
            HistogramSeries,
            {
              color: st.color,
              priceFormat: priceFormat ?? { type: cs.pane === 'volume' ? 'volume' : 'price' },
              ...zero,
              priceScaleId: cs.pane === 'volume' ? 'volume' : 'right',
              lastValueVisible: fmt.lastValueVisible,
              ...title,
              ...priceLine,
            },
            paneIndex,
          );
          if (cs.pane === 'volume') {
            chart.priceScale('volume').applyOptions({ scaleMargins: { top: 0.8, bottom: 0 } });
          }
        } else if (st.type === 'area') {
          series = chart.addSeries(
            AreaSeries,
            {
              lineColor: st.color,
              topColor: withOpacity(st.color, 35),
              bottomColor: withOpacity(st.color, 0),
              lineWidth: st.width as LineWidth,
              lineStyle: LINE_STYLE[st.lineStyle],
              ...(st.curved && { lineType: LineType.Curved }),
              ...title,
              ...(priceFormat && { priceFormat }),
              ...zero,
              lastValueVisible: fmt.lastValueVisible,
              crosshairMarkerVisible: false,
              priceScaleId: cs.pane === 'volume' ? 'volume' : 'right',
              ...priceLine,
            },
            paneIndex,
          );
          if (cs.pane === 'volume') {
            chart.priceScale('volume').applyOptions({ scaleMargins: { top: 0.8, bottom: 0 } });
          }
        } else {
          series = chart.addSeries(
            LineSeries,
            {
              color: st.color,
              lineWidth: st.width as LineWidth,
              lineStyle: LINE_STYLE[st.lineStyle],
              ...(st.type === 'step' && { lineType: LineType.WithSteps }),
              ...(st.curved && { lineType: LineType.Curved }),
              ...title,
              ...(st.type === 'circles' && { lineVisible: false, pointMarkersVisible: true, pointMarkersRadius: st.width + 1 }),
              ...(priceFormat && { priceFormat }),
              ...zero,
              lastValueVisible: fmt.lastValueVisible,
              crosshairMarkerVisible: false,
              priceScaleId: cs.pane === 'volume' ? 'volume' : 'right',
              ...priceLine,
            },
            paneIndex,
          );
          if (cs.pane === 'volume') {
            chart.priceScale('volume').applyOptions({ scaleMargins: { top: 0.8, bottom: 0 } });
          }
        }
        for (const pl of cs.priceLines ?? []) {
          const level = styledLevel(pl, spec.style);
          if (!level) continue;
          series.createPriceLine({
            price: pl.value,
            color: level.color,
            lineWidth: level.width as LineWidth,
            lineStyle: LINE_STYLE[level.lineStyle],
            axisLabelVisible: true,
            title: '',
          });
        }
        if (cs.pane === 'volume') series.attachPrimitive(footprint.stripRoom);
        indMapRef.current.set(`${spec.id}|${cs.key}`, { series, kind: cs.kind });
        const entry = { title: cs.title, color: st.color, series: series as never, ...(cs.pane === 'volume' && { compact: true }) };
        if (cs.pane === 'sub') legendEntries.push(entry);
        else overlayEntries.push(entry);
      }
      // The status line's values can be turned off: the row keeps its name and buttons.
      const valuesOn = spec.style?.valuesInStatusLine !== false;
      const precision = spec.style?.precision ?? styled[0].cs.precision;
      const shownOverlay = valuesOn ? overlayEntries : [];
      const shownLegend = valuesOn ? legendEntries : [];
      if (overlayEntries.length > 0) {
        // One plot: the row's name already says what it is.
        paneStateRef.current.overlays.set(spec.id, {
          id: spec.id,
          source: 'builtin',
          precision,
          entries: shownOverlay.length === 1 ? [{ ...shownOverlay[0], title: '' }] : shownOverlay,
        });
      }
      if (paneIndex > 0) {
        paneStateRef.current.panes.set(spec.id, {
          id: spec.id,
          source: 'builtin',
          paneIndex,
          name: INDICATOR_META[spec.kind].name,
          params: builtinParams(spec),
          precision,
          ...(styled.some(({ cs }) => cs.money) && { money: true }),
          // Read at each write of the legend; only the server-fed kinds ever have one.
          note: () => fedNotesRef.current[spec.kind] ?? null,
          nameHidden: spec.style?.nameInLegend === false,
          // One plot: the name already says what it is.
          entries: shownLegend.length === 1 ? [{ ...shownLegend[0], title: '' }] : shownLegend,
        });
      }
    }
  }, [chartApi, drawn]);

  const clearPineSteps = usePineSeries(chartApi, drawn, pineRuns, paneEpochRef, replayCutoff, paneStateRef, dataKey, switcher);
  /* barcolor() of the visible Pine scripts: kept as the same map while its content is unchanged. */
  const mergedBarColors = useMemo(() => mergeBarColors(drawn, pineRuns, replayCutoff, dataKey), [drawn, pineRuns, replayCutoff, dataKey]);
  const barColorsRef = useRef(mergedBarColors);
  if (!sameBarColors(barColorsRef.current, mergedBarColors)) barColorsRef.current = mergedBarColors;
  const barColors = barColorsRef.current;
  /** The colors the main series was last sent. */
  const sentBarColorsRef = useRef<Map<number, string>>(barColors);
  const narrow = useMediaQuery('(max-width: 600px)');
  /* The crosshair lines follow the cursor kind (the price and time labels stay in every kind). */
  const cursorKind = useStore((s) => s.cursorKind);
  useEffect(() => {
    const lines = cursorKind === 'cross';
    chartApi?.applyOptions({ crosshair: { vertLine: { visible: lines }, horzLine: { visible: lines } } });
  }, [chartApi, cursorKind]);
  const lastBarRef = useRef({ candles, barColors });
  lastBarRef.current = { candles, barColors };
  useBarCountdown(chartApi, chartApi ? mainSeriesRef.current : null, () => {
    const { candles: cs, barColors: bc } = lastBarRef.current;
    const c = cs[cs.length - 1];
    // The colour of the last-price label, which the chart type decides.
    return c ? { time: c.time, close: c.close, up: c.close >= c.open, color: itemAt(itemsRef.current, c.time)?.color ?? bc.get(c.time) } : null;
  }, timeframe, replayPhase);
  const optionsNotes = useOptionsStudies(chartApi, chartApi ? mainSeriesRef.current : null, drawn, candles);
  const { fed } = optionsNotes;
  optionsInputsRef.current = fed.inputs;
  fedNotesRef.current = fed.notes;
  const heatmap = useBookHeatmap(chartApi, chartApi ? mainSeriesRef.current : null, drawn, candles);
  const footprint = useFootprint(chartApi, chartApi ? mainSeriesRef.current : null, candles, (time) => itemAt(itemsRef.current, time)?.barColor);
  const footprintUnit = useChart((s) => s.footprintSettings.unit);
  const [clusterSearch, setClusterSearch] = useState(false);
  const { info: marketInfo, now: marketNow } = useMarketInfo();
  const tpo = useTpo(chartApi, chartApi ? mainSeriesRef.current : null, candles, marketInfo);
  // Leaving the chart type closes its dialog for good.
  useEffect(() => {
    if ((!footprint.legend && settingsId === 'volume-footprint') || (!tpo.legend && settingsId === 'tpo')) setSettingsId(null);
  }, [footprint.legend, tpo.legend, settingsId, setSettingsId]);
  useEffect(() => {
    if (!footprint.legend) setClusterSearch(false);
  }, [footprint.legend]);
  const legendRows = useMemo(() => priceLegendRows(indicators, timeframe, pineRuns, optionsNotes.shared, heatmap, optionsNotes.own, footprint.legend, tpo.legend, indicatorsHidden), [indicators, timeframe, pineRuns, optionsNotes, heatmap, footprint.legend, tpo.legend, indicatorsHidden]);
  useVisibleHighLow(chartApi, chartApi ? mainSeriesRef.current : null);
  /* Tape covers the chart, which stays mounted: what it shows is as it was when Tape goes off. */
  const tape = useChart((s) => s.tape);
  const tapeMarket = useTapeMarket();
  const drawings = useDrawings(chartApi, chartApi ? mainSeriesRef.current : null, containerRef, active && !tape);
  const trading = useTradingLines(chartApi, chartApi ? mainSeriesRef.current : null, containerRef, candles, precision);

  /* Entering replay: remember the view before the data effect cuts the bars. Exit restores it (below). */
  useEffect(() => {
    if (replayPhase !== 'active' || !chartApi) return;
    const r = chartApi.timeScale().getVisibleLogicalRange();
    savedRangeRef.current = r ? { from: r.from, to: r.to } : null;
  }, [chartApi, replayPhase === 'active']);

  /* After an asset switch scrolled back: show the same time window, paging older bars in first when it starts before the first one. */
  async function showCarriedWindow(from: number, to: number, needFrom: number | null, key: string) {
    const chart = chartRef.current;
    if (!chart) return;
    const stale = () => chartStore.getState().dataKey !== key || chartRef.current !== chart;
    try {
      await carryWindow(chart, from, to, needFrom, stale);
    } finally {
      if (!stale()) carryingRef.current = false;
    }
  }

  async function carryWindow(chart: IChartApi, from: number, to: number, needFrom: number | null, stale: () => boolean) {
    const st = chartStore.getState();
    if (needFrom != null && canPageOlder(st, useStore.getState().historyLoading)) {
      await st.loadHistoryTo(needFrom);
      if (stale()) return;
    }
    // One frame later: a range set in the same frame as new or merged bars is overridden by the chart's own update for them.
    await new Promise<void>((r) => requestAnimationFrame(() => r()));
    if (stale()) return;
    const cs = chartStore.getState().candles;
    if (cs.length === 0) return;
    lastLeftEdgeRef.current = null; // moving to the carried window is not a scroll back: do not page for it
    try {
      if (needFrom != null && windowBars(cs, from, to) < MIN_RANGE_BARS) chart.timeScale().fitContent();
      else {
        // By bar positions on the bars as they are now (paging shifted the indexes): empty space at either end is kept.
        const bar = barSeconds(cs);
        chart.timeScale().setVisibleLogicalRange({ from: logicalAtTime(cs, from, bar), to: logicalAtTime(cs, to, bar) });
      }
    } catch {
      chart.timeScale().fitContent();
    }
    lastLeftEdgeRef.current = chart.timeScale().getVisibleLogicalRange()?.from ?? null;
  }

  /* Older bar time the timeframe's default window needs paged in, or null when none is needed or possible. */
  function defaultWindowNeed(st: ReturnType<typeof chartStore.getState>): number | null {
    return canPageOlder(st, useStore.getState().historyLoading) ? historyNeededFrom(resetRangeKey(timeframe), st.candles, timeZone) : null;
  }

  /* Page older bars in until the timeframe's window is covered, then show it (all data when it does not apply).
     Shared by Reset view and the load path; abandoned when another series loads meanwhile. */
  async function showDefaultWindow(key: string) {
    const chart = chartRef.current;
    if (!chart) return;
    const stale = () => chartStore.getState().dataKey !== key || chartRef.current !== chart;
    carryingRef.current = true;
    try {
      const need = defaultWindowNeed(chartStore.getState());
      if (need != null) {
        await chartStore.getState().loadHistoryTo(need);
        if (stale()) return;
      }
      // One frame later: a range set in the same frame as new or merged bars is overridden by the chart's own update for them.
      await new Promise<void>((r) => requestAnimationFrame(() => r()));
      if (stale()) return;
      const cs = chartStore.getState().candles;
      if (cs.length === 0) return;
      lastLeftEdgeRef.current = null; // showing the window is not a scroll back: do not page for it
      const range = resetLogicalRange(timeframe, cs, timeZone, RIGHT_OFFSET);
      if (range) chart.timeScale().setVisibleLogicalRange(range);
      else chart.timeScale().fitContent();
      lastLeftEdgeRef.current = chart.timeScale().getVisibleLogicalRange()?.from ?? null;
    } finally {
      if (!stale()) carryingRef.current = false;
    }
  }

  /* ---------------- push data (full or incremental) ---------------- */

  /* The bars as the chart type draws them, in the theme's colours. */
  function buildItems(candles: readonly Candle[], colors: Map<number, string>): MainItem[] {
    return mainItems(candles, colors, chartStore.getState().chartType, { up: upColor(), down: downColor() });
  }

  function sendItems(series: MainSeriesApi, items: MainItem[]) {
    itemsRef.current = items;
    series.setData(items);
  }

  /* The first bars of a chart mounted again for its layout tab: the view it had, not a fresh one. */
  function restoreTabView(chart: IChartApi, memo: ViewMemo, candles: Candle[], dataKey: string) {
    restoringRef.current = memo;
    carryingRef.current = true; // moving to the kept view is not a scroll back: do not page for it
    savedRangeRef.current = memo.beforeReplay;
    restoreTimeView(chart, memo, candles);
    const stale = () => chartStore.getState().dataKey !== dataKey || chartRef.current !== chart;
    const settle = () => {
      if (stale()) return;
      // Again once the series and panes are all in and the chart is laid out: the price scales first (their labels
      // set the axis width), then the time scale in the width that leaves.
      requestAnimationFrame(() => {
        if (stale()) return;
        restorePriceScales(chart, memo);
        priceScaleRef.current?.refresh();
        requestAnimationFrame(() => {
          if (stale()) return;
          lastLeftEdgeRef.current = restoreTimeView(chart, memo, chartStore.getState().candles).from;
          restoringRef.current = null;
          carryingRef.current = false;
        });
      });
    };
    // Behind the indicator series still queued for this data set.
    queueMicrotask(() => {
      if (switcher.pending()) switcher.add(dataKey, settle);
      else settle();
    });
  }

  /* A new series: the bars and the view. Read what the chart shows now, which the new view may carry over. */
  function showSwitchedBars(
    candles: Candle[],
    { data, colors }: { data: MainItem[]; colors: Map<number, string> },
    series: SeriesIdentity,
    dataKey: string,
  ) {
    const chart = chartRef.current;
    const mainSeries = mainSeriesRef.current;
    if (!chart || !mainSeries) return;
    const ts = chart.timeScale();
    const oldLogical = ts.getVisibleLogicalRange();
    const prev = shownCandlesRef.current;
    const prevSeries = lastSeriesRef.current;
    const memo = prev == null ? chartStore.getState().viewMemo : null;
    if (memo) chartStore.setState({ viewMemo: null });
    // Sub panes are kept across a timeframe switch: their scales start over as a new pane's would.
    if (prevSeries && prevSeries.timeframe !== series.timeframe) {
      for (let i = 1; i < chart.panes().length; i++) chart.priceScale('right', i).applyOptions({ autoScale: true });
    }
    sentBarColorsRef.current = colors;
    // Emptied first. The other series are empty by now, and lightweight-charts (5.2.1) given the same bar times again
    // for its only series with data keeps the old time points, so later pushes and clears work on the wrong ones.
    mainSeries.setData([]);
    sendItems(mainSeries, data);
    shownCandlesRef.current = candles;
    lastLeftEdgeRef.current = null; // the fit below is not a scroll back: do not page for it
    carryingRef.current = false;
    const carried =
      oldLogical && prev && isAssetSwitch(prevSeries, series) ? carriedView({ logical: oldLogical, candles: prev }, candles) : null;
    lastSeriesRef.current = series;
    if (memo && memo.dataKey === dataKey) {
      restoreTabView(chart, memo, candles, dataKey);
    } else if (carried?.kind === 'logical') {
      ts.setVisibleLogicalRange(carried.range);
      lastLeftEdgeRef.current = carried.range.from;
    } else if (carried) {
      carryingRef.current = true;
      void showCarriedWindow(carried.from, carried.to, carried.needFrom, dataKey);
    } else if (chartStore.getState().chartRange != null) {
      ts.fitContent();
    } else {
      // A fresh series opens on the Reset view window; fit first so the chart is not blank while older bars page in.
      const needsPaging = defaultWindowNeed(chartStore.getState()) != null;
      const range = needsPaging ? null : resetLogicalRange(timeframe, candles, timeZone, RIGHT_OFFSET);
      if (range) {
        ts.setVisibleLogicalRange(range);
        lastLeftEdgeRef.current = range.from;
      } else {
        ts.fitContent();
        if (needsPaging) {
          carryingRef.current = true;
          void showDefaultWindow(dataKey);
        }
      }
    }
    updateLegend(candles[candles.length - 1]);
  }

  /* Every series of one indicator, in full. */
  function sendIndicator(spec: IndicatorSpec, bars: Candle[]) {
    for (const { cs, st } of styledNow(spec, bars)) {
      const entry = indMapRef.current.get(`${spec.id}|${cs.key}`);
      if (!entry) continue;
      (entry.series as ISeriesApi<'Line'>).setData(st.data.map((p) => mapIndicatorPoint(st, p)) as never);
      syncFill(entry.series, st.fill);
    }
  }

  /* While a switch is under way the bars may not be set yet: what works on them takes a place in its queue. */
  function afterSwitch(step: () => void) {
    if (switcher.pending()) switcher.add(chartStore.getState().dataKey, step);
    else step();
  }

  useEffect(() => {
    const chart = chartApi;
    const mainSeries = mainSeriesRef.current;
    if (!chart || !mainSeries || candles.length === 0) return;

    const dataChanged = lastDataKeyRef.current !== dataKey;
    // The rest of this effect changes series in place, so they have to be filled.
    if (!dataChanged) switcher.flush();
    const indChanged = lastIndicatorsRef.current !== drawn;

    // One bar appended or the last bar changed: send just that bar. Any other change to the same data
    // (replay entering, stepping back, exiting, a merged backfill) replaces the bars without refitting.
    const prev = lastCandlesRef.current;
    const incremental =
      !dataChanged &&
      prev != null &&
      prev.length > 0 &&
      candles.length - prev.length >= 0 &&
      candles.length - prev.length <= 1 &&
      candles[prev.length - 1].time === prev[prev.length - 1].time;
    lastCandlesRef.current = candles;

    // Older bars merged in at the start (a history page): the series is replaced and lightweight-charts keeps the view
    // anchored to the last bar, so the visible time window stays; the left edge may still be near the first bar.
    const prepended = !dataChanged && !incremental && prev != null && prev.length > 0 && candles[0].time < prev[0].time;

    if (dataChanged) {
      // Another series. Everything else is emptied first, so no old data meets the new bars and each later push
      // costs the library one series and not all of them. Then the bars and the view, then the rest.
      const st0 = chartStore.getState();
      const series: SeriesIdentity = {
        providerId: st0.providerId,
        symbol: st0.symbol,
        timeframe: st0.timeframe,
        datasetId: st0.activeDatasetId ?? (st0.chartRange != null ? 'range' : null),
      };
      lastDataKeyRef.current = dataKey;
      lastIndicatorsRef.current = drawn;
      sentBarColorsRef.current = barColors;
      lastLeftEdgeRef.current = null;
      const builtin = drawn.flatMap((spec) =>
        [...indMapRef.current].filter(([id]) => id.startsWith(`${spec.id}|`)).map(([id, entry]) => ({ spec, id, entry })),
      );
      switcher.add(
        dataKey,
        ...builtin.map(({ entry }) => () => {
          entry.series.setData([]);
          syncFill(entry.series);
        }),
        ...clearPineSteps(dataKey),
        ...fillSteps(
          () => ({ data: buildItems(candles, barColorsRef.current), colors: barColorsRef.current }),
          (bars) => showSwitchedBars(candles, bars, series, dataKey),
        ),
        // Computing and styling each indicator are steps of their own, and so is making each series' points.
        ...drawn.map((spec) => () => void computedIndicator(spec, candles, optionsInputsRef.current)),
        ...drawn.map((spec) => () => void styledNow(spec, candles)),
        ...builtin.flatMap(({ spec, id, entry }) =>
          fillSteps(
            () => {
              const found = styledNow(spec, candles).find(({ cs }) => `${spec.id}|${cs.key}` === id);
              return found?.st.data.map((p) => mapIndicatorPoint(found.st, p));
            },
            (points) => {
              if (points) (entry.series as ISeriesApi<'Line'>).setData(points as never);
              syncFill(entry.series, styledNow(spec, candles).find(({ cs }) => `${spec.id}|${cs.key}` === id)?.st.fill);
            },
          ),
        ),
      );
      // A long history starts in a later task: this one already holds the render of the new bars.
      if (candles.length >= LARGE_DATA_BARS) switcher.start();
      else switcher.run();
      return;
    }

    const last = candles[candles.length - 1];
    const ticked =
      incremental && sentBarColorsRef.current === barColors
        ? tickItems(itemsRef.current, candles, barColors.get(last.time), chartStore.getState().chartType, { up: upColor(), down: downColor() })
        : null;
    if (ticked) {
      itemsRef.current = ticked;
      mainSeries.update(ticked[ticked.length - 1]);
    } else {
      // Also when only the bar colors changed since the last send: the update path would recolor one bar.
      sendItems(mainSeries, buildItems(candles, barColors));
    }
    shownCandlesRef.current = candles;

    if (indChanged || !incremental) {
      for (const spec of drawn) {
        sendIndicator(spec, candles);
      }
      lastIndicatorsRef.current = drawn;
    } else {
      for (const spec of drawn) {
        for (const { cs, st } of styledNow(spec, candles)) {
          const entry = indMapRef.current.get(`${spec.id}|${cs.key}`);
          if (!entry || st.data.length === 0) continue;
          syncFill(entry.series, st.fill);
          // The first value after a gap (a hidden weekend, a line with breaks) also changes the point before the gap,
          // which `update` cannot reach.
          const previous = st.data[st.data.length - 2];
          const newest = st.data[st.data.length - 1];
          if (previous && previous.value === undefined && newest.value !== undefined) {
            (entry.series as ISeriesApi<'Line'>).setData(st.data.map((p) => mapIndicatorPoint(st, p)) as never);
          } else {
            const point = mapIndicatorPoint(st, newest);
            (entry.series as ISeriesApi<'Line'>).update(point as never);
          }
        }
      }
    }

    if (prepended && !carryingRef.current) {
      const r = chart.timeScale().getVisibleLogicalRange();
      lastLeftEdgeRef.current = r ? r.from : null;
      if (r && r.from < HISTORY_PREFETCH_BARS) void chartStore.getState().loadOlder(); // still near the left edge: the next page
    }

    sentBarColorsRef.current = barColors;
    updateLegend(candles[candles.length - 1]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chartApi, candles, dataKey, drawn]);

  /* New figures from the server: the series they feed are sent again, no pane rebuilt and no other series touched. */
  function resendFed(kind: IndicatorSpec['kind']) {
    const specs = drawn.filter((spec) => spec.kind === kind);
    if (!chartApi || candles.length === 0 || specs.length === 0) return;
    switcher.flush(); // a queued step may already have sent the old figures
    for (const spec of specs) sendIndicator(spec, candles);
  }
  // Only the figures: new bars and indicators are sent by the data effect above.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    for (const kind of ['exposure-history', 'implied-volatility', 'risk-reversal-skew'] as const) resendFed(kind);
  }, [fed.inputs.optionsRows, fed.inputs.step]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => resendFed('net-flow'), [fed.inputs.flow, fed.inputs.barSeconds]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => resendFed('dvol'), [fed.inputs.dvolRows, fed.inputs.dvolResolution]);

  /* The volume bars carry palette colours in their data: another appearance sends them again, the view kept. */
  useEffect(() => {
    if (!chartApi || candles.length === 0) return;
    switcher.flush(); // a queued step may already have sent the old colours
    for (const spec of drawn) {
      if (spec.kind === 'volume') sendIndicator(spec, candles);
    }
    // Only the appearance: new bars and indicators are sent by the data effect above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appearance]);

  /* A cluster search hit was picked: its bar to the middle of the pane, the zoom kept. */
  const revealBar = (time: number) => {
    const scale = chartApi?.timeScale();
    const range = scale?.getVisibleLogicalRange();
    const index = scale?.timeToIndex(time as UTCTimestamp);
    if (!scale || !range || index == null) return;
    const half = (range.to - range.from) / 2;
    scale.setVisibleLogicalRange({ from: index - half, to: index + half });
  };

  /* A backtest or optimizer run that loaded older history asks the chart to show its range (once). */
  const viewRequest = useChart((s) => s.viewRequest);
  useEffect(() => {
    if (!chartApi || !viewRequest) return;
    // One frame later: a range set in the same frame as the merged bars is overridden by the chart's own update for them.
    const frame = requestAnimationFrame(() => {
      afterSwitch(() => {
        try {
          chartApi.timeScale().setVisibleRange({ from: viewRequest.from as UTCTimestamp, to: viewRequest.to as UTCTimestamp });
        } catch {
          /* no data to place the range on */
        }
      });
      chartStore.getState().clearViewRequest();
    });
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chartApi, viewRequest]);

  /* Only the bar colors changed (new run, script hidden or removed, replay cutoff): re-send the bars, keep the view. */
  useEffect(() => {
    const mainSeries = mainSeriesRef.current;
    if (!chartApi || !mainSeries || candles.length === 0) return;
    const send = () => {
      if (sentBarColorsRef.current === barColorsRef.current) return;
      sentBarColorsRef.current = barColorsRef.current;
      sendItems(mainSeries, buildItems(lastBarRef.current.candles, barColorsRef.current));
    };
    afterSwitch(send);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chartApi, barColors]);

  /* Another chart type, or another appearance (the items carry the last-price label's colour): the same series takes
     the new options and the bars built again, the view kept. */
  useEffect(() => {
    const mainSeries = mainSeriesRef.current;
    if (!chartApi || !mainSeries) return;
    mainSeries.applyOptions({ chartType, ...mainSeriesColors() });
    if (candles.length === 0) return;
    afterSwitch(() => {
      sentBarColorsRef.current = barColorsRef.current;
      sendItems(mainSeries, buildItems(lastBarRef.current.candles, barColorsRef.current));
      updateLegend(legendBarRef.current);
    });
    // Only the type and the appearance: new bars are sent by the data effect above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chartApi, chartType, appearance]);

  /* Scrolling or zooming back to within a page's reach of the first loaded bar asks for the next older page. */
  useEffect(() => {
    if (!chartApi) return;
    const ts = chartApi.timeScale();
    const onRange = (r: LogicalRange | null) => {
      if (!r || carryingRef.current) return;
      const prevFrom = lastLeftEdgeRef.current;
      lastLeftEdgeRef.current = r.from;
      // Only a move of the left edge toward older bars counts: a prepend shifts it right, a fresh fit is the first sample.
      if (prevFrom != null && r.from < prevFrom && r.from < HISTORY_PREFETCH_BARS) void chartStore.getState().loadOlder();
    };
    ts.subscribeVisibleLogicalRangeChange(onRange);
    return () => ts.unsubscribeVisibleLogicalRangeChange(onRange);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chartApi]);

  /* Leaving replay: put the view back as it was (no refetch, no fitContent). */
  useEffect(() => {
    if (replayPhase === 'active' || !chartApi) return;
    const saved = savedRangeRef.current;
    savedRangeRef.current = null;
    if (saved) afterSwitch(() => chartApi.timeScale().setVisibleLogicalRange(saved));
  }, [chartApi, replayPhase]);

  /* Picking a replay start: the next click on a bar starts the replay there. */
  useEffect(() => {
    const chart = chartApi;
    if (!chart || replayPhase !== 'picking') return;
    const onClick = (param: MouseEventParams<Time>) => {
      if (param.time == null) return;
      chartStore.getState().startReplayAt(param.time as number);
    };
    chart.subscribeClick(onClick);
    return () => chart.unsubscribeClick(onClick);
  }, [chartApi, replayPhase]);

  /* ---------------- legend (imperative, rAF-throttled) ---------------- */
  const legendRaf = useRef(0);
  /* The legend's interval chip while its list is open. */
  const [intervalChip, setIntervalChip] = useState<HTMLElement | null>(null);
  useEffect(() => setIntervalChip(null), [timeframe]);
  /* The market's currency and badge; a ref too, for the handlers that subscribed before it arrived. */
  const market = marketInfo ? marketBadge(marketInfo, marketNow) : null;
  const marketRef = useRef(market);
  marketRef.current = market;
  const legendBarRef = useRef<LegendBar | null>(null);
  function updateLegend(c: LegendBar | null) {
    const el = legendRef.current;
    if (!el || !c) return;
    legendBarRef.current = c;
    cancelAnimationFrame(legendRaf.current);
    legendRaf.current = requestAnimationFrame(() => {
      const adjustment = legendAdjustment({ providerId, symbol: chartSymbol, dataLabel, activeDatasetId });
      // The values drawn (Heikin Ashi ones on Heikin Ashi), not the real bar's.
      const item = itemAt(itemsRef.current, c.time);
      const shown = item ? { time: c.time, ...item.drawn, volume: item.volume } : c;
      const { timeframe: interval } = chartStore.getState();
      writeLegend(el, legendHtml(shown, dataLabel, useStore.getState().timeZone, marketRef.current, adjustment, interval));
    });
  }

  /* The facts arrived, or the market opened or closed: redraw the bar the legend shows. */
  useEffect(() => {
    updateLegend(legendBarRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [marketInfo, market?.badge?.state, market?.badge?.title]);

  useEffect(() => {
    const chart = chartApi;
    const mainSeries = mainSeriesRef.current;
    if (!chart || !mainSeries) return;
    const handler = (param: MouseEventParams<Time>) => {
      const data = param.seriesData.get(mainSeries) as MainItem | undefined;
      const state = chartStore.getState();
      const last = state.candles[state.candles.length - 1];
      if (!data || !param.time) {
        if (last) updateLegend(last);
        return;
      }
      const time = param.time as number;
      const bar = state.candles.find((c) => c.time === time);
      updateLegend({ time, ...data.drawn, volume: bar?.volume ?? 0 });
    };
    chart.subscribeCrosshairMove(handler);
    return () => chart.unsubscribeCrosshairMove(handler);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chartApi, dataLabel]);

  const priceScaleSync = usePriceScaleSync(chartApi, containerRef, chartStore, usePriceScale(chartApi, containerRef, priceScaleMode));
  const priceScale = priceScaleSync.control;
  priceScaleRef.current = priceScale;

  /* ---------------- sync in layout: crosshair, visible time range and price range ---------------- */
  const activeRef = useRef(active);
  activeRef.current = active;
  useEffect(() => {
    const chart = chartApi;
    const mainSeries = mainSeriesRef.current;
    const el = containerRef.current;
    if (!chart || !mainSeries || !el) return;
    const id = chartStore.getState().id;
    let publishingCrosshair = false;
    let applyingCrosshair = false;
    let lastApplied: TimeRangeSync | null = null;
    let lastSent: TimeRangeSync | null = null;
    const visible = () => el.clientWidth > 0 && el.clientHeight > 0; // a hidden (narrow-screen) chart skips applying

    const onMove = (param: MouseEventParams<Time>) => {
      if (applyingCrosshair || !useStore.getState().sync.crosshair) return;
      if (param.point && param.time != null) {
        if (!param.sourceEvent) return; // a programmatic move (a sync landing here), not the person
        const price = mainSeries.coordinateToPrice(param.point.y);
        if (price == null) return;
        const s = chartStore.getState();
        publishingCrosshair = true;
        publishCrosshair(id, { time: param.time as number, price, providerId: s.providerId, symbol: s.symbol });
      } else if (publishingCrosshair) {
        publishingCrosshair = false;
        publishCrosshair(id, null);
      }
    };
    chart.subscribeCrosshairMove(onMove);

    const onRange = (range: { from: Time; to: Time } | null) => {
      if (!range || !useStore.getState().sync.time) return;
      const r = { from: range.from as number, to: range.to as number };
      if (sameTimeRange(r, lastApplied) || sameTimeRange(r, lastSent)) return;
      if (!drivesTime(id, activeRef.current)) return;
      lastSent = r;
      publishTimeRange(id, r);
    };
    chart.timeScale().subscribeVisibleTimeRangeChange(onRange);

    const onEnter = () => setHovered(id, true);
    const onLeave = () => setHovered(id, false);
    el.addEventListener('pointerenter', onEnter);
    el.addEventListener('pointerleave', onLeave);

    const off = subscribe(id, {
      priceRange: priceScaleSync.apply,
      crosshair(pos) {
        if (!useStore.getState().sync.crosshair || !visible()) return;
        applyingCrosshair = true;
        try {
          const s = chartStore.getState();
          const t = pos ? barTimeAt(s.candles, pos.time) : null;
          if (!pos || t == null) {
            chart.clearCrosshairPosition();
            return;
          }
          const bar = s.candles.find((c) => c.time === t);
          const same = pos.providerId === s.providerId && pos.symbol === s.symbol;
          chart.setCrosshairPosition(same ? pos.price : (bar?.close ?? pos.price), t as UTCTimestamp, mainSeries);
        } finally {
          applyingCrosshair = false;
        }
      },
      timeRange(range) {
        if (!useStore.getState().sync.time || !visible() || sameTimeRange(range, lastApplied)) return;
        lastApplied = range;
        try {
          chart.timeScale().setVisibleRange({ from: range.from as UTCTimestamp, to: range.to as UTCTimestamp });
        } catch {
          /* no data to place the range on yet */
        }
      },
    });
    return () => {
      off();
      setHovered(id, false);
      el.removeEventListener('pointerenter', onEnter);
      el.removeEventListener('pointerleave', onLeave);
      chart.unsubscribeCrosshairMove(onMove);
      chart.timeScale().unsubscribeVisibleTimeRangeChange(onRange);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chartApi]);

  /* The assistant reads the visible time range of the active chart (not gated on sync). */
  useEffect(() => {
    if (!chartApi) return;
    return registerVisibleRange(chartStore.getState().id, () => chartApi.timeScale().getVisibleRange());
  }, [chartApi, chartStore]);

  /* Zone change: swap the formatters in place (no rebuild, visible range untouched) and redraw the legend. */
  useEffect(() => {
    const chart = chartApi;
    if (!chart) return;
    chart.applyOptions({
      localization: { timeFormatter: (t: Time) => fmtTime(t as number, { timeZone }) },
      timeScale: { tickMarkFormatter: (t: Time, type: number) => fmtTick(t as number, type, timeZone) },
    });
    const last = chartStore.getState().candles.at(-1);
    if (last) updateLegend(last);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chartApi, timeZone]);

  /* ---------------- trade markers ---------------- */
  useEffect(() => {
    const plugin = markersRef.current;
    if (!plugin) return;
    if (!showTrades || !btResult) {
      plugin.setMarkers([]);
      return;
    }
    const markers: SeriesMarker<Time>[] = [];
    for (const t of btResult.trades) {
      if (replayCutoff != null && t.entryTime > replayCutoff) continue; // not yet happened at the replay point
      markers.push({
        time: t.entryTime as UTCTimestamp,
        position: t.side === 'long' ? 'belowBar' : 'aboveBar',
        color: t.side === 'long' ? upColor() : downColor(),
        shape: t.side === 'long' ? 'arrowUp' : 'arrowDown',
        text: t.side === 'long' ? 'L' : 'S',
        size: 1,
      });
      if (replayCutoff != null && t.exitTime > replayCutoff) continue;
      markers.push({
        time: t.exitTime as UTCTimestamp,
        position: t.side === 'long' ? 'aboveBar' : 'belowBar',
        color: hexToRgba(theme.muted, 0.9),
        shape: 'circle',
        size: 0.6,
      });
    }
    markers.sort((a, b) => (a.time as number) - (b.time as number));
    plugin.setMarkers(markers);
  }, [btResult, showTrades, chartApi, replayCutoff, appearance]);

  const provider = getProvider(providerId);

  // Restore the fresh-load view: auto-scale every pane's price scales, default right offset, then show the window for the
  // timeframe (minutes: last day, hours: 5 days, days: a month), or all data for weeks, months or when the bars do not reach back.
  async function resetView() {
    if (!chartApi) return;
    const panes = chartApi.panes();
    for (let i = 0; i < panes.length; i++) {
      for (const id of i === 0 ? ['right', 'volume'] : ['right']) {
        try {
          chartApi.priceScale(id, i).applyOptions({ autoScale: true });
        } catch {
          // this pane has no such price scale
        }
      }
    }
    priceScale.refresh();
    priceScaleSync.publish();
    chartApi.timeScale().applyOptions({ rightOffset: RIGHT_OFFSET });
    await showDefaultWindow(chartStore.getState().dataKey);
  }

  const favorites = useStore((s) => s.drawingFavorites);
  const lastTool = useStore((s) => s.drawingLastTool);
  const toggleFavorite = useStore((s) => s.toggleDrawingFavorite);
  /** What the Remove menu acts on, read when asked: the pane registry is filled after render. */
  const removeTargets = (): RemoveTargets => ({
    drawingCount: drawings.drawingCount,
    indicatorIds: chartStore.getState().indicators.map((i) => i.id),
    subPaneIds: paneStateRef.current.panes.keys(),
  });
  const eye = { indicatorsHidden, drawingsHidden: drawings.hidden, target: hideTarget };
  const applyHide = (next: HideFlags) => {
    useStore.getState().setIndicatorsOnChartHidden(next.indicatorsHidden);
    useStore.getState().setDrawingsHidden(next.drawingsHidden);
  };
  const drawingControls: DrawingControls = {
    tool: drawings.tool,
    cursorKind: drawings.cursorKind,
    onPick: drawings.pickEntry,
    favorites,
    onToggleFavorite: toggleFavorite,
    lastTool,
    disabled: !drawings.hasData || tape,
    imagesOff: !drawings.imagesAvailable,
    magnet: drawings.magnet,
    onMagnet: drawings.toggleMagnet,
    magnetStrength: drawings.magnetStrength,
    onMagnetMode: drawings.setMagnetMode,
    locked: drawings.lockAll,
    onLocked: drawings.toggleLockAll,
    stayMode: drawings.stayMode,
    onStayMode: drawings.toggleStayMode,
    dragToPlace: drawings.dragToPlace,
    onDragToPlace: drawings.toggleDragToPlace,
    holdStroke: drawings.holdStroke,
    onHoldStroke: drawings.toggleHoldStroke,
    toolbarAfter: drawings.toolbarAfter,
    onToolbarAfter: drawings.toggleToolbarAfter,
    newScope: drawings.newScope,
    onNewScope: drawings.setNewScope,
    hidden: drawings.hidden,
    indicatorsHidden,
    hideTarget,
    onEye: () => applyHide(eyeClick(eye)),
    onHidePick: (target) => {
      const next = pickHide(eye, target);
      applyHide(next);
      useStore.getState().setHideTarget(next.target);
    },
    removeCounts: () => removeCounts(removeTargets()),
    onRemove: (kind) => performRemove(kind, removeTargets(), { confirm: (m) => window.confirm(m), removeDrawings: drawings.deleteAll, removeIndicators }),
  };

  const paneLegends = usePaneLegends(chartApi, paneStateRef, paneLegendsRef, legendRowsRef, setSettingsId, [drawn, pineRuns, candles, replayCutoff, filled, fed]);
  const paneLabels = new Map([...paneStateRef.current.panes].map(([id, p]) => [id, [p.name, ...p.params].join(' ')] as const));
  const pineIds = new Set(indicators.filter((i) => i.kind === 'pine').map((i) => i.id));

  return (
    <div className={`chart-wrap${tape ? ' tape-on' : ''}`}>
      <DrawingRail {...drawingControls} />
      <div className="chart-main">
      {tape && <TapeView providerId={tapeMarket.providerId} symbol={tapeMarket.symbol} />}
      <div className="chart-legend">
        <div
          className="legend-head"
          ref={legendRef}
          onClick={(e) => {
            const chip = (e.target as Element).closest<HTMLElement>('.legend-interval');
            if (chip) setIntervalChip((open) => (open ? null : chip));
          }}
        />
        <PerpStatsStrip />
        <PriceLegendRows rows={legendRows} overlays={paneStateRef.current.overlays} onSettings={setSettingsId} rowsRef={legendRowsRef} />
        {trading.pill && <QuickTradePill {...trading.pill} />}
      </div>
      {intervalChip && (
        <IntervalList
          anchor={intervalChip}
          onClose={(refocus) => {
            setIntervalChip(null);
            if (refocus) intervalChip.focus();
          }}
        />
      )}
      <div className="pane-legends" ref={paneLegendsRef} />
      <FlowHint drawn={drawn} active={active && !tape} />
      <PaneLegendActions hosts={paneLegends.actionHosts} pineIds={pineIds} labels={paneLabels} onSettings={setSettingsId} />
      {settingsId && indicators.some((i) => i.id === settingsId) && <IndicatorSettingsDialog key={settingsId} id={settingsId} onClose={() => setSettingsId(null)} />}
      <div className={`chart-container${replayPhase === 'picking' ? ' picking' : ''}`} ref={containerRef} />
      {drawings.editor && (
        <DrawingTextEditor
          key={drawings.editor.key}
          left={drawings.editor.left}
          top={drawings.editor.top}
          initialText={drawings.editor.text}
          style={drawings.editor.style}
          onCommit={drawings.editor.onCommit}
          onCancel={drawings.editor.onCancel}
          width={drawings.editor.width}
          onTab={drawings.editor.onTab}
        />
      )}
      {drawings.toolbar && !drawings.settings && !drawings.editor && (
        <DrawingToolbar model={drawings.toolbar} actions={drawings.actions} edits={drawings.toolbarEdits} offset={drawings.toolbarOffset} onOffset={drawings.setToolbarOffset} />
      )}
      {drawings.picker && isGlyphKind(drawings.picker) && <IconPicker key={drawings.picker} kind={drawings.picker} onPick={drawings.choosePick} onClose={drawings.closePicker} />}
      {drawings.settings && <DrawingSettingsDialog key={drawings.settings.drawing.id} model={drawings.settings} />}
      {active && favorites.length > 0 && <FavoritesBar {...drawingControls} />}
      {footprint.inspected && <FootprintInspector {...footprint.inspected} unit={footprintUnit} colors={footprint.colors} container={containerRef} />}
      {settingsId === 'volume-footprint' && footprint.legend && (
        <FootprintSettingsDialog
          autoTicks={footprint.autoTicks}
          liquidations={footprint.liquidationsSupported}
          onClose={() => setSettingsId(null)}
          onOpenScanner={
            footprint.scanSource()
              ? () => {
                  setSettingsId(null);
                  setClusterSearch(true);
                }
              : undefined
          }
        />
      )}
      {clusterSearch && footprint.legend && (
        <ClusterSearchDialog
          footprint={footprint}
          visibleRange={() => (chartApi?.timeScale().getVisibleRange() as { from: number; to: number } | null | undefined) ?? null}
          reveal={revealBar}
          formatPrice={(price) => mainSeriesRef.current?.priceFormatter().format(price) ?? String(price)}
          onClose={() => setClusterSearch(false)}
        />
      )}
      {settingsId === 'tpo' && tpo.legend && <TpoSettingsDialog autoTicks={tpo.autoTicks} onClose={() => setSettingsId(null)} />}
      <ChartRangeBar chartApi={chartApi} />
      <ChartContextMenu containerRef={containerRef} seriesRef={mainSeriesRef} precision={precision} enabled={candles.length > 0} onAddAlert={onAddAlert} drawings={drawings.actions} priceScaleMode={priceScaleMode} onPriceScaleMode={setPriceScaleMode} autoScale={priceScale.auto} onAutoScale={priceScale.setAuto} trading={trading.menu} />
      <PriceScaleButtons control={priceScale} mode={priceScaleMode} onMode={setPriceScaleMode} disabled={candles.length === 0} />
      <div className="chart-toolbar">
        {narrow && <DrawingMenu {...drawingControls} />}
        <button
          className="ghost icon"
          title="Reset view"
          aria-label="Reset view"
          disabled={!chartApi || candles.length === 0}
          onClick={resetView}
        >
          <ResetIcon />
        </button>
        <button
          className="ghost icon"
          title="Screenshot (PNG)"
          aria-label="Screenshot (PNG)"
          disabled={!chartApi || candles.length === 0}
          onClick={() => {
            const canvas = chartApi?.takeScreenshot();
            if (canvas) downloadDataUrl(`vost_${sanitizeFileName(dataLabel || 'chart')}.png`, canvas.toDataURL('image/png'));
          }}
        >
          <CameraIcon />
        </button>
        <button
          className="ghost icon"
          title="Export candles as CSV"
          aria-label="Export candles as CSV"
          disabled={candles.length === 0}
          onClick={() => downloadFile(`vost_${sanitizeFileName(dataLabel || 'candles')}.csv`, candlesToCsv(selectDataCandles(chartStore.getState()), { isoDates: false }))}
        >
          <DownloadIcon />
        </button>
        <button
          className={`ghost icon${showTrades ? ' active' : ''}`}
          title={showTrades ? 'Hide backtest trades' : 'Show backtest trades'}
          aria-label={showTrades ? 'Hide backtest trades' : 'Show backtest trades'}
          aria-pressed={showTrades}
          onClick={() => setShowTrades(!showTrades)}
        >
          <UpDownIcon />
        </button>
      </div>

      {(candles.length === 0 || loadState === 'loading') && (
        <div className="chart-empty">
          {loadState === 'loading' ? (
            <div className="row">
              <span className="spinner" />
              <span>Loading data…</span>
            </div>
          ) : (
            <div className="empty-card">
              <h2>No data on the chart yet</h2>
              <p>
                Pull free public data from <b>Binance</b>, <b>Coinbase</b>, <b>Kraken</b>, <b>Bybit</b>, <b>OKX</b>, or <b>Yahoo Finance</b> using the toolbar above — or work{' '}
                <b>completely offline</b> by importing an OHLCV CSV file.
              </p>
              <p className="muted-2">
                {provider.offline ? 'This provider generates deterministic synthetic candles locally.' : provider.description}
              </p>
              <div className="empty-actions">
                <button className="primary" onClick={() => void chartStore.getState().loadData()}>
                  Load {provider.name} data
                </button>
                <button onClick={onImportCsv}>Import CSV</button>
                <button
                  onClick={() => {
                    if (providerId !== 'demo') setProvider('demo');
                    else void chartStore.getState().loadData();
                  }}
                >
                  Try demo data
                </button>
              </div>
            </div>
          )}
        </div>
      )}
      </div>
    </div>
  );
}
