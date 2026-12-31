import { candleGeometry, type CandleInput } from '../geometry/candles';
import type { GlDevice } from '../gl/device';
import { createRenderer, type Renderer } from './renderer';

export const createCandleRenderer = (device: GlDevice): Renderer<CandleInput> =>
  createRenderer(device, 1, (input: CandleInput) => [candleGeometry(input)]);
