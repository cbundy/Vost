import { gridGeometry, type GridInput } from '../geometry/grid';
import type { GlDevice } from '../gl/device';
import { createRenderer, type Renderer } from './renderer';

export const createGridRenderer = (device: GlDevice): Renderer<GridInput> =>
  createRenderer(device, 1, (input: GridInput) => [gridGeometry(input)]);
