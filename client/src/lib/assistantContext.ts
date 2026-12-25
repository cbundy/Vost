/** What each assistant message says about the active chart (the `context` of `POST /api/assistant/chat`). */
import { INDICATOR_META, type IndicatorSpec } from './indicatorCompute';
import { pineIndicatorName } from './pine/title';
import type { UnixRange } from './visibleRange';

export interface AssistantContext {
  provider: string;
  symbol: string;
  timeframe: string;
  range?: UnixRange;
  indicators: string[];
}

export function assistantContext(
  chart: {
    providerId: string;
    symbol: string;
    timeframe: string;
    indicators: readonly IndicatorSpec[];
    pineRuns: Record<string, { result?: { declaration: { title?: string } } | null } | undefined>;
  },
  range: UnixRange | undefined,
): AssistantContext {
  return {
    provider: chart.providerId,
    symbol: chart.symbol,
    timeframe: chart.timeframe,
    ...(range ? { range } : {}),
    indicators: chart.indicators.map((spec) =>
      spec.kind === 'pine' ? pineIndicatorName(spec.source ?? '', chart.pineRuns[spec.id]?.result?.declaration.title) : INDICATOR_META[spec.kind].name,
    ),
  };
}
