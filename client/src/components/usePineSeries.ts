import {
  LineStyle,
  LineType,
  type IChartApi,
  type ISeriesApi,
  type ISeriesMarkersPluginApi,
  type LineWidth,
  type MouseEventParams,
  type Time,
  type UTCTimestamp,
} from 'lightweight-charts';
import {
  BarSeries,
  BaselineSeries,
  CandlestickSeries,
  HistogramSeries,
  LineSeries,
  createSeriesMarkers,
} from '../lib/chartEngine';
import { useCallback, useEffect, useRef, type MutableRefObject } from 'react';
import { isSubPaneKind, type IndicatorSpec } from '../lib/indicatorCompute';
import { pineIndicatorName } from '../lib/pine/title';
import { newPaneState, releasePanes, sizePanes, type OverlayReg, type PaneReg, type PaneState } from './usePaneLegends';
import { pineInputParams } from '../lib/paneLegend';
import { seriesFormat, styledPine, type IndicatorStyle } from '../lib/plotStyle';
import { breakColors, nameTitle } from '../lib/plotStyleOptions';
import { isWeekend } from '../lib/weekendGaps';
import { buildPineChart, fadedColor, type PineChartModel, type PineSeriesDesc } from '../lib/pine/chartSeries';
import { PineFillPrimitive } from './pineFillPrimitive';
import { PineCharPrimitive } from './pineCharPrimitive';
import { attachPineDrawings, type PineDrawingsPrimitive } from './pineDrawingsPrimitive';
import { drawingPriceRange, drawingsOfPane } from '../lib/pine/drawingObjects';
import { useAppearance } from '../lib/theme';
import { useChartStore } from '../state/chartContext';
import { runFitsVisible } from '../lib/replay';
import { runOfOtherData } from '../lib/pine/barColors';
import { fillSteps, type SwitchScheduler } from './chart/switchScheduler';
import { candleTimes } from './chart/computedIndicators';
import type { PineDrawings } from '../lib/pine/types';
import type { PineRunState } from '../state/chart';

const models = new WeakMap<object, { candles: unknown; color: string; appearance: string; model: PineChartModel }>();

/**
 * `buildPineChart`, kept per result: a switch looks at the same result several times before the new one arrives.
 * The model holds theme colours, so another appearance builds it again.
 */
export function builtModel(appearance: string, ...[result, candles, color]: Parameters<typeof buildPineChart>): PineChartModel {
  const kept = models.get(result);
  if (kept && kept.candles === candles && kept.color === color && kept.appearance === appearance) return kept.model;
  const model = buildPineChart(result, candles, color);
  models.set(result, { candles, color, appearance, model });
  return model;
}

type PineSeries = ISeriesApi<'Line'> | ISeriesApi<'Baseline'> | ISeriesApi<'Histogram'> | ISeriesApi<'Candlestick'> | ISeriesApi<'Bar'>;
type ValueSeries = ISeriesApi<'Line'> | ISeriesApi<'Baseline'> | ISeriesApi<'Histogram'>;

interface BuiltFill {
  itemId: string;
  index: number;
  prim: PineFillPrimitive;
}

interface BuiltDrawings {
  itemId: string;
  pane: 'price' | 'separate';
  prim: PineDrawingsPrimitive;
}

interface Built {
  series: PineSeries;
  plugin?: ISeriesMarkersPluginApi<Time>;
  chars?: PineCharPrimitive;
}

const toData = (d: PineSeriesDesc) =>
  d.data.map((p) =>
    p.value === undefined || ((d.type === 'candle' || d.type === 'bar') && !p.ohlc)
      ? { time: p.time as UTCTimestamp }
      : p.ohlc
        ? {
            time: p.time as UTCTimestamp,
            open: p.ohlc[0], high: p.ohlc[1], low: p.ohlc[2], close: p.ohlc[3],
            ...(p.color && { color: p.color }),
            ...(p.wickColor && { wickColor: p.wickColor }),
            ...(p.borderColor && { borderColor: p.borderColor }),
          }
        : d.type === 'histogram'
        ? { time: p.time as UTCTimestamp, value: p.value, color: p.color ?? d.color }
        : {
            time: p.time as UTCTimestamp,
            value: p.value,
            ...(p.color && { color: p.color }),
            ...(p.breakAfter && !d.pointsOnly && breakColors(d.type === 'area' ? 'baseline' : 'line', p.color ?? d.color)),
          },
  );

