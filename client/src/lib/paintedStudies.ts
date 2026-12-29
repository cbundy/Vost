/**
 * The studies the chart draws with a primitive of its own instead of series: the options studies and the order book
 * heatmap. Their Style tab rows set paint only (colour, opacity, visibility).
 */
import type { IndicatorKind } from './indicatorCompute';
import { STUDY_PLOTS, type OptionsStudyKind, type StudyPlot } from './optionsStudies';

export const HEATMAP_PLOT: StudyPlot = { key: 'order-book-heatmap_Heat', title: 'Heat', color: () => '#f59e0b' };

export type PaintedStudyKind = OptionsStudyKind | 'order-book-heatmap';

const PAINTED_PLOTS: Record<PaintedStudyKind, Record<string, StudyPlot>> = { ...STUDY_PLOTS, 'order-book-heatmap': { heat: HEATMAP_PLOT } };

export const isPaintedStudy = (kind: IndicatorKind): kind is PaintedStudyKind => Object.prototype.hasOwnProperty.call(PAINTED_PLOTS, kind);

export const paintedPlots = (kind: PaintedStudyKind): StudyPlot[] => Object.values(PAINTED_PLOTS[kind]);
