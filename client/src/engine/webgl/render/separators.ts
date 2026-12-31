import { separatorGeometry, type SeparatorInput } from '../geometry/separators';
import type { GlDevice } from '../gl/device';
import { createRenderer, type Renderer } from './renderer';

export const createSeparatorRenderer = (device: GlDevice): Renderer<SeparatorInput> =>
  createRenderer(device, 1, (input: SeparatorInput) => [separatorGeometry(input)]);
