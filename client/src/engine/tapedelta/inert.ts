/**
 * What the adapter does not draw yet. Every member here accepts its call, draws nothing and answers with an empty value
 * or another stand-in, so that the app runs on without errors. `inertMembers` names them all; `adapter.test.ts` fails on
 * a member that is neither mapped nor listed. Primitives, markers and price lines are the shared overlay's, which serves
 * them on the series and panes of `chart.addSeries` and `chart.panes`.
 */
import type {
  IPaneApi,
  IPriceScaleApi,
  ISeriesApi,
  PriceScaleMode,
  PriceScaleOptions,
  SeriesType,
  Time,
} from 'lightweight-charts';

const named = (owner: string, members: string) => members.split(' ').map((member) => `${owner}.${member}`);

export const inertMembers: readonly string[] = [
  ...named(
    'chart',
    'addPane removePane swapPanes subscribeClick unsubscribeClick subscribeDblClick ' +
      'unsubscribeDblClick setCrosshairPosition clearCrosshairPosition horzBehaviour priceScale',
  ),
  ...named('timeScale', 'scrollPosition scrollToPosition scrollToRealTime resetTimeScale subscribeSizeChange unsubscribeSizeChange'),
  // The series TapeDelta draws: its data, options and coordinates are mapped.
  ...named('mainSeries', 'barsInLogicalRange priceScale moveToPane seriesOrder setSeriesOrder lastValueData pop'),
  // Every other series, and every pane and price scale.
  ...named(
    'series',
    'priceFormatter priceToCoordinate coordinateToPrice barsInLogicalRange applyOptions options priceScale setData update ' +
      'dataByIndex data subscribeDataChanged unsubscribeDataChanged seriesType moveToPane seriesOrder setSeriesOrder ' +
      'lastValueData pop',
  ),
  ...named(
    'pane',
    'getHeight setHeight moveTo paneIndex getSeries getHTMLElement priceScale setPreserveEmptyPane preserveEmptyPane ' +
      'getStretchFactor setStretchFactor addCustomSeries addSeries',
  ),
  ...named('priceScale', 'applyOptions options width setVisibleRange getVisibleRange setAutoScale'),
];

/** What TapeDelta does answer of its price pane's scale. */
export type PricePaneScale = Pick<IPriceScaleApi, 'width' | 'getVisibleRange'>;

/** A price scale that keeps its options and does nothing with them; the price pane's reads its width and prices. */
export function inertPriceScale(pricePane?: PricePaneScale): IPriceScaleApi {
  let own = { autoScale: true, mode: 0 as PriceScaleMode, invertScale: false, visible: true, scaleMargins: { top: 0.2, bottom: 0.1 } };
  return {
    applyOptions: (next) => void (own = { ...own, ...(next as typeof own) }),
    options: () => own as PriceScaleOptions,
    width: pricePane?.width ?? (() => 0),
    setVisibleRange: () => {},
    getVisibleRange: pricePane?.getVisibleRange ?? (() => null),
    // The price pane's scale cannot be told, so it says what it says on its own.
    setAutoScale: pricePane ? () => {} : (on) => void (own = { ...own, autoScale: on }),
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
    moveToPane: () => {},
    seriesOrder: () => 0,
    setSeriesOrder: () => {},
    getPane: pane,
    lastValueData: () => ({ noData: true }),
    pop: () => [],
  } as unknown as ISeriesApi<SeriesType, Time>;
}

/** A pane beside the price pane, or the price pane itself, whose size is then the plot's. */
export function inertPane(index: () => number, height: () => number): IPaneApi<Time> {
  let stretch = 1;
  const scale = inertPriceScale();
  const pane = {
    getHeight: height,
    setHeight: () => {},
    moveTo: () => {},
    paneIndex: index,
    getSeries: () => [],
    getHTMLElement: () => null,
    priceScale: () => scale,
    setPreserveEmptyPane: () => {},
    preserveEmptyPane: () => false,
    getStretchFactor: () => stretch,
    setStretchFactor: (factor: number) => void (stretch = factor),
    addCustomSeries: (_view: unknown, options?: object) => inertSeries('Custom', options ?? {}, () => pane),
    addSeries: (definition: { type: SeriesType }, options?: object) => inertSeries(definition.type, options ?? {}, () => pane),
  } as unknown as IPaneApi<Time>;
  return pane;
}
