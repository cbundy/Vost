/**
 * The entries of `API.md` the adapter passes the shared checks for. #916 widens this list; how the entries left out are
 * to be built is in `docs/spikes/tradecanvas/README.md`.
 */
import { entryKeys, readApiInventory } from '../../adapter/apiEntries';

const inventory = readApiInventory();
const keys = entryKeys(inventory);

/**
 * Given by the shared overlay, which the checks therefore run the adapter under: TradeCanvas takes no custom series. The
 * `remove` check attaches its primitive through the overlay too.
 */
export const OVERLAID: ReadonlySet<string> = new Set(['`customSeriesDefaultOptions`']);

const NOT_YET: Record<string, (key: string) => boolean> = {
  Module: (key) => key === '`createSeriesMarkers`',
  // The last three need a second series, on a second pane: their checks read `panes`.
  Chart: (key) =>
    [
      '`addCustomSeries(view, options)`',
      '`addPane`',
      '`removePane`',
      '`panes`',
      '`paneSize`',
      '`addSeries(definition, options, paneIndex)`',
      '`removeSeries`',
      '`priceScale(id, paneIndex)`',
    ].includes(key),
  'Chart options': (key) => key === '`localization.timeFormatter`' || key === '`localization.locale`' || key === '`timeScale.tickMarkFormatter`',
  'Time scale': () => false,
  // Each of these checks is of the right scale, the main series' own.
  'Price scale': () => false,
};

const MAIN_SERIES = ['`setData`', '`update`', '`data`', '`dataByIndex(index, mismatch)`', '`priceToCoordinate`', '`coordinateToPrice`'];

export const COVERED = inventory.filter((entry, i) => {
  const key = keys[i];
  // A heading may go on to name a file: "Module (`lib/chartEngine.ts`)".
  const section = entry.section.split(' (')[0];
  if (section === 'Series') return MAIN_SERIES.includes(key);
  return Object.hasOwn(NOT_YET, section) && !NOT_YET[section](key);
});
