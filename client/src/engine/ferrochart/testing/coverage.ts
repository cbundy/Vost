/**
 * The entries of `API.md` the adapter passes the shared checks for. #878 widens this list; the entries left out, and
 * why, are in `docs/spikes/ferrochart/README.md`.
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

/** The series options FerroChart draws, itself or through what the adapter gives it. */
const SERIES_OPTIONS = [
  '`priceScaleId`',
  '`autoscaleInfoProvider`',
  '`visible`',
  '`lastValueVisible`, `title`',
  '`priceFormat`',
  '`base`',
  '`baseValue`',
  '`color`, `lineColor`, `topColor`, `bottomColor`',
  '`upColor`, `downColor`, `borderVisible`, `wickVisible`, `borderUpColor`, `borderDownColor`, `wickUpColor`, `wickDownColor`',
  '`lineWidth`, `lineStyle`, `lineType`, `lineVisible`',
  '`pointMarkersVisible`, `pointMarkersRadius`',
  'per-bar colours in data items',
  '`priceLineVisible`, `priceLineColor`, `priceLineWidth`, `priceLineStyle`',
  '`crosshairMarkerVisible`',
  '`topLineColor`, `topFillColor1`, `topFillColor2`, `bottomLineColor`, `bottomFillColor1`, `bottomFillColor2`',
];

export const COVERED = inventory.filter((entry, i) => {
  const key = keys[i];
  if (OVERLAID.has(key)) return true;
  if (entry.section === 'Series') return MAIN_SERIES.includes(key);
  return Object.hasOwn(NOT_YET, entry.section) && !NOT_YET[entry.section](key);
});
