/**
 * Every price scale but the main one (the right scale of the price pane, which TradeCanvas draws and moves: `scales.ts`)
 * is the WebGL engine's model, which fits, holds and places as lightweight-charts does. This gives it lightweight-charts'
 * `IPriceScaleApi`.
 */
import type { IPriceScaleApi } from 'lightweight-charts';
import type { PriceScale } from '../webgl/model/priceScale';
import { copyOptions } from '../webgl/options';

export interface ModelScaleHost {
  assertAlive(): void;
  /** The scale, with its pane's height on it. */
  scale(): PriceScale;
  /** CSS pixels its axis takes; 0 for a scale with none. */
  width(): number;
  /** Fits and draws again. */
  changed(): void;
}

export function modelScaleApi(host: ModelScaleHost): IPriceScaleApi {
  const scale = () => {
    host.assertAlive();
    return host.scale();
  };
  const applyOptions = (change: object) => {
    scale().applyOptions(change);
    host.changed();
  };
  const api = {
    applyOptions,
    options: () => copyOptions(scale().options()),
    width: () => {
      host.assertAlive();
      return host.width();
    },
    setVisibleRange: (range: { from: number; to: number }) => {
      scale().setVisibleRange(range);
      host.changed();
    },
    getVisibleRange: () => scale().getVisibleRange(),
    setAutoScale: (autoScale: boolean) => applyOptions({ autoScale }),
  };
  return api as unknown as IPriceScaleApi;
}
