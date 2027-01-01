/**
 * The panes of a chart of this adapter, in order. alphacharts makes a pane only for a series and drops only trailing
 * empty ones, so the adapter keeps its own list: its nth pane is alphacharts' nth. A pane with no series of the app's is
 * held by a hidden series, and each pane keeps its stretch, which alphacharts keeps by index, as the list changes.
 */
import type { Chart, Series } from '@alphacharts/core';
import type { IPaneApi, Time } from 'lightweight-charts';
import { createPaneElement, placePaneElement } from '../adapter/paneElement';
import type { Area } from '../adapter/paneViews';
import type { ScaleState } from './scales';

/** The price scale of a series that holds an empty pane: no app id can be it. */
const HOLDER_SCALE = 'vost:holder';

export interface Pane {
  /** As last read off alphacharts, which is right while the list does not change: see `Panes.stretch`. */
  stretch: number;
  readonly preserveEmpty: boolean;
  /** The series that keeps alphacharts' pane while no series of the app's is on it. */
  holder: Series<'line'> | null;
  /** The price scales of this pane, which move with it. */
  readonly scales: Map<string, ScaleState>;
  readonly element: HTMLElement;
  /** Where `element` was last put. */
  rect: Area | null;
  api: IPaneApi<Time>;
}

export class Panes {
  readonly list: Pane[] = [];

  constructor(
    private readonly chart: Chart,
    private readonly element: HTMLElement,
    private readonly paneApi: (pane: Pane) => IPaneApi<Time>,
  ) {}

  /** A pane that is not on the list yet. */
  create(preserveEmpty = false): Pane {
    const pane: Pane = {
      stretch: 1,
      preserveEmpty,
      holder: null,
      scales: new Map(),
      element: createPaneElement(this.element),
      rect: null,
      api: undefined as never,
    };
    pane.api = this.paneApi(pane);
    return pane;
  }

  /** What alphacharts has for the pane at `index`, which a dragged separator changes. Not in its public API. */
  private native(index: number): { stretch: number } | undefined {
    return (this.chart as unknown as { panes: { stretch: number }[] }).panes[index];
  }

  stretch(pane: Pane): number {
    return this.native(this.list.indexOf(pane))?.stretch ?? pane.stretch;
  }

  /** alphacharts refuses what is not positive. A pane that is gone only remembers the value. */
  setStretch(pane: Pane, stretch: number): void {
    const index = this.list.indexOf(pane);
    if (index >= 0) this.chart.setPaneStretch(index, stretch);
    pane.stretch = stretch;
  }

  /** Runs a change to the list or to which series are where, after which each pane has the stretch it had. */
  change(op: () => void): void {
    for (const pane of this.list) pane.stretch = this.stretch(pane);
    op();
    this.list.forEach((pane, i) => this.chart.setPaneStretch(i, pane.stretch));
  }

  /** Puts the holder on a listed pane, unless it has one. */
  hold(pane: Pane): void {
    pane.holder ??= this.chart.addSeries('line', {
      pane: this.list.indexOf(pane),
      priceScaleId: HOLDER_SCALE,
      visible: false,
      lastValueVisible: false,
      priceLineVisible: false,
    });
  }

  /** Takes the holder away. alphacharts drops a last pane that is left with no series, so call this once it has one. */
  unhold(pane: Pane): void {
    if (pane.holder) this.chart.removeSeries(pane.holder);
    pane.holder = null;
  }

  /** Takes a pane with no series of the app's off the list. The series of the panes below are then to be moved up. */
  drop(pane: Pane): void {
    this.unhold(pane);
    this.list.splice(this.list.indexOf(pane), 1);
    pane.element.remove();
  }

  place(pane: Pane, rect: Area): void {
    placePaneElement(pane.element, rect, pane.rect);
    pane.rect = rect;
  }

  remove(): void {
    for (const pane of this.list) pane.element.remove();
  }
}
