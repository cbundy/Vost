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
  Chart: (key) => ['`addPane`', '`removePane`', '`panes`', '`paneSize`', '`priceScale(id, paneIndex)`'].includes(key),
  'Chart options': (key) => key.startsWith('`localization.') || key === '`timeScale.tickMarkFormatter`',
  'Time scale': (key) => key === 'Time scale: `applyOptions`',
  'Price scale': () => false,
};

const MAIN_SERIES = ['`setData`', '`update`', '`data`', '`dataByIndex(index, mismatch)`', '`priceToCoordinate`', '`coordinateToPrice`'];

export const COVERED = inventory.filter((entry, i) => {
  const key = keys[i];
  if (OVERLAID.has(key)) return true;
  if (entry.section === 'Series') return MAIN_SERIES.includes(key);
  return Object.hasOwn(NOT_YET, entry.section) && !NOT_YET[entry.section](key);
});
