/**
 * The entries of `API.md` the adapter passes the shared checks for. #884 widens this list; how the entries left out are
 * to be built is in `docs/spikes/alphacharts/README.md`.
 */
import { entryKeys, readApiInventory } from '../../adapter/apiEntries';

const inventory = readApiInventory();
const keys = entryKeys(inventory);

/** Left to the shared overlay: the probes of `remove` and `customSeriesDefaultOptions` need them. */
export const OVERLAID: ReadonlySet<string> = new Set(['`addCustomSeries(view, options)`', '`attachPrimitive`']);

const NOT_YET: Record<string, (key: string) => boolean> = {
  Module: (key) => key === '`createSeriesMarkers`',
  Chart: (key) => ['`addPane`', '`removePane`', '`panes`', '`paneSize`'].includes(key),
  'Chart options': (key) => key.startsWith('`localization.') || key === '`timeScale.tickMarkFormatter`',
  'Time scale': () => false,
  // Each of these checks is of the right scale, the series' own.
  'Price scale': () => false,
};

const MAIN_SERIES = [
  '`setData`',
  '`update`',
  '`data`',
  '`dataByIndex(index, mismatch)`',
  '`priceToCoordinate`',
  '`coordinateToPrice`',
];

export const COVERED = inventory.filter((entry, i) => {
  const key = keys[i];
  if (OVERLAID.has(key)) return true;
  if (entry.section === 'Series') return MAIN_SERIES.includes(key);
  return Object.hasOwn(NOT_YET, entry.section) && !NOT_YET[entry.section](key);
});
