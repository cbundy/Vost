/** What the painter and the overlay ask of this chart's panes and series: `adapter/paneViews.ts` over its model. */
import type { PriceLineOptions } from 'lightweight-charts';
import type { PaneScene } from '../../adapter/paneViews';
import type { CustomSeries } from '../customSeries';
import type { Series } from '../model/chartModel';
import type { Pane } from '../model/panes';

export interface Scene extends PaneScene<Series, Pane<Series>> {
  /** The pane view's side of a custom series. */
  custom(series: Series): CustomSeries | undefined;
  /** The options of the price lines the app put on a series, in the order made. */
  priceLines(series: Series): readonly PriceLineOptions[];
}
