/** `IPaneApi` over one pane of the model. */
import type { IPaneApi, Time } from 'lightweight-charts';
import type { ChartContext } from './context';
import { customDefinition, type CustomPaneView } from './customSeries';
import type { Series } from './model/chartModel';
import type { Pane } from './model/panes';
import { guarded, notImplemented } from './notImplemented';
import { createPriceScaleApi } from './priceScaleApi';

export function createPaneApi(context: ChartContext, pane: Pane<Series>): IPaneApi<Time> {
  const index = () => context.model.panes().indexOf(pane);

  const api: IPaneApi<Time> = {
    getHeight() {
      context.ensureLayout();
      return pane.getHeight();
    },
    getStretchFactor: () => pane.getStretchFactor(),
    setStretchFactor: (factor) => context.change(() => pane.setStretchFactor(factor)),
    paneIndex: index,
    getSeries: () => pane.series.map((series) => context.seriesApi(series)),
    getHTMLElement() {
      if (index() < 0) return null;
      context.ensureLayout();
      return context.dom.paneElement(pane);
    },
    priceScale(id) {
      if (!pane.priceScale(id)) throw new Error(`No price scale ${id} in pane ${index()}`);
      return createPriceScaleApi(context, id, index());
    },
    preserveEmptyPane: () => pane.preserveEmptyPane,
    addSeries: ((definition: unknown, options?: object) =>
      context.addSeries(definition, options, index())) as IPaneApi<Time>['addSeries'],
    addCustomSeries: ((view: CustomPaneView, options?: object) =>
      context.addSeries(customDefinition(view), options, index())) as unknown as IPaneApi<Time>['addCustomSeries'],
    attachPrimitive(primitive) {
      if (index() < 0) throw new Error('Pane not found');
      context.primitives.attach(api, primitive);
      context.requestUpdate();
    },
    detachPrimitive(primitive) {
      if (context.primitives.detach(api, primitive)) context.requestUpdate();
    },
    setHeight: notImplemented('pane.setHeight', 'not used by the app'),
    moveTo: notImplemented('pane.moveTo', 'not used by the app'),
    setPreserveEmptyPane: notImplemented('pane.setPreserveEmptyPane', 'not used by the app'),
  };
  return guarded(api, context.assertAlive);
}
