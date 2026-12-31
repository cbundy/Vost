/** `ISeriesApi` over one series of the model. */
import type { Coordinate, ISeriesApi, SeriesType, Time } from 'lightweight-charts';
import type { ChartContext } from './context';
import type { Series } from './model/chartModel';
import type { DataItem, DeepPartial, MismatchDirection, SeriesOptions } from './model/types';
import { guarded, notImplemented } from './notImplemented';
import { copyOptions } from './options';
import { createPriceScaleApi } from './priceScaleApi';

export function createSeriesApi(context: ChartContext, series: Series): ISeriesApi<SeriesType, Time> {
  const { model } = context;
  /** A removed series takes no data: the model would keep its times on the time scale. */
  const attached = () => {
    if (!model.panes().some((pane) => pane.series.includes(series))) throw new Error('Series not found');
    return series;
  };
  const laidOut = () => {
    context.ensureLayout();
    return attached();
  };
  type Api = ISeriesApi<SeriesType, Time>;
  const changeData = (run: () => void) => {
    context.change(run);
    context.refreshCrosshair();
  };

  const api: Api = {
    setData: (data) => changeData(() => attached().setData(data as unknown as DataItem[])),
    update(bar, historicalUpdate) {
      if (historicalUpdate) notImplemented('series.update with historicalUpdate', 'not used by the app')();
      changeData(() => attached().update(bar as unknown as DataItem));
    },
    data: () => series.data() as unknown as ReturnType<Api['data']>,
    dataByIndex: (index, mismatch) => series.dataByIndex(index, mismatch as unknown as MismatchDirection) as unknown as ReturnType<Api['dataByIndex']>,
    subscribeDataChanged: (handler) => series.subscribeDataChanged(handler),
    unsubscribeDataChanged: (handler) => series.unsubscribeDataChanged(handler),
    applyOptions: (change) => context.change(() => attached().applyOptions(change as DeepPartial<SeriesOptions>)),
    options: () => copyOptions(series.options()) as unknown as ReturnType<Api['options']>,
    priceFormatter: () => series.priceFormatter(),
    priceScale: () => createPriceScaleApi(context, series.priceScaleId(), attached().paneIndex()),
    priceToCoordinate: (price) => laidOut().priceToCoordinate(price) as Coordinate | null,
    coordinateToPrice: (y) => laidOut().coordinateToPrice(y) as ReturnType<Api['coordinateToPrice']>,
    seriesType: () => series.seriesType(),
    seriesOrder: () => model.paneOf(series).series.indexOf(series),
    getPane: () => context.paneApi(model.paneOf(series)),
    moveToPane(paneIndex) {
      context.change(() => series.moveToPane(paneIndex));
      context.forgetRemoved();
    },
    setSeriesOrder: notImplemented('series.setSeriesOrder', 'not used by the app'),
    barsInLogicalRange: notImplemented('series.barsInLogicalRange', 'not used by the app'),
    pop: notImplemented('series.pop', 'not used by the app'),
    lastValueData: notImplemented('series.lastValueData', 'not used by the app'),
    createPriceLine: (options) => context.priceLines.create(attached(), options),
    removePriceLine: (line) => context.priceLines.remove(series, line),
    priceLines: () => context.priceLines.list(series),
    attachPrimitive(primitive) {
      attached();
      context.primitives.attach(api, primitive, api);
      context.requestUpdate();
    },
    detachPrimitive(primitive) {
      if (context.primitives.detach(api, primitive)) context.requestUpdate();
    },
  };
  series.extraAutoscale = ({ from, to }) => context.autoscaleInfo(api, from, to);
  return guarded(api, context.assertAlive);
}