/** Whether the script's legend shows plot values (the status line setting of its style). */
const valuesOn = (it: { style: IndicatorStyle | undefined }) => it.style?.valuesInStatusLine !== false;

/** The marker panes a script uses, price first: one invisible carrier series each. */
type MarkerKind = 'price' | 'separate' | 'scale';
const kindOf = (m: { pane: 'price' | 'separate'; onScale?: boolean }): MarkerKind =>
  m.pane === 'price' ? 'price' : m.onScale ? 'scale' : 'separate';
/** 'scale' carries absolute marks at their value on the pane's own right scale. Plotchar glyphs ride the same carriers. */
const markerPanes = (it: { model: PineChartModel }): MarkerKind[] =>
  (['price', 'separate', 'scale'] as const).filter((p) => it.model.markers.some((m) => kindOf(m) === p) || it.model.chars.some((c) => kindOf(c) === p));

/**
 * The panes whose drawing objects need an invisible carrier series of their own: the price pane always, a
 * script's own pane only when it has no series there to carry them.
 */
const drawingCarriers = (it: { series: PineSeriesDesc[]; drawings: Record<'price' | 'separate', unknown> }): Array<'price' | 'separate'> => [
  ...(it.drawings.price ? (['price'] as const) : []),
  ...(it.drawings.separate && !it.series.some((d) => d.pane === 'separate') ? (['separate'] as const) : []),
];

/**
 * Draws the Pine results of visible pine indicators onto the chart: price-pane
 * series on the main pane, the rest in one extra pane per script, after the
 * built-in RSI/MACD panes. `epochRef` is bumped by the built-in rebuild, which
 * drops panes and so invalidates what is built here.
 */
