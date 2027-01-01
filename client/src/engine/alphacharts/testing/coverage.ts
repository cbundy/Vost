/**
 * The entries of `API.md` the adapter passes the shared checks for. #884 widens this list; how the entries left out are
 * to be built is in `docs/spikes/alphacharts/README.md`. Left out are the price lines, the markers and
 * `detachPrimitive` of a series, and the series options of the series types still to come.
 */
import { entryKeys, readApiInventory } from '../../adapter/apiEntries';

const inventory = readApiInventory();
const keys = entryKeys(inventory);

/** Left to the shared overlay: the probes of `remove` and `customSeriesDefaultOptions` need them. */
export const OVERLAID: ReadonlySet<string> = new Set(['`addCustomSeries(view, options)`', '`attachPrimitive`']);

const NOT_YET: Record<string, (key: string) => boolean> = {
  Module: (key) => key === '`createSeriesMarkers`',
  Chart: () => false,
  'Chart options': () => false,
  'Time scale': () => false,
  // Each of these checks is of the right scale, the series' own.
  'Price scale': () => false,
  Pane: () => false,
  'Series options': (key) => !SERIES_OPTIONS.includes(key),
};

const MAIN_SERIES = [
  '`setData`',
  '`update`',
  '`data`',
  '`dataByIndex(index, mismatch)`',
  '`priceToCoordinate`',
  '`coordinateToPrice`',
  '`priceFormatter`',
  '`priceScale`',
  '`getPane`',
  'Series: `applyOptions`',
  'Series: `options`',
  '`subscribeDataChanged` / `unsubscribeDataChanged`',
];

/** The series options alphacharts draws, itself or through what the adapter gives it. */
const SERIES_OPTIONS = [
  '`priceScaleId`',
  '`priceFormat`',
  '`autoscaleInfoProvider`',
  '`visible`',
  '`base`',
  '`upColor`, `downColor`, `borderVisible`, `wickVisible`, `borderUpColor`, `borderDownColor`, `wickUpColor`, `wickDownColor`',
  '`baseValue`',
  '`topLineColor`, `topFillColor1`, `topFillColor2`, `bottomLineColor`, `bottomFillColor1`, `bottomFillColor2`',
  '`color`, `lineColor`, `topColor`, `bottomColor`',
  'per-bar colours in data items',
  '`lastValueVisible`, `title`',
  '`priceLineVisible`, `priceLineColor`, `priceLineWidth`, `priceLineStyle`',
  '`lineWidth`, `lineStyle`, `lineType`, `lineVisible`',
  '`pointMarkersVisible`, `pointMarkersRadius`',
  '`crosshairMarkerVisible`',
];

export const COVERED = inventory.filter((entry, i) => {
  const key = keys[i];
  if (OVERLAID.has(key)) return true;
  if (entry.section === 'Series') return MAIN_SERIES.includes(key);
  return Object.hasOwn(NOT_YET, entry.section) && !NOT_YET[entry.section](key);
});
