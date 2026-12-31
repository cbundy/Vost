/** Tape: a chart of its own, in the chart's place, with one-second bars and every trade drawn over them. */
import {
  CrosshairMode,
  LineStyle,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type MouseEventParams,
  type Time,
  type UTCTimestamp,
} from 'lightweight-charts';
import { CandlestickSeries, HistogramSeries, createChart } from '../lib/chartEngine';
import { useCallback, useEffect, useRef, useState } from 'react';
import { fmtCompact, fmtPrice, fmtTime } from '../lib/format';
import { DRAWER_QUERY } from '../lib/paneSizes';
import { getProvider } from '../lib/providers';
import { toPrefixed } from '../../../shared/symbolPrefixes.ts';
import type { TapeBar } from '../lib/tapeBars';
import { bestPrices, shouldOpenDom } from '../lib/tapeBook';
import { MICRO_MAX_BAR_SPACING, timeAtX } from '../lib/tapeMicro';
import { microEngaged, TAPE_SPEEDS } from '../lib/tapeSettings';
import {
  borderDownColor,
  borderUpColor,
  chartTheme,
  downColor,
  themeFont,
  upColor,
  useAppearance,
  volumeDownColor,
  volumeUpColor,
  wickDownColor,
  wickUpColor,
} from '../lib/theme';
import { fmtTick } from '../lib/time';
import { useChart } from '../state/chartContext';
import { useStore } from '../state/store';
import { chartPaint } from './chart/chartPaint';
import { tapeRightOffset } from './chart/tapeBookDraw';
import { barGeometry, TapePrimitive, VOLUME_TOP } from './chart/tapePrimitive';
import { useTapeFeed } from './chart/useTapeFeed';

const RIGHT_OFFSET = 6;
const NO_BODY = 'rgba(0,0,0,0)';

const candle = (b: TapeBar) => ({ time: b.time as UTCTimestamp, open: b.open, high: b.high, low: b.low, close: b.close });
const volume = (b: TapeBar) => ({ time: b.time as UTCTimestamp, value: b.volume, color: b.close >= b.open ? volumeUpColor() : volumeDownColor() });
const precisionOf = (price: number) => (price >= 1 ? 2 : price >= 0.01 ? 4 : 6);

/**
 * The candle series' look. Hidden candles are transparent and not removed, so the price scale still follows them; their
 * own last-price line and label would be transparent too, so a price line stands in (`sync`).
 */
const candleColors = (shown: boolean) => ({
  upColor: shown ? upColor() : NO_BODY,
  downColor: shown ? downColor() : NO_BODY,
  wickVisible: shown,
  borderVisible: shown,
  borderUpColor: borderUpColor(),
  borderDownColor: borderDownColor(),
  wickUpColor: wickUpColor(),
  wickDownColor: wickDownColor(),
  priceLineVisible: shown,
  lastValueVisible: shown,
});

interface Series {
  chart: IChartApi;
  candles: ISeriesApi<'Candlestick'>;
  volume: ISeriesApi<'Histogram'>;
  /** The last price while the candles are hidden. */
  lastPrice: IPriceLine | null;
  bid: IPriceLine | null;
  ask: IPriceLine | null;
}

