/** `IPriceScaleApi` for one pane's scale, looked up at each call as the library does. */
import type { IPriceScaleApi } from 'lightweight-charts';
import type { ChartContext } from './context';
import { merge, type DeepPartial, type PriceScaleOptions } from './model/types';
import { guarded } from './notImplemented';
import { copyOptions } from './options';

export function createPriceScaleApi(context: ChartContext, id: string, paneIndex: number): IPriceScaleApi {
  const { model } = context;
  const scale = () => model.priceScale(id, paneIndex);
  const laidOut = () => {
    context.ensureLayout();
    return scale();
  };
  const applyOptions = (change: object) =>
    context.change(() => {
      model.applyPriceScaleOptions(id, change as DeepPartial<PriceScaleOptions>, paneIndex);
      // The chart's options say what panes added later start from.
      if (id === 'left') merge(context.options.leftPriceScale, change);
      if (id === 'right') merge(context.options.rightPriceScale, change);
    });

  const api: IPriceScaleApi = {
    applyOptions,
    options: () => copyOptions(scale().options()) as ReturnType<IPriceScaleApi['options']>,
    width() {
      const shown = laidOut().options().visible;
      const layout = model.layout();
      if (!shown || !layout) return 0;
      return id === 'left' ? layout.leftAxisWidth : id === 'right' ? layout.rightAxisWidth : 0;
    },
    setVisibleRange: (range) => context.change(() => laidOut().setVisibleRange(range)),
    getVisibleRange: () => laidOut().getVisibleRange(),
    setAutoScale: (on) => applyOptions({ autoScale: on }),
  };
  return guarded(api, context.assertAlive);
}
