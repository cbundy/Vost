import { areaGeometry, type AreaInput } from '../geometry/area';
import type { GlDevice } from '../gl/device';
import { createRenderer, type Renderer } from './renderer';

export const createAreaRenderer = (device: GlDevice): Renderer<AreaInput> =>
  createRenderer(device, 3, (input: AreaInput) => {
    const { fill, line, markers } = areaGeometry(input);
    return [fill, line, markers];
  });
