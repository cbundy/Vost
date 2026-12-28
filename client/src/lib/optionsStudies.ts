/**
 * The options studies: indicators fed by the options snapshot and not by candles. They build no series; the chart draws
 * them with a primitive of its own (components/options).
 */
import type { IndicatorKind, IndicatorSpec } from './indicatorCompute';
import { theme } from './theme';

export type OptionsStudyKind = Extract<IndicatorKind, 'gex-profile' | 'expected-move'>;

/** The values of a study's `expiry` param. */
export const EXPIRY_NEAREST = 0;
export const EXPIRY_ALL = 1;

export interface StudyPlot {
  /** The key of the plot's settings in `style.plots`. */
  key: string;
  title: string;
  /** The colour with no style, from the active theme. */
  color: () => string;
}

export const STUDY_PLOTS = {
  'gex-profile': {
    positive: { key: 'gex-profile_Positive', title: 'Positive', color: () => theme.green },
    negative: { key: 'gex-profile_Negative', title: 'Negative', color: () => theme.red },
    top: { key: 'gex-profile_Top node', title: 'Top node', color: () => theme.amber },
  },
  'expected-move': {
    band: { key: 'expected-move_Band', title: 'Band', color: () => '#3b82f6' },
  },
} satisfies Record<OptionsStudyKind, Record<string, StudyPlot>>;

export const isOptionsStudy = (kind: IndicatorKind): kind is OptionsStudyKind => Object.prototype.hasOwnProperty.call(STUDY_PLOTS, kind);

export type OptionsStudySpec = IndicatorSpec & { kind: OptionsStudyKind };

export const optionsStudies = (specs: readonly IndicatorSpec[]): OptionsStudySpec[] => specs.filter((s): s is OptionsStudySpec => isOptionsStudy(s.kind));
