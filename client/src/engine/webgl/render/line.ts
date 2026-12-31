import { lineGeometry, type LineInput } from '../geometry/line';
import type { GlDevice } from '../gl/device';
import { createRenderer, type Renderer } from './renderer';

export const createLineRenderer = (device: GlDevice): Renderer<LineInput> =>
  createRenderer(device, 2, (input: LineInput) => {
    const { line, markers } = lineGeometry(input);
    return [line, markers];
  });
