import { priceLineGeometry, type PriceLineInput } from '../geometry/priceLines';
import type { GlDevice } from '../gl/device';
import { createRenderer, type Renderer } from './renderer';

export const createPriceLineRenderer = (device: GlDevice): Renderer<PriceLineInput> =>
  createRenderer(device, 1, (input: PriceLineInput) => [priceLineGeometry(input)]);
