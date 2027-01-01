/** A lightweight-charts chart with every entry the overlay gives taken away: calling one throws. */
import type { IChartApi } from 'lightweight-charts';

type Loose = any;

const missing = (name: string) => () => {
  throw new Error(`the stand-in engine has no ${name}`);
};

export function withoutOverlayEntries(chart: IChartApi): IChartApi {
  const done = new WeakSet<object>();
  const strip = (object: Loose, names: readonly string[]) => {
    if (done.has(object)) return object;
    done.add(object);
    for (const name of names) object[name] = missing(name);
    return object;
  };
  const series = (made: Loose) => {
    const pane = made.getPane.bind(made);
    strip(made, ['attachPrimitive', 'detachPrimitive', 'createPriceLine', 'removePriceLine']);
    made.getPane = () => paneOf(pane());
    return made;
  };
  const paneOf = (pane: Loose) => strip(pane, ['attachPrimitive', 'detachPrimitive']);
  const real = chart as Loose;
  const [addSeries, addPane, panes] = ['addSeries', 'addPane', 'panes'].map((name) => real[name].bind(real));
  real.addCustomSeries = missing('addCustomSeries');
  real.addSeries = (...args: unknown[]) => series(addSeries(...args));
  real.addPane = (...args: unknown[]) => paneOf(addPane(...args));
  real.panes = () => panes().map(paneOf);
  return chart;
}
