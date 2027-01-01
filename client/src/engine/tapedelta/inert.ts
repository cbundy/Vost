/**
 * What the adapter does not draw yet. Every member here accepts its call, draws nothing and answers with an empty value
 * or another stand-in, so that the app runs on without errors. `inertMembers` names them all; `adapter.test.ts` fails on
 * a member that is neither mapped nor listed.
 */
import type {
  IPaneApi,
  IPriceLine,
  IPriceScaleApi,
  ISeriesApi,
  PriceLineOptions,
  PriceScaleMode,
  PriceScaleOptions,
  SeriesType,
  Time,
} from 'lightweight-charts';

const named = (owner: string, members: string) => members.split(' ').map((member) => `${owner}.${member}`);

export const inertMembers: readonly string[] = [
  ...named(
    'chart',
    'addSeries removeSeries addPane removePane swapPanes subscribeClick unsubscribeClick subscribeDblClick ' +
      'unsubscribeDblClick setCrosshairPosition clearCrosshairPosition horzBehaviour priceScale',
  ),
  ...named('timeScale', 'scrollPosition scrollToPosition scrollToRealTime resetTimeScale subscribeSizeChange unsubscribeSizeChange'),
  // The main series: its data, options and coordinates are mapped.
  ...named(
    'mainSeries',
    'barsInLogicalRange subscribeDataChanged unsubscribeDataChanged createPriceLine removePriceLine priceLines ' +
      'attachPrimitive detachPrimitive priceScale getPane moveToPane seriesOrder setSeriesOrder lastValueData pop',
  ),
  // Every other series, and every pane, price scale and price line.
  ...named(
    'series',
    'priceFormatter priceToCoordinate coordinateToPrice barsInLogicalRange applyOptions options priceScale setData update ' +
      'dataByIndex data subscribeDataChanged unsubscribeDataChanged seriesType attachPrimitive detachPrimitive createPriceLine ' +
      'removePriceLine priceLines moveToPane seriesOrder setSeriesOrder getPane lastValueData pop',
  ),
  ...named(
    'pane',
    'getHeight setHeight moveTo paneIndex getSeries getHTMLElement attachPrimitive detachPrimitive priceScale ' +
      'setPreserveEmptyPane preserveEmptyPane getStretchFactor setStretchFactor addCustomSeries addSeries',
  ),
  ...named('priceScale', 'applyOptions options width setVisibleRange getVisibleRange setAutoScale'),
  ...named('priceLine', 'applyOptions options'),
];

export function inertPriceLine(options: Partial<PriceLineOptions>): IPriceLine {
  let own = { ...options } as PriceLineOptions;
  return {
    applyOptions: (next) => void (own = { ...own, ...next }),
    options: () => own,
  };
}

export function inertPriceScale(): IPriceScaleApi {
  let own = { autoScale: true, mode: 0 as PriceScaleMode, invertScale: false, visible: true, scaleMargins: { top: 0.2, bottom: 0.1 } };
  return {
    applyOptions: (next) => void (own = { ...own, ...(next as typeof own) }),
    options: () => own as PriceScaleOptions,
    width: () => 0,
    setVisibleRange: () => {},
    getVisibleRange: () => null,
    setAutoScale: (on) => void (own = { ...own, autoScale: on }),
  };
}

const formatter = { format: (price: number) => price.toFixed(2), formatTickmarks: (prices: readonly number[]) => prices.map((p) => p.toFixed(2)) };

export function inertSeries(type: SeriesType, options: object, pane: () => IPaneApi<Time>): ISeriesApi<SeriesType, Time> {
  let own: object = { priceFormat: { type: 'price', precision: 2, minMove: 0.01 }, ...options };
  const scale = inertPriceScale();
  return {
    priceFormatter: () => formatter,
    priceToCoordinate: () => null,
    coordinateToPrice: () => null,
    barsInLogicalRange: () => null,
    applyOptions: (next: object) => void (own = { ...own, ...next }),
    options: () => own as never,
    priceScale: () => scale,
    setData: () => {},
    update: () => {},
    dataByIndex: () => null,
    data: () => [],
    subscribeDataChanged: () => {},
    unsubscribeDataChanged: () => {},
    seriesType: () => type,
    attachPrimitive: () => {},
    detachPrimitive: () => {},
    createPriceLine: inertPriceLine,
    removePriceLine: () => {},
    priceLines: () => [],
    moveToPane: () => {},
    seriesOrder: () => 0,
    setSeriesOrder: () => {},
    getPane: pane,
    lastValueData: () => ({ noData: true }),
    pop: () => [],
  };
}

/** A pane beside the price pane, or the price pane itself, whose size is then the plot's. */
export function inertPane(index: () => number, height: () => number): IPaneApi<Time> {
  let stretch = 1;
  const scale = inertPriceScale();
  const pane: IPaneApi<Time> = {
    getHeight: height,
    setHeight: () => {},
    moveTo: () => {},
    paneIndex: index,
    getSeries: () => [],
    getHTMLElement: () => null,
    attachPrimitive: () => {},
    detachPrimitive: () => {},
    priceScale: () => scale,
    setPreserveEmptyPane: () => {},
    preserveEmptyPane: () => false,
    getStretchFactor: () => stretch,
    setStretchFactor: (factor) => void (stretch = factor),
    addCustomSeries: (_view, options) => inertSeries('Custom', options ?? {}, () => pane) as never,
    addSeries: (definition, options) => inertSeries(definition.type, options ?? {}, () => pane) as never,
  };
  return pane;
}