export function usePineSeries(
  chart: IChartApi | null,
  indicators: IndicatorSpec[],
  pineRuns: Record<string, PineRunState>,
  epochRef: MutableRefObject<number>,
  /** During replay: a run reaching past this bar time is never drawn. */
  lastVisibleTime: number | null = null,
  /** The panes built and the sizes kept, shared with the built-in pane builder and the pane legends. */
  paneStateRef: MutableRefObject<PaneState> | undefined,
  /** The chart's data set: a result computed on another one keeps its series but draws nothing. */
  dataKey: string,
  /** Where the data pushes that follow a switch are queued. */
  switcher: SwitchScheduler,
) {
  const ownState = useRef<PaneState>(newPaneState());
  const paneState = paneStateRef ?? ownState;
  const chartStore = useChartStore();
  // Marker and series colours come from the active theme: a change rebuilds them.
  const appearance = useAppearance();
  const ref = useRef({
    sig: '', epoch: -1, built: [] as Built[], fills: [] as BuiltFill[], objects: [] as BuiltDrawings[],
    /** Set while a switch has left the series without the data of the chart's data set. */
    cleared: false,
    /** The data set the series were last filled for. */
    filledKey: '',
  });

  /** The steps that empty everything built here, for a switch to another data set. */
  const clearSteps = useCallback((forKey: string): Array<() => void> => {
    const st = ref.current;
    if (st.filledKey === forKey) return []; // already holds the new data
    st.cleared = true;
    return [
      ...st.built.map(({ series, plugin, chars }) => () => {
        plugin?.setMarkers([]);
        chars?.setData([]);
        series.setData([]);
      }),
      ...st.fills.map(({ prim }) => () => prim.setData({ times: [], v1: [], v2: [], color: 'transparent' })),
      ...st.objects.map(({ prim }) => () => prim.setData(null)),
    ];
  }, []);

  // The pointer goes to every drawings primitive, which shows a label's or table cell's tooltip when it is over one.
  useEffect(() => {
    if (!chart) return;
    const onMove = (p: MouseEventParams<Time>) => {
      for (const o of ref.current.objects) o.prim.crosshairMoved(p.paneIndex, p.point);
    };
    chart.subscribeCrosshairMove(onMove);
    return () => {
      chart.unsubscribeCrosshairMove(onMove);
      for (const o of ref.current.objects) o.prim.setHover(null);
    };
  }, [chart]);

  useEffect(() => {
    if (!chart) return;
    const st = ref.current;
    const items: Array<{
      id: string;
      model: PineChartModel;
      /** The model's series as drawn under the script's style (the model's own stay for the fills, which align by bar). */
      series: PineSeriesDesc[];
      style: IndicatorStyle | undefined;
      flags: Array<{ visible: boolean; priceLine: boolean; lastValue: boolean | undefined }>;
      /** The result is of another data set than the chart's: it shapes the series and draws nothing on them. */
      stale: boolean;
      closes: number[];
      times: number[];
      name: string;
      params: string[];
      drawings: Record<'price' | 'separate', PineDrawings | null>;
    }> = [];
    // The chart's own bar times, so objects stay on their bars when older history loads.
    const chartTimes = () => candleTimes(chartStore.getState().candles);
    for (const spec of indicators) {
      const run = pineRuns[spec.id];
      if (spec.kind !== 'pine' || !spec.visible || !run?.result || !run.candles) continue;
      if (!runFitsVisible(run.candles, lastVisibleTime)) continue;
      const model = builtModel(appearance, run.result, run.candles, spec.color);
      const styled = model.series.map((d) => styledPine(d, spec.style));
      items.push({
        id: spec.id,
        model,
        series: styled.map((x) => x.desc),
        style: spec.style,
        stale: runOfOtherData(run, dataKey),
        flags: styled.map((x) => ({ visible: x.visible, priceLine: x.priceLine, lastValue: x.lastValueVisible })),
        drawings: { price: drawingsOfPane(run.result.drawings, 'price'), separate: drawingsOfPane(run.result.drawings, 'separate') },
        closes: run.candles.map((c) => c.close),
        times: run.candles.map((c) => c.time),
        name: pineIndicatorName(spec.source ?? '', run.result.declaration.title),
        params: pineInputParams(spec, run),
      });
    }
    const sig = appearance + JSON.stringify(
      items.map((it) => [
        it.id,
        [...new Set([...it.model.markers, ...it.model.chars].map(kindOf))].sort(),
        it.series.map((s) => [s.key, s.type, s.pane, s.color, s.lineWidth, s.lineStyle, s.lineType, s.base, s.pointsOnly, s.band]),
        it.model.fills.map((f) => [f.key1, f.key2, f.pane, f.color]),
        [it.drawings.price !== null, it.drawings.separate !== null],
        // Only a styled script adds to the signature: an unstyled one rebuilds exactly when it always did.
        ...(it.style
          ? [[
              it.flags.map((f) => [f.visible, f.priceLine, f.lastValue]),
              it.style.precision ?? null,
              it.style.valuesInStatusLine ?? null,
              it.style.smoothing ?? null,
              it.style.nameInLegend ?? null,
              it.style.hideWeekends ?? null,
              // The label carries the script's name, so a renamed script rebuilds it.
              it.style.nameLabel ? it.name : null,
            ]]
          : []),
      ]),
    );

    /** One step per series, so a switch can fill them over several tasks. */
    const seriesSteps = (it: (typeof items)[number], built: Built[]) => {
      const steps: Array<() => void> = [];
      let i = 0;
      for (const d of it.series) {
        const series = built[i++].series as ISeriesApi<'Line'>;
        steps.push(...fillSteps(() => toData(d), (data) => series.setData(data as never)));
      }
      for (const pane of markerPanes(it)) {
        const anchor = built[i++];
        steps.push(() => {
          anchor.chars?.setData(it.model.chars.filter((c) => kindOf(c) === pane));
          if (pane === 'price') {
            anchor.series.setData(it.times.map((t, k) => ({ time: t as UTCTimestamp, value: it.closes[k] })) as never);
            anchor.plugin?.setMarkers(
              it.model.markers
                .filter((m) => m.pane === 'price')
                .map(({ pane: _p, panePosition: _pp, price: _pr, ...m }) => ({ ...m, time: m.time as UTCTimestamp })),
            );
          } else {
            const mk = it.model.markers.filter((m) => kindOf(m) === pane);
            if (pane === 'scale') {
              const at = new Map([...mk, ...it.model.chars.filter((c) => kindOf(c) === pane)].map((m) => [m.time, m.price]));
              anchor.series.setData(
                it.times.map((t) => (at.has(t) ? { time: t as UTCTimestamp, value: at.get(t)! } : { time: t as UTCTimestamp })) as never,
              );
            } else {
              anchor.series.setData(it.times.map((t) => ({ time: t as UTCTimestamp, value: 0.5 })) as never);
            }
            anchor.plugin?.setMarkers(
              mk
                .map((m) => ({
                  time: m.time as UTCTimestamp,
                  position: m.panePosition,
                  price: m.price,
                  shape: m.shape,
                  color: m.color,
                  size: m.size,
                  ...(m.text && { text: m.text }),
                })),
            );
          }
        });
      }
      return steps;
    };

    const carrierSteps = (it: (typeof items)[number], built: Built[], from: number) => {
      let i = from;
      return drawingCarriers(it).flatMap((pane) => {
        const carrier = built[i++].series;
        return fillSteps(
          () => {
            // A series with no value cannot place a price, so the pane's own carrier holds the middle of the objects' range.
            const range = pane === 'separate' && it.drawings.separate ? drawingPriceRange(it.drawings.separate) : null;
            const mid = range ? (range.min + range.max) / 2 : 0;
            return it.times.map((t, k) => ({ time: t as UTCTimestamp, value: pane === 'price' ? it.closes[k] : mid }));
          },
          (data) => carrier.setData(data as never),
        );
      });
    };

    const fillData = (it: (typeof items)[number], index: number) => {
      const f = it.model.fills[index];
      const values = (key: string) => it.model.series.find((d) => d.key === key)!.data.map((p) => p.value ?? null);
      // A fill is part of what the indicator draws: it stops over a hidden weekend as the plots it joins do.
      const shown = (vs: Array<number | null>) => (it.style?.hideWeekends ? vs.map((v, i) => (isWeekend(it.times[i]) ? null : v)) : vs);
      return { times: it.times, v1: shown(values(f.key1)), v2: shown(values(f.key2)), color: f.color, colors: f.colors };
    };

    if (sig === st.sig && st.epoch === epochRef.current) {
      for (const it of items) {
        const reg = paneState.current.panes.get(it.id);
        if (reg) {
          reg.name = it.name;
          reg.params = it.params;
        }
      }
      const steps: Array<() => void> = [];
      let offset = 0;
      for (const it of items) {
        const n = it.series.length + markerPanes(it).length + drawingCarriers(it).length;
        const mine = st.built.slice(offset, offset + n);
        offset += n;
        if (it.stale) continue;
        steps.push(...seriesSteps(it, mine), ...carrierSteps(it, mine, it.series.length + markerPanes(it).length));
        for (const bf of st.fills) if (bf.itemId === it.id) steps.push(() => bf.prim.setData(fillData(it, bf.index)));
        for (const bd of st.objects) if (bd.itemId === it.id) steps.push(() => bd.prim.setData(it.drawings[bd.pane] ?? null));
      }
      if (steps.length === 0) return;
      // Refilling series a switch emptied takes as long as the switch did: it goes in pieces too.
      const deferred = st.cleared || switcher.pending();
      st.filledKey = dataKey;
      st.cleared = items.some((it) => it.stale);
      if (deferred) {
        switcher.add(dataKey, ...steps);
        switcher.run();
      } else {
        for (const step of steps) step();
      }
      return;
    }

    switcher.flush(); // queued steps may write to the series removed below
    // Before removing series empties and drops the panes: keep the sizes the user left them at.
    releasePanes(chart, paneState.current, 'pine', new Set(indicators.map((s) => s.id)));
    for (const [oid, o] of paneState.current.overlays) if (o.source === 'pine') paneState.current.overlays.delete(oid);
    for (const { series } of st.built) {
      try {
        chart.removeSeries(series);
      } catch {
        /* already gone with its pane */
      }
    }
    st.built = [];
    st.fills = []; // detached with their series
    st.objects = [];
    const base = 1 + indicators.filter((s) => s.visible && isSubPaneKind(s.kind)).length;
    for (let i = chart.panes().length - 1; i >= base; i--) {
      try {
        chart.removePane(i);
      } catch {
        /* pane busy */
      }
    }

    for (const it of items) {
      const mine: Built[] = [];
      let sepPane = -1;
      for (const [di, d] of it.series.entries()) {
        const fl = it.flags[di];
        const fmt = seriesFormat(it.style, true);
        // What a style adds to the options of a plot's series; nothing for an unstyled script.
        const styleOpts = {
          priceLineVisible: fl.priceLine,
          ...(fl.priceLine && { priceLineColor: d.color }),
          ...(!fl.visible && { visible: false }),
          ...(fmt.priceFormat && { priceFormat: fmt.priceFormat }),
        };
        const title = (lastValueVisible: boolean) => nameTitle(it.style, lastValueVisible, it.name);
        const curve = d.lineType === 'curved' ? { lineType: LineType.Curved } : {};
        let paneIndex = 0;
        if (d.pane === 'separate') {
          if (sepPane < 0) {
            chart.addPane();
            sepPane = chart.panes().length - 1;
          }
          paneIndex = sepPane;
        }
        let series: PineSeries;
        if (d.type === 'candle' || d.type === 'bar') {
          const common = { priceLineVisible: false, lastValueVisible: false, priceScaleId: 'right' };
          series = d.type === 'candle'
            ? chart.addSeries(CandlestickSeries, { ...common, upColor: d.color, downColor: d.color, borderVisible: true, wickVisible: true }, paneIndex)
            : chart.addSeries(BarSeries, { ...common, upColor: d.color, downColor: d.color }, paneIndex);
        } else if (d.type === 'histogram') {
          const scaleId = d.band ? `pine_band_${it.id}` : d.pane === 'price' ? `pine_hist_${it.id}` : 'right';
          series = chart.addSeries(
            HistogramSeries,
            {
              color: d.color,
              base: d.base ?? 0,
              lastValueVisible: d.band ? false : (fl.lastValue ?? d.pane === 'separate'),
              ...title(!d.band && (fl.lastValue ?? d.pane === 'separate')),
              priceScaleId: scaleId,
              ...(d.band ? { priceLineVisible: false } : styleOpts),
              ...(d.band && { autoscaleInfoProvider: () => ({ priceRange: { minValue: 0, maxValue: 1 } }) }),
            },
            paneIndex,
          );
          if (scaleId !== 'right') {
            chart.priceScale(scaleId, paneIndex).applyOptions({
              visible: false,
              scaleMargins: d.band ? { top: 0, bottom: 0 } : { top: 0.75, bottom: 0 },
            });
          }
        } else if (d.type === 'area') {
          const fade = fadedColor(d.color, 0.25);
          series = chart.addSeries(
            BaselineSeries,
            {
              baseValue: { type: 'price', price: d.base ?? 0 },
              lineWidth: d.lineWidth as LineWidth,
              topLineColor: d.color,
              topFillColor1: fade,
              topFillColor2: fade,
              bottomLineColor: d.color,
              bottomFillColor1: fade,
              bottomFillColor2: fade,
              lastValueVisible: fl.lastValue ?? d.pane === 'separate',
              ...title(fl.lastValue ?? d.pane === 'separate'),
              ...curve,
              crosshairMarkerVisible: false,
              priceScaleId: 'right',
              ...styleOpts,
            },
            paneIndex,
          );
        } else {
          series = chart.addSeries(
            LineSeries,
            {
              color: d.color,
              lineWidth: d.lineWidth as LineWidth,
              lineStyle: d.lineStyle === 'dotted' ? LineStyle.Dotted : d.lineStyle === 'dashed' ? LineStyle.Dashed : LineStyle.Solid,
              lineType: d.lineType === 'steps' ? LineType.WithSteps : d.lineType === 'curved' ? LineType.Curved : LineType.Simple,
              lastValueVisible: fl.lastValue ?? (d.pane === 'separate' || !d.hline),
              // The name belongs to the script's plots, not to each of its fixed levels.
              ...(!d.hline && title(fl.lastValue ?? true)),
              crosshairMarkerVisible: false,
              lineVisible: !d.pointsOnly,
              pointMarkersVisible: Boolean(d.pointsOnly),
              ...(d.pointsOnly && { pointMarkersRadius: d.lineWidth + 1 }),
              priceScaleId: 'right',
              ...styleOpts,
            },
            paneIndex,
          );
        }
        mine.push({ series });
      }
      for (const pane of markerPanes(it)) {
        // Invisible carrier: markers attach to a series.
        const separate = pane === 'separate';
        if (pane !== 'price' && sepPane < 0) {
          chart.addPane();
          sepPane = chart.panes().length - 1;
        }
        const paneIndex = pane === 'price' ? 0 : sepPane;
        const scaleId = separate ? `pine_mark_${it.id}` : 'right';
        const series = chart.addSeries(
          LineSeries,
          {
            lineVisible: false,
            priceLineVisible: false,
            lastValueVisible: false,
            crosshairMarkerVisible: false,
            priceScaleId: scaleId,
            ...(separate && { autoscaleInfoProvider: () => ({ priceRange: { minValue: 0, maxValue: 1 } }) }),
          },
          paneIndex,
        );
        if (separate) {
          chart.priceScale(scaleId, paneIndex).applyOptions({ visible: false, scaleMargins: { top: 0.12, bottom: 0.12 } });
        }
        const chars = new PineCharPrimitive();
        series.attachPrimitive(chars);
        mine.push({ series, plugin: createSeriesMarkers(series, []), chars });
      }
      if (!it.stale) for (const step of seriesSteps(it, mine)) step();
      const carried = drawingCarriers(it);
      for (const pane of carried) {
        if (pane === 'separate' && sepPane < 0) {
          chart.addPane();
          sepPane = chart.panes().length - 1;
        }
        const series = chart.addSeries(
          LineSeries,
          {
            lineVisible: false,
            priceLineVisible: false,
            lastValueVisible: false,
            crosshairMarkerVisible: false,
            priceScaleId: 'right',
          },
          pane === 'price' ? 0 : sepPane,
        );
        mine.push({ series });
      }
      if (!it.stale) for (const step of carrierSteps(it, mine, it.series.length + markerPanes(it).length)) step();
      for (const pane of ['price', 'separate'] as const) {
        const data = it.drawings[pane];
        if (!data) continue;
        // A script's own pane without a series of its own is scaled by its objects; otherwise they ride its first series.
        const hostIdx = pane === 'separate' ? it.series.findIndex((d) => d.pane === 'separate') : -1;
        const carrierIdx = it.series.length + markerPanes(it).length + carried.indexOf(pane);
        const host = hostIdx >= 0 ? mine[hostIdx].series : mine[carrierIdx].series;
        const prim = attachPineDrawings(host, chartTimes, hostIdx < 0 && pane === 'separate');
        if (!it.stale) prim.setData(data);
        st.objects.push({ itemId: it.id, pane, prim });
      }
      if (sepPane >= 0) {
        sizePanes(chart, paneState.current, [{ id: it.id, paneIndex: sepPane }]);
        const entries: PaneReg['entries'] = [];
        it.series.forEach((d, k) => {
          if (d.pane === 'separate' && !d.hline && !d.band && d.type !== 'candle' && d.type !== 'bar' && it.flags[k].visible && valuesOn(it)) {
            entries.push({ title: d.title, color: d.color, series: mine[k].series as ValueSeries });
          }
        });
        paneState.current.panes.set(it.id, { id: it.id, source: 'pine', paneIndex: sepPane, name: it.name, params: it.params, entries, precision: it.style?.precision, nameHidden: it.style?.nameInLegend === false });
      }
      // The plots drawn on the price pane, for the value spans of the script's row there.
      const priceEntries: OverlayReg['entries'] = [];
      it.series.forEach((d, k) => {
        if (d.pane !== 'separate' && !d.hline && !d.band && d.type !== 'candle' && d.type !== 'bar' && it.flags[k].visible && valuesOn(it)) {
          priceEntries.push({ title: d.title, color: d.color, series: mine[k].series as ValueSeries });
        }
      });
      if (priceEntries.length > 0) {
        paneState.current.overlays.set(it.id, { id: it.id, source: 'pine', precision: it.style?.precision, entries: priceEntries.length === 1 ? [{ ...priceEntries[0], title: '' }] : priceEntries });
      }
      it.model.fills.forEach((f, index) => {
        const at = (key: string) => mine[it.series.findIndex((d) => d.key === key)]?.series;
        const first = at(f.key1);
        const second = at(f.key2);
        if (!first || !second) return;
        const prim = new PineFillPrimitive(second);
        first.attachPrimitive(prim);
        if (!it.stale) prim.setData(fillData(it, index));
        st.fills.push({ itemId: it.id, index, prim });
      });
      st.built.push(...mine);
    }
    st.sig = sig;
    st.epoch = epochRef.current;
    st.cleared = items.some((it) => it.stale);
    st.filledKey = st.cleared ? '' : dataKey;
  }, [chart, chartStore, indicators, pineRuns, epochRef, lastVisibleTime, paneState, appearance, dataKey, switcher]);

  return clearSteps;
}
