import { ColorType, type IChartApi, type ISeriesApi, type Time, type UTCTimestamp } from 'lightweight-charts';
import { AreaSeries, createChart } from '../../lib/chartEngine';
import { useEffect, useMemo, useRef } from 'react';
import type { TradingSnapshot } from '../../../../shared/trading.ts';
import { fmtPct, fmtTime } from '../../lib/format';
import { chartTheme, downColor, rgba, upColor, useAppearance } from '../../lib/theme';
import { fmtTick } from '../../lib/time';
import { equityOf, equitySeries, fmtAmount, fmtPnl, pnlClass, realizedNet, returnPct, unrealizedTotal, type EquityPoint } from '../../lib/trading';
import { useStore } from '../../state/store';

function EquityLine({ points, gain }: { points: EquityPoint[]; gain: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const chartRef = useRef<{ chart: IChartApi; series: ISeriesApi<'Area'> } | null>(null);
  const timeZone = useStore((s) => s.timeZone);
  const appearance = useAppearance();

  // One chart per appearance: prices move every second and only replace its data.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const chart = createChart(el, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: 'transparent' }, textColor: chartTheme.text, fontSize: 10 },
      grid: { vertLines: { color: chartTheme.gridFaint }, horzLines: { color: chartTheme.gridFaint } },
      rightPriceScale: { borderColor: chartTheme.scaleBorder },
      timeScale: { borderColor: chartTheme.scaleBorder, timeVisible: true, secondsVisible: false },
      crosshair: { vertLine: { color: chartTheme.crosshairFaint }, horzLine: { color: chartTheme.crosshairFaint } },
      handleScroll: false,
      handleScale: false,
    });
    const series = chart.addSeries(AreaSeries, { lineWidth: 2, priceLineVisible: false, bottomColor: 'rgba(0,0,0,0)' });
    chartRef.current = { chart, series };
    return () => {
      chartRef.current = null;
      chart.remove();
    };
  }, [appearance]);

  useEffect(() => {
    chartRef.current?.chart.applyOptions({
      localization: { timeFormatter: (t: Time) => fmtTime(t as number, { timeZone }) },
      timeScale: { tickMarkFormatter: (t: Time, type: number) => fmtTick(t as number, type, timeZone) },
    });
  }, [timeZone, appearance]);

  useEffect(() => {
    const current = chartRef.current;
    if (!current) return;
    const color = gain ? upColor() : downColor();
    current.series.applyOptions({ lineColor: color, topColor: rgba(color, 0.28) });
    current.series.setData(points.map((p) => ({ time: p.time as UTCTimestamp, value: p.value })));
    // A young account's whole line can lie within minutes: label seconds then.
    current.chart.timeScale().applyOptions({ secondsVisible: points[points.length - 1].time - points[0].time < 3600 });
    current.chart.timeScale().fitContent();
  }, [points, gain, appearance]);

  return <div ref={ref} className="portfolio-chart" data-testid="equity-line" />;
}

export function PortfolioTab({ snapshot }: { snapshot: TradingSnapshot }) {
  const { account, positions, fills } = snapshot;
  const equity = equityOf(account, positions);
  const realized = realizedNet(fills);
  const unrealized = unrealizedTotal(positions);
  const change = returnPct(equity, account.startingBalance);
  const points = useMemo(() => equitySeries(account, fills, equity, Date.now()), [account, fills, equity]);
  const stats: Array<[string, string, string]> = [
    ['Equity', fmtAmount(equity), ''],
    ['Cash', fmtAmount(account.cash), ''],
    ['Realized PnL', fmtPnl(realized), pnlClass(realized)],
    ['Unrealized PnL', fmtPnl(unrealized), pnlClass(unrealized)],
    ['Return', fmtPct(change), pnlClass(change)],
  ];
  return (
    <div className="portfolio">
      <dl className="portfolio-stats">
        {stats.map(([label, value, tone]) => (
          <div key={label} className="portfolio-stat">
            <dt>{label}</dt>
            <dd className={tone}>{value}</dd>
          </div>
        ))}
      </dl>
      <EquityLine points={points} gain={equity >= account.startingBalance} />
    </div>
  );
}
