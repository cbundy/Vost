import { describe, expect, it, vi } from 'vitest';
import type { OptionsHistoryRow } from '../../../../shared/options.ts';
import { defaultIndicator } from '../../lib/indicatorCompute';
import { optionsStudies, STUDY_PLOTS } from '../../lib/optionsStudies';
import type { IndicatorStyle } from '../../lib/plotStyle';
import { theme } from '../../lib/theme';
import { OptionsHeatmapPrimitive } from './optionsHeatmapPrimitive';

const rows = [{ time: 100, strikes: [[90, 4], [110, -2]] }] as OptionsHistoryRow[];

function paint(style?: IndicatorStyle, held: OptionsHistoryRow[] = rows) {
  const studies = optionsStudies([{ ...defaultIndicator('options-heatmap'), ...(style && { style }) }]);
  const prim = new OptionsHeatmapPrimitive(() => ({ studies, rows: held, step: 100, times: [0, 100, 200], barSeconds: 100 }));
  const requestUpdate = vi.fn();
  prim.attached({
    // As lightweight-charts: a bar index that is not whole answers 0.
    chart: { timeScale: () => ({ logicalToCoordinate: (i: number) => (Number.isInteger(i) ? i * 10 : 0) }) },
    series: { priceToCoordinate: (price: number) => 500 - price },
    requestUpdate,
  } as never);
  const fills: { color: string; rects: number[][] }[] = [];
  let rects: number[][] = [];
  const ctx = {
    fillStyle: '',
    save: () => undefined,
    restore: () => undefined,
    beginPath: () => void (rects = []),
    rect: (...box: number[]) => void rects.push(box),
    fill() {
      fills.push({ color: this.fillStyle, rects });
    },
  };
  const target = { useMediaCoordinateSpace: (f: (s: unknown) => void) => f({ context: ctx, mediaSize: { width: 400, height: 500 } }) };
  for (const view of prim.paneViews()) view.renderer()!.draw(target as never);
  prim.update();
  return { fills, requestUpdate, zOrders: prim.paneViews().map((v) => v.zOrder!()) };
}

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(',');

describe('OptionsHeatmapPrimitive', () => {
  it('fills the cells behind the candles, green and red by sign, the stronger the more opaque', () => {
    const { fills, zOrders, requestUpdate } = paint();
    expect(zOrders).toEqual(['bottom']);
    expect(fills).toEqual([
      { color: `rgba(${rgb(theme.green)},0.7)`, rects: [[10, 400, 10, 20]] },
      { color: `rgba(${rgb(theme.red)},0.37)`, rects: [[10, 380, 10, 20]] },
    ]);
    expect(requestUpdate).toHaveBeenCalledOnce();
  });

  it('takes each row’s colour, opacity and visibility', () => {
    const plots = STUDY_PLOTS['options-heatmap'];
    const { fills } = paint({ plots: { [plots.positive.key]: { color: '#ff0000', opacity: 50 }, [plots.negative.key]: { visible: false } } });
    expect(fills.map((f) => f.color)).toEqual(['rgba(255,0,0,0.35)']);
  });

  it('paints nothing without rows', () => {
    expect(paint(undefined, []).fills).toEqual([]);
  });
});
