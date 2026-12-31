import { histogramGeometry, type HistogramInput } from '../geometry/histogram';
import type { GlDevice } from '../gl/device';
import { createRenderer, type Renderer } from './renderer';

export const createHistogramRenderer = (device: GlDevice): Renderer<HistogramInput> =>
  createRenderer(device, 1, (input: HistogramInput) => [histogramGeometry(input)]);
