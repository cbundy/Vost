/**
 * The entries of `API.md` the adapter passes the shared checks for. What is left out is the overlay's rows of
 * primitives, price lines and markers (#917); `docs/spikes/tradecanvas/README.md` says how each is to be built.
 */
import { entryKeys, readApiInventory } from '../../adapter/apiEntries';

const inventory = readApiInventory();
const keys = entryKeys(inventory);

/**
 * Given by the shared overlay, which the checks therefore run the adapter under: TradeCanvas takes no custom series. The
 * `remove` check attaches its primitive through the overlay too.
 */
export const OVERLAID: ReadonlySet<string> = new Set([
  '`customSeriesDefaultOptions`',
  '`addCustomSeries(view, options)`',
  'custom series options (`chartType`, `neutralColor`, `footprintOwns`, `tpoHidden`)',
]);

const SERIES_OVERLAY_ROWS = ['`createPriceLine`', '`removePriceLine`', 'price line `applyOptions`', '`attachPrimitive`', '`detachPrimitive`', 'markers `setMarkers`'];

const LEFT_OUT: Record<string, (key: string) => boolean> = {
  Module: (key) => key === '`createSeriesMarkers`',
  Chart: () => false,
  'Chart options': () => false,
  'Time scale': () => false,
  'Price scale': () => false,
  Series: (key) => SERIES_OVERLAY_ROWS.includes(key),
  'Series options': () => false,
  Pane: () => false,
};

export const COVERED = inventory.filter((entry, i) => {
  // A heading may go on to name a file: "Module (`lib/chartEngine.ts`)".
  const section = entry.section.split(' (')[0];
  return Object.hasOwn(LEFT_OUT, section) && !LEFT_OUT[section](keys[i]);
});
