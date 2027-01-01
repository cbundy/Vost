/** The meshes of each kind of series, back to front, as the WebGL engine works them out (`webgl/seriesViews.ts`). */
import { areaGeometry } from './geometry/area';
import { barGeometry } from './geometry/bars';
import { baselineGeometry } from './geometry/baseline';
import { candleGeometry } from './geometry/candles';
import { histogramGeometry } from './geometry/histogram';
import { lineGeometry } from './geometry/line';
import type { SeriesKind } from './model/types';
import {
  areaLook,
  barLook,
  baselineLook,
  candleLook,
  histogramLook,
  lineLook,
  type SeriesSource,
  type StyledOptions,
  type ViewEnv,
} from './seriesViews';

type Meshes = (source: SeriesSource, options: StyledOptions, env: ViewEnv) => Float32Array[];

/** A custom series has none: its pane view draws it. */
export const SERIES_MESHES: Record<Exclude<SeriesKind, 'Custom'>, Meshes> = {
  Candlestick: (source, o, env) => [candleGeometry(candleLook(source, o, env))],
  Bar: (source, o, env) => [barGeometry(barLook(source, o, env))],
  Line: (source, o, env) => {
    const { line, markers } = lineGeometry(lineLook(source, o, env));
    return [line, markers];
  },
  Area: (source, o, env) => {
    const { fill, line, markers } = areaGeometry(areaLook(source, o, env));
    return [fill, line, markers];
  },
  Baseline: (source, o, env) => {
    const { fill, line, markers } = baselineGeometry(baselineLook(source, o, env));
    return [fill, line, markers];
  },
  Histogram: (source, o, env) => [histogramGeometry(histogramLook(source, o, env))],
};
