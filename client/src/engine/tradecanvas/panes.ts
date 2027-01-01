/**
 * The adapter's panes over TradeCanvas's. The first is the price pane; each further one is a TradeCanvas indicator pane,
 * which exists only with an indicator on it, so every pane has one that draws nothing (`holder`) and its series join it.
 * The adapter sizes the indicator panes by the stretch factors, and the price pane takes what they leave.
 */
import type { IPaneApi, Time } from 'lightweight-charts';
import { createPaneElement, placePaneElement } from '../adapter/paneElement';
import type { Area } from '../adapter/paneViews';
import { Pane, type ScaleDefaults } from '../webgl/model/panes';
import type { PriceScaleEnv } from '../webgl/model/priceScale';
import type { Internals } from './internals';
import type { AdapterSeries } from './series';

/** TradeCanvas's name header over each indicator pane, which it writes nothing in (`setPaneTitlesVisible`). */
export const HEADER_HEIGHT = 20;

export interface AdapterPane {
  model: Pane<AdapterSeries>;
  api: IPaneApi<Time>;
  /** The TradeCanvas indicator that holds the pane; null for the price pane. */
  holder: string | null;
  /** Laid over the pane's body, once it was asked for. */
  element: HTMLElement | null;
  placed: Area | null;
}

export interface PanesContext {
  env: PriceScaleEnv;
  defaults: ScaleDefaults;
  inner: Internals;
  /** The chart's element, which the panes' elements go in. */
  root: HTMLElement;
  /** The price pane's plot. */
  plot(): Area;
  api(pane: AdapterPane): IPaneApi<Time>;
  /** A stretch factor changed. */
  resized(): void;
}

export class Panes {
  readonly list: AdapterPane[] = [];
  private timeAxis = 0;

  constructor(private readonly context: PanesContext) {}

  add(preserveEmpty = false): AdapterPane {
    const pane = { holder: null, element: null, placed: null } as unknown as AdapterPane;
    pane.model = new Pane<AdapterSeries>(this.context.env, this.context.defaults, () => this.context.resized(), preserveEmpty);
    pane.api = this.context.api(pane);
    this.list.push(pane);
    return pane;
  }

  /** The pane at `index`; one past the last makes a new one, as in the library. */
  at(index: number): AdapterPane {
    if (index < 0) throw new Error('Index should be greater or equal to 0');
    return this.list[index] ?? this.add();
  }

  remove(pane: AdapterPane): void {
    this.list.splice(this.list.indexOf(pane), 1);
    pane.element?.remove();
  }

  /** Removes a pane that has no series, unless it is the last one or asked to stay. */
  dropIfEmpty(pane: AdapterPane): void {
    if (!pane.model.preserveEmptyPane && !pane.model.series.length && this.list.length > 1) this.remove(pane);
  }

  of(series: AdapterSeries): AdapterPane {
    const pane = this.list.find((p) => p.model.series.includes(series));
    if (!pane) throw new Error('the series is not on this chart');
    return pane;
  }

  /** The pane's plot, under its header, in the chart's CSS pixels. */
  body(pane: AdapterPane): Area {
    const plot = this.context.plot();
    if (!pane.holder) return plot;
    const found = this.context.inner.panes.resolved().panels.find((panel) => panel.config.id === pane.holder);
    if (!found) return { ...plot, height: 0 };
    const { x, y, width, height } = found.rect;
    return { x, y: y + HEADER_HEIGHT, width, height: Math.max(0, height - HEADER_HEIGHT) };
  }

  /** Gives the model's scales the heights they fit to, and moves the elements. */
  measure(): void {
    for (const pane of this.list) {
      const rect = this.body(pane);
      if (pane.model.getHeight() !== rect.height) pane.model.setHeight(rect.height);
      if (!pane.element) continue;
      placePaneElement(pane.element, rect, pane.placed);
      pane.placed = rect;
    }
  }

  element(pane: AdapterPane): HTMLElement {
    if (!pane.element) {
      pane.element = createPaneElement(this.context.root);
      pane.placed = null;
      this.measure();
    }
    return pane.element;
  }

  /** Sizes TradeCanvas's panes so that the bodies stand in the ratio of the stretch factors. */
  size(): void {
    const { layoutManager } = this.context.inner;
    const panels = layoutManager.getPanels();
    const resolved = layoutManager.resolve();
    const { y, height } = resolved.mainChartRect;
    const total = layoutManager.containerHeight;
    if (height > 0) this.timeAxis = total - y - height - resolved.panels.reduce((sum, panel) => sum + panel.rect.height, 0);
    if (!panels.length) return;
    const bodies = Math.max(0, total - this.timeAxis - HEADER_HEIGHT * panels.length);
    const stretch = this.list.reduce((sum, pane) => sum + pane.model.getStretchFactor(), 0);
    for (const pane of this.list) {
      const panel = panels.find((p) => p.id === pane.holder);
      if (panel) panel.size = HEADER_HEIGHT + (stretch ? (bodies * pane.model.getStretchFactor()) / stretch : 0);
    }
    this.context.inner.panes.invalidate();
  }

  /**
   * The user's drag of the divider above a pane to a `size`, header included: the pane and the price pane, which
   * TradeCanvas takes the room from, share their two stretch factors anew.
   */
  drag(holder: string, size: number): void {
    const pane = this.list.find((p) => p.holder === holder);
    if (!pane) return;
    const [top, bottom] = [this.body(this.list[0]).height, this.body(pane).height];
    const stretch = this.list[0].model.getStretchFactor() + pane.model.getStretchFactor();
    const least = 30;
    if (!(top + bottom > 2 * least)) return;
    const next = Math.min(Math.max(size - HEADER_HEIGHT, least), top + bottom - least);
    const share = (stretch * next) / (top + bottom);
    this.list[0].model.setStretchFactor(stretch - share);
    pane.model.setStretchFactor(share);
  }
}
