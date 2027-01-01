import { fmtCompact, fmtPrice } from './format';
import type { FootprintHistoryNote } from './tradeHistory';
import { onChartIndicator } from './hideMenu';
import { escapeHtml } from './legend';
import { INDICATOR_META, indicatorTitle, isSubPaneKind, legendParams, type IndicatorSpec } from './indicatorCompute';
import { indicatorDrawn, indicatorShortName } from './indicatorSettings';
import { compactMoney } from './options';
import { isOptionsStudy } from './optionsStudies';
import { pineIndicatorName } from './pine/title';
import type { PineRunState } from '../state/chart';

/** A legend value as shown: `-` for na, the compact form for volumes. */
export function legendValueText(value: number | null | undefined, compact = false, precision?: number): string {
  if (value == null || !Number.isFinite(value)) return '-';
  if (precision !== undefined) return value.toLocaleString('en-US', { minimumFractionDigits: precision, maximumFractionDigits: precision });
  return compact ? fmtCompact(value) : fmtPrice(value);
}

export interface PaneLegendEntry {
  /** The plot's title; empty lists the value alone. */
  title: string;
  color: string;
  /** The plot's value at the shown bar, null where it is na. */
  value: number | null;
}

export interface PaneLegendModel {
  name: string;
  /** Parameter or input values, shown after the name. */
  params: string[];
  entries: PaneLegendEntry[];
  /** Decimals of every value; absent = the default format. */
  precision?: number;
  /** Show indicator name in legend is off. */
  nameHidden?: boolean;
  /** The values are USD, shown in compact money unless `precision` asks for decimals. */
  money?: boolean;
  /** Why the pane draws nothing, after the values. */
  note?: string | null;
}

/** Markup for the legend of one indicator sub pane: its name and parameters, then each plot's value in its colour. */
export function paneLegendHtml(m: PaneLegendModel): string {
  const params = m.params.length > 0 ? ` <span class="pane-legend-params">${escapeHtml(m.params.join(' '))}</span>` : '';
  const entries = m.entries
    .map((e) => {
      const title = e.title ? `<span class="pane-legend-plot">${escapeHtml(e.title)}</span> ` : '';
      const value = m.money && m.precision === undefined ? compactMoney(e.value) : legendValueText(e.value, false, m.precision);
      return `<span class="pane-legend-entry" style="color:${escapeHtml(e.color)}">${title}<b>${escapeHtml(value)}</b></span>`;
    })
    .join(' ');
  const title = m.nameHidden ? '' : `<span class="pane-legend-title">${escapeHtml(m.name)}</span>`;
  const note = m.note ? ` <span class="pane-legend-note">${escapeHtml(m.note)}</span>` : '';
  return `${title}${params} ${entries}${note}`;
}

/** One indicator's row in the price pane's legend. Its plots and values are filled in from the series now built. */
export interface LegendRow {
  id: string;
  kind: 'builtin' | 'pine';
  name: string;
  /** Parameter or input values, shown after the name. */
  params: string[];
  /** Show indicator name in legend is off. */
  nameHidden?: boolean;
  /** Turned off with the eye: the row is dimmed and shows no values. */
  hidden: boolean;
  /** Not drawn while the rail hides the onchart indicators: the row is dimmed like a hidden one, its eye keeps its own state. */
  concealed?: boolean;
  /** A Pine script with no result (running, or its run failed): the name only. */
  pending: boolean;
  /** Why a shown study draws nothing. */
  note?: string;
  /** The note is a status, drawn as a chip. */
  chip?: boolean;
  /** A button after the note. */
  action?: { label: string; onClick: () => void };
  /** The row is the chart type's, not an indicator's: it has no indicator buttons. */
  chartType?: boolean;
  /** A chart type row with its own settings dialog: it has a gear. */
  settings?: boolean;
  /** The chip opens a popover about the wait, with these. */
  wait?: FootprintWait;
  /** The same popover's account of the history. */
  history?: FootprintHistoryNote;
}

/** What the Volume Footprint is waiting for, and what can be done about it. */
export interface FootprintWait {
  /** Whole seconds waited. */
  elapsed: number;
  /** What the feed says stands in the way, when it says. */
  detail?: string;
  retry: () => void;
  switchToCandle: () => void;
}

/** A Pine script's input values, in declaration order, as its legend shows them. */
export function pineInputParams(spec: Pick<IndicatorSpec, 'inputs' | 'style'>, run: PineRunState | undefined): string[] {
  if (!run?.result || spec.style?.inputsInStatusLine === false) return [];
  return run.result.inputs.flatMap((inp) => {
    const v = spec.inputs?.[inp.name] ?? inp.defval;
    return v == null ? [] : [String(v)];
  });
}

