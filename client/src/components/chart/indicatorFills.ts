/** The shaded band of a built-in indicator's series (VWAP's Momentum fill), attached to the series it is drawn beside. */
import type { ISeriesApi, SeriesType } from 'lightweight-charts';
import { PineFillPrimitive, type PineFillData } from '../pineFillPrimitive';

const fills = new WeakMap<ISeriesApi<SeriesType>, PineFillPrimitive>();

/** Makes `series` carry `fill`: attached on the first one, updated after, and detached when there is none. */
export function syncFill(series: ISeriesApi<SeriesType>, fill?: PineFillData): void {
  let primitive = fills.get(series);
  if (!fill) {
    if (!primitive) return;
    series.detachPrimitive(primitive);
    fills.delete(series);
    return;
  }
  if (!primitive) {
    primitive = new PineFillPrimitive(series);
    series.attachPrimitive(primitive);
    fills.set(series, primitive);
  }
  primitive.setData(fill);
}