export function TapeView({ providerId, symbol }: { providerId: string; symbol: string }) {
  const settings = useStore((s) => s.tapeSettings);
  const timeZone = useStore((s) => s.timeZone);
  const appearance = useAppearance();
  const container = useRef<HTMLDivElement>(null);
  const series = useRef<Series | null>(null);
  const primitive = useRef<TapePrimitive | null>(null);
  /** Bars the series hold; 0 sends them all again. */
  const sent = useRef(0);
  const hovered = useRef<number | null>(null);
  const precision = useRef(0);
  const [shown, setShown] = useState<TapeBar | null>(null);
  const micro = useChart((s) => s.tapeMicro);
  const setMicro = useChart((s) => s.setTapeMicro);
  const engaged = useRef(false);
  /** The crosshair's x over a bar. */
  const hoveredX = useRef<number | null>(null);
  /** The time (ms) under the crosshair while microstructure is engaged. */
  const [hoveredMs, setHoveredMs] = useState<number | null>(null);

  const { feed, note } = useTapeFeed(providerId, symbol, useCallback(() => primitive.current?.update(), []));

  const showLegend = () => {
    const bars = feed.current?.bars.bars ?? [];
    const bar = (hovered.current !== null && bars[hovered.current - (bars[0]?.time ?? 0)]) || bars.at(-1) || null;
    setShown((old) =>
      old && bar && old.time === bar.time && old.close === bar.close && old.volume === bar.volume ? old : bar && { ...bar },
    );
    // Read again on every frame: the chart scrolls under a pointer that stays still.
    const x = engaged.current ? hoveredX.current : null;
    const geometry = x === null || !series.current ? null : barGeometry(series.current.chart.timeScale());
    setHoveredMs(x === null || !geometry || !bars[0] ? null : Math.round(timeAtX(x, { firstSecond: bars[0].time, ...geometry })));
  };

  /* Zooming and the settings decide whether microstructure is engaged. */
  const syncMicro = () => {
    const s = series.current;
    if (!s) return;
    engaged.current = microEngaged(useStore.getState().tapeSettings, s.chart.timeScale().options().barSpacing);
    setMicro(engaged.current);
    showLegend();
  };

  /* Sends the series what changed since the last frame. */
  const sync = () => {
    const s = series.current;
    const tape = feed.current?.bars;
    if (!s || !tape) return;
    const change = tape.take();
    const { bars } = tape;
    if (sent.current === 0 || change?.reset || (change && change.from < sent.current - 1)) {
      s.candles.setData(bars.map(candle));
      s.volume.setData(bars.map(volume));
    } else if (change) {
      for (let i = change.from; i < bars.length; i++) {
        s.candles.update(candle(bars[i]));
        s.volume.update(volume(bars[i]));
      }
    }
    sent.current = bars.length;
    const last = bars.at(-1);
    if (useStore.getState().tapeSettings.showCandles || !last) {
      if (s.lastPrice) s.candles.removePriceLine(s.lastPrice);
      s.lastPrice = null;
    } else {
      const line = { price: last.close, color: last.close >= last.open ? upColor() : downColor(), lineWidth: 1 as const, lineStyle: LineStyle.Dotted, axisLabelVisible: true, title: '' };
      if (s.lastPrice) s.lastPrice.applyOptions(line);
      else s.lastPrice = s.candles.createPriceLine(line);
    }
    if (last && precisionOf(last.close) !== precision.current) {
      precision.current = precisionOf(last.close);
      s.candles.applyOptions({ priceFormat: { type: 'price', precision: precision.current, minMove: Number(`1e-${precision.current}`) } });
    }
    const best = bestPrices(useStore.getState().tapeSettings.bidAsk ? (feed.current?.lastBook ?? null) : null);
    for (const [side, color] of [
      ['bid', upColor()],
      ['ask', downColor()],
    ] as const) {
      const price = best[side];
      const old = s[side];
      if (price === null) {
        if (old) s.candles.removePriceLine(old);
        s[side] = null;
        continue;
      }
      const line = { price, color, lineWidth: 1 as const, lineStyle: LineStyle.Solid, axisLabelVisible: true, title: '' };
      if (old) old.applyOptions(line);
      else s[side] = s.candles.createPriceLine(line);
    }
    showLegend();
  };
  const syncRef = useRef(sync);
  syncRef.current = sync;

  useEffect(() => {
    const el = container.current!;
    const paint = chartPaint();
    const chart = createChart(el, {
      ...paint,
      autoSize: true,
      layout: { ...paint.layout, fontSize: 11 },
      crosshair: { ...paint.crosshair, mode: CrosshairMode.Normal },
      timeScale: { ...paint.timeScale, timeVisible: true, secondsVisible: true, rightOffset: RIGHT_OFFSET },
    });
    const candles = chart.addSeries(CandlestickSeries, { priceLineStyle: LineStyle.Dotted });
    candles.priceScale().applyOptions({ scaleMargins: { top: 0.2, bottom: 0.25 } });
    const bars = chart.addSeries(HistogramSeries, { priceScaleId: 'volume', priceFormat: { type: 'volume' }, lastValueVisible: false, priceLineVisible: false });
    chart.priceScale('volume').applyOptions({ scaleMargins: { top: VOLUME_TOP, bottom: 0 } });
    series.current = { chart, candles, volume: bars, lastPrice: null, bid: null, ask: null };
    const prim = new TapePrimitive(
      () => {
        const f = feed.current;
        if (!f) return null;
        const settings = useStore.getState().tapeSettings;
        return {
          trades: f.trades,
          firstSecond: f.bars.bars[0]?.time ?? 0,
          version: f.version,
          book: { book: f.lastBook, ladder: settings.slivers ? f.ladder() : null, pace: f.pace },
          settings,
          colors: { buy: upColor(), sell: downColor(), text: chartTheme.text, background: chartTheme.background, grid: chartTheme.grid },
          font: themeFont().ui,
        };
      },
      () => syncRef.current(),
    );
    candles.attachPrimitive(prim);
    primitive.current = prim;
    const onMove = (param: MouseEventParams<Time>) => {
      hovered.current = param.time === undefined ? null : (param.time as number);
      hoveredX.current = param.time === undefined ? null : (param.point?.x ?? null);
      showLegend();
    };
    chart.subscribeCrosshairMove(onMove);
    chart.timeScale().subscribeVisibleLogicalRangeChange(syncMicro);
    return () => {
      setMicro(false);
      candles.detachPrimitive(prim);
      primitive.current = null;
      series.current = null;
      chart.remove();
    };
    // Once: everything it reads later is read through refs and the store.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* Another market starts from empty series. */
  useEffect(() => {
    sent.current = 0;
    hovered.current = null;
    hoveredX.current = null;
    precision.current = 0;
    setShown(null);
    setHoveredMs(null);
    series.current?.candles.setData([]);
    series.current?.volume.setData([]);
    primitive.current?.update();
  }, [providerId, symbol]);

  useEffect(() => {
    series.current?.chart.applyOptions(chartPaint());
    series.current?.candles.applyOptions(candleColors(settings.showCandles));
    sent.current = 0; // the volume bars carry their colours in their data
    primitive.current?.update();
  }, [appearance, settings.showCandles]);

  const spacing = TAPE_SPEEDS.find((s) => s.id === settings.speed)!.spacing;
  const rightOffset = tapeRightOffset(spacing, settings, RIGHT_OFFSET);
  useEffect(() => {
    series.current?.chart.timeScale().applyOptions({ barSpacing: spacing, rightOffset });
  }, [spacing, rightOffset]);

  /* Mounting is Tape being turned on. */
  useEffect(() => {
    const store = useStore.getState();
    if (!shouldOpenDom(store.tapeSettings, store.sidePanelCollapsed, window.matchMedia(DRAWER_QUERY).matches)) return;
    store.setSidePanel('orderbook');
    store.setSidePanelCollapsed(false);
  }, []);

  useEffect(() => {
    // 0 is the chart's own limit.
    series.current?.chart.timeScale().applyOptions({ maxBarSpacing: settings.microstructure ? MICRO_MAX_BAR_SPACING : 0 });
    syncMicro();
    primitive.current?.update();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings]);

  useEffect(() => {
    series.current?.chart.applyOptions({
      localization: { locale: 'en-US', timeFormatter: (t: Time) => fmtTime(t as number, { timeZone, seconds: true }) },
      timeScale: { tickMarkFormatter: (t: Time, type: number) => fmtTick(t as number, type, timeZone) },
    });
  }, [timeZone]);

  const diff = shown ? shown.close - shown.open : 0;
  return (
    <div className="tape-view">
      <div className="chart-legend tape-legend">
        <div className="legend-line">
          <span className="legend-title">
            {getProvider(providerId).name} · {toPrefixed(providerId, symbol)} · 1s
          </span>
          {shown && (
            <span className={`legend-ohlc ${diff >= 0 ? 'pos' : 'neg'}`}>
              O <b>{fmtPrice(shown.open)}</b> H <b>{fmtPrice(shown.high)}</b> L <b>{fmtPrice(shown.low)}</b> C <b>{fmtPrice(shown.close)}</b>
            </span>
          )}
        </div>
        {shown && (
          <div className="legend-sub">
            V <b>{fmtCompact(shown.volume)}</b>{' '}
            <span className="tape-time">
              {hoveredMs === null
                ? fmtTime(shown.time, { timeZone, seconds: true })
                : `${fmtTime(Math.floor(hoveredMs / 1000), { timeZone, seconds: true })}.${String(hoveredMs % 1000).padStart(3, '0')}`}
            </span>
            {micro && <span className="tape-micro-tag">Microstructure</span>}
          </div>
        )}
        <div className="legend-sub tape-hint">Indicators and drawings are not shown in Tape.</div>
      </div>
      <div className="tape-container" ref={container} />
      {note && (
        <div className="tape-note" role="status">
          {note}
        </div>
      )}
    </div>
  );
}
