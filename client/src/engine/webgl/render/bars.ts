import { barGeometry, type BarInput } from '../geometry/bars';
import type { GlDevice } from '../gl/device';
import { createRenderer, type Renderer } from './renderer';

export const createBarRenderer = (device: GlDevice): Renderer<BarInput> =>
  createRenderer(device, 1, (input: BarInput) => [barGeometry(input)]);