/** A built-in indicator's parameter values as its legend shows them: none when its inputs are off in the status line. */
export function builtinParams(spec: IndicatorSpec): string[] {
  return spec.style?.inputsInStatusLine === false ? [] : legendParams(spec.kind, spec.params);
}

/**
 * The rows of the price pane's legend, in list order: overlays, Volume and Pine scripts that draw there, and every
 * hidden indicator (a hidden sub-pane or Pine indicator has no pane of its own, so its dimmed row is listed here).
 * An indicator turned off for the timeframe's kind has no row. While the onchart indicators are hidden, theirs are
 * dimmed (see `onChartIndicator`).
 */
export function priceLegendRows(
  indicators: readonly IndicatorSpec[],
  timeframe: string | null | undefined,
  pineRuns: Record<string, PineRunState>,
  /** Why the chart's options studies have nothing to draw, or null. */
  optionsNote: string | null = null,
  /** The order book heatmap's status and its retry, or null. */
  heatmap: { note: string | null; retry?: () => void } | null = null,
  /** What one options study has to say about its own figures, by id; `optionsNote` wins. */
  studyNotes: Readonly<Record<string, string>> = {},
  /** The chart type's row while it is Volume Footprint: its status and what the wait offers, or null. */
  footprint: { note: string | null; wait?: FootprintWait; history?: FootprintHistoryNote } | null = null,
  /** The chart type's row while it is Time Price Opportunity, or null. */
  tpo: { note: string | null } | null = null,
  /** The rail hides the onchart indicators. */
  onChartHidden = false,
): LegendRow[] {
  const rows: LegendRow[] = [];
  for (const spec of indicators) {
    if (!indicatorDrawn({ ...spec, visible: true }, timeframe)) continue; // off for this kind: no row, hidden or not
    const hidden = !spec.visible;
    const concealed = onChartHidden && onChartIndicator(spec, pineRuns[spec.id]);
    const drawnRow = !hidden && !concealed;
    const named = { ...(spec.style?.nameInLegend === false && { nameHidden: true }), ...(concealed && { concealed }) };
    if (spec.kind === 'pine') {
      const run = pineRuns[spec.id];
      const plots = run?.result?.plots ?? [];
      // A script whose plots are all in its own pane is listed in that pane's legend, not here.
      if (!hidden && plots.length > 0 && plots.every((p) => p.pane === 'separate')) continue;
      rows.push({
        id: spec.id,
        kind: 'pine',
        name: pineIndicatorName(spec.source ?? '', run?.result?.declaration.title),
        params: pineInputParams(spec, run),
        hidden,
        pending: !run?.result,
        ...named,
      });
      continue;
    }
    if (isSubPaneKind(spec.kind)) {
      // A shown RSI, MACD, Exposure History or Net Flow has its own pane and legend there; only a hidden one is listed here.
      if (!hidden) continue;
      rows.push({
        id: spec.id,
        kind: 'builtin',
        name: INDICATOR_META[spec.kind].name,
        params: builtinParams(spec),
        hidden,
        pending: false,
        ...named,
      });
      continue;
    }
    // With the inputs off the row is named without them ("EMA", not "EMA 20").
    const name = spec.style?.inputsInStatusLine === false ? indicatorShortName(spec.kind, '') : indicatorTitle(spec);
    const note = drawnRow && isOptionsStudy(spec.kind) ? (optionsNote ?? studyNotes[spec.id]) : undefined;
    const status = drawnRow && spec.kind === 'order-book-heatmap' && heatmap?.note ? heatmap : null;
    rows.push({
      id: spec.id,
      kind: 'builtin',
      name,
      params: [],
      hidden,
      pending: false,
      ...named,
      ...(note && { note }),
      ...(status && { note: status.note!, chip: true }),
      ...(status?.retry && { action: { label: 'Retry', onClick: status.retry } }),
    });
  }
  if (footprint) {
    const { wait, history } = footprint;
    // What is waited for comes first; once live trades arrive the chip says where the history stands.
    const note = footprint.note ?? history?.chip;
    rows.push({
      id: 'volume-footprint',
      kind: 'builtin',
      name: 'Volume Footprint',
      params: [],
      hidden: false,
      pending: false,
      chartType: true,
      settings: true,
      ...(note && { note, chip: true }),
      ...(note && wait && { wait }),
      ...(note && history && { history }),
    });
  }
  if (tpo) {
    rows.push({ id: 'tpo', kind: 'builtin', name: 'Time Price Opportunity', params: [], hidden: false, pending: false, chartType: true, settings: true, ...(tpo.note && { note: tpo.note, chip: true }) });
  }
  return rows;
}

