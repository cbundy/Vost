/**
 * The adapter's panes over Vela's. The adapter's are the model's, with their price scales and series; Vela's are slots
 * by position, the price pane first, which take the adapter's heights and ranges. Removing a pane therefore moves the
 * ones below it up a slot, and the price pane, which Vela cannot remove, is whichever pane is on top.
 */
import type { IPaneApi, Time } from 'lightweight-charts';
import { DEFAULT_STRETCH_FACTOR, Pane, type ScaleDefaults } from '../webgl/model/panes';
import type { PriceScaleEnv } from '../webgl/model/priceScale';
import type { RendererInternals, VelaPane } from './renderer';
import type { ChartSeries } from './series';

export interface AdapterPane {
  model: Pane<ChartSeries>;
  api: IPaneApi<Time>;
  /** At the pane's bounds, for what the app lays over the pane. */
  element: HTMLElement;
}

export interface PanesContext {
  env: PriceScaleEnv;
  defaults: ScaleDefaults;
  /** The renderer once Vela has mounted it, else null. */
  renderer(): RendererInternals | null;
  /** The chart's element, which the panes' elements go in. */
  root: HTMLElement;
  api(pane: AdapterPane): IPaneApi<Time>;
  /** The heights changed, or the panes did. */
  changed(): void;
}

const slotId = (index: number) => (index === 0 ? 'price' : `adapter-${index}`);

export class Panes {
  readonly list: AdapterPane[] = [];
  /** The height weight each of Vela's slots was last given: another one is a user's drag of a separator. */
  private given: number[] = [];

  constructor(private readonly context: PanesContext) {}

  add(preserveEmptyPane = false): AdapterPane {
    this.takeResize();
    const element = document.createElement('div');
    Object.assign(element.style, { position: 'absolute', left: '0', pointerEvents: 'none' });
    // `model` and `api` are set below: each needs the pane itself.
    const pane = { element } as unknown as AdapterPane;
    const resized = () => {
      this.sync();
      this.context.changed();
    };
    pane.model = new Pane<ChartSeries>(this.context.env, this.context.defaults, resized, preserveEmptyPane);
    pane.api = this.context.api(pane);
    this.list.push(pane);
    this.context.root.appendChild(element);
    this.sync();
    return pane;
  }

  /** The pane at `index`; one past the last makes a new one, as in the library. */
  at(index: number): AdapterPane {
    if (index < 0) throw new Error('Index should be greater or equal to 0');
    return this.list[index] ?? this.add();
  }

  /** Removes a pane, whose series the caller has taken out of it. */
  remove(pane: AdapterPane): void {
    this.takeResize();
    const index = this.list.indexOf(pane);
    this.list.splice(index, 1);
    this.given.splice(index, 1);
    pane.element.remove();
    this.sync();
  }

  /** Removes a pane that has no series, unless it is the last one or asked to stay. */
  dropIfEmpty(pane: AdapterPane): void {
    if (!pane.model.preserveEmptyPane && !pane.model.series.length && this.list.length > 1) this.remove(pane);
  }

  of(series: ChartSeries): AdapterPane {
    const pane = this.list.find((p) => p.model.series.includes(series));
    if (!pane) throw new Error('Series not found');
    return pane;
  }

  /** The Vela pane that shows `pane`. */
  slot(pane: AdapterPane): VelaPane | undefined {
    return this.context.renderer()?.scene.panes.get(slotId(this.list.indexOf(pane)));
  }

  inSlot(slot: VelaPane): AdapterPane | undefined {
    return this.list.find((pane) => this.slot(pane) === slot);
  }

  /** The pane `y` of the chart is in. */
  under(y: number): AdapterPane | undefined {
    return this.list.find((pane) => {
      const bounds = this.slot(pane)?.bounds;
      return bounds && y >= bounds.top && y < bounds.top + bounds.height;
    });
  }

  /** Makes Vela's slots match the panes and their stretch factors. */
  sync(): void {
    const renderer = this.context.renderer();
    if (!renderer) return;
    this.list.forEach((pane, index) => {
      const id = slotId(index);
      const weight = pane.model.getStretchFactor() || DEFAULT_STRETCH_FACTOR;
      this.given[index] = weight;
      if (renderer.scene.panes.has(id)) renderer.setPaneHeightWeight(id, weight);
      else renderer.ensurePane({ id, kind: 'study', order: index, heightWeight: weight });
    });
    this.given.length = this.list.length;
    for (const id of [...renderer.scene.panes.keys()]) {
      if (!this.list.some((_, index) => slotId(index) === id)) renderer.removePane(id);
    }
    this.measure();
  }

  /** Takes the heights Vela has laid out to the scales and the elements. */
  measure(): void {
    const renderer = this.context.renderer();
    if (!renderer) return;
    this.takeResize();
    for (const pane of this.list) {
      const bounds = this.slot(pane)?.bounds;
      if (!bounds) continue;
      if (pane.model.getHeight() !== bounds.height) pane.model.setHeight(bounds.height);
      const box = { top: `${bounds.top}px`, height: `${bounds.height}px`, width: `${renderer.coords.width}px` };
      // Coordinate reads come through here: the element is written only when it moved.
      const { style } = pane.element;
      if (style.top !== box.top || style.height !== box.height || style.width !== box.width) Object.assign(style, box);
    }
  }

  /** A user's drag of a separator changes Vela's weights, which become the panes' stretch factors. */
  private takeResize(): void {
    const resized = this.list.flatMap((pane, index) => {
      const weight = this.slot(pane)?.heightWeight;
      if (weight === undefined || this.given[index] === undefined || weight === this.given[index]) return [];
      this.given[index] = weight;
      return [{ pane, weight }];
    });
    // Both sides of the separator are noted before either is set, which gives Vela the weights again.
    for (const { pane, weight } of resized) pane.model.setStretchFactor(weight);
  }
}
