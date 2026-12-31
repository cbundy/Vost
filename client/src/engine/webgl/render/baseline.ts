import { baselineGeometry, type BaselineInput } from '../geometry/baseline';
import type { GlDevice } from '../gl/device';
import { createRenderer, type Renderer } from './renderer';

export const createBaselineRenderer = (device: GlDevice): Renderer<BaselineInput> =>
  createRenderer(device, 3, (input: BaselineInput) => {
    const { fill, line, markers } = baselineGeometry(input);
    return [fill, line, markers];
  });
