import { useMemo, useState, type ReactNode } from 'react';
import type { IndicatorSpec } from '../lib/indicatorCompute';
import { isPaintedStudy } from '../lib/paintedStudies';
import { useAppearance } from '../lib/theme';
import { buildPineChart } from '../lib/pine/chartSeries';
import {
  PLOT_TYPES,
  plotRowsBuiltin,
  plotRowsPine,
  resolveRow,
  withPlotStyle,
  withStyleOptions,
  type IndicatorStyle,
  type PlotStyle,
  type PlotType,
} from '../lib/plotStyle';
import { allPriceLines, commonWidth, lineRows, priceLineRows, resetLine, withPriceLines, withWidth, type LineWidthChoice } from '../lib/plotStyleOptions';
import type { PineRunState } from '../state/chart';
import type { SettingId } from '../lib/settingHelp';
import { SettingHelpButton } from './HelpPopover';
import { NumField } from './NumField';
import { PlotStylePopover } from './PlotStylePopover';

const TYPE_LABEL = Object.fromEntries(PLOT_TYPES.map((t) => [t.value, t.label])) as Record<PlotType, string>;

/** A labelled row of the dialog with its help button. */
function Row({ label, help, children }: { label: string; help: SettingId; children: ReactNode }) {
  return (
    <div className="ds-row">
      <span className="ds-label">
        {label}
        <SettingHelpButton id={help} />
      </span>
      {children}
    </div>
  );
}

function Switch({ label, checked, disabled, onChange }: { label: string; checked: boolean; disabled?: boolean; onChange: (on: boolean) => void }) {
  return <button type="button" role="switch" className="switch" aria-checked={checked} aria-label={label} disabled={disabled} onClick={() => onChange(!checked)} />;
}

/** The Style tab: the Line section, one row per plot, then the plot settings, price marker, output and input values sections; `match` is the settings search. Every edit goes out whole through `onStyle`. */
export function IndicatorStyleTab({
  spec,
  run,
  match,
  onStyle,
}: {
  spec: IndicatorSpec;
  run: PineRunState | undefined;
  match: (label: string) => boolean;
  onStyle: (next: IndicatorStyle | undefined) => void;
}) {
  const style = spec.style;
  const [open, setOpen] = useState<{ key: string; what: 'color' | 'type' } | null>(null);
  const appearance = useAppearance(); // an options study's default colours are the theme's
  const result = run?.result;
  const candles = run?.candles;
  const rows = useMemo(
    () => (spec.kind === 'pine' ? (result && candles ? plotRowsPine(buildPineChart(result, candles, spec.color).series) : []) : plotRowsBuiltin(spec)),
    // The plots of a built-in indicator follow its kind and params; a Pine script's follow its run.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [spec.kind, JSON.stringify(spec.params), spec.color, result, candles, appearance],
  );
  const setPlot = (key: string, patch: Partial<PlotStyle>) => onStyle(withPlotStyle(style, key, patch));
  const setOpt = (patch: Partial<Omit<IndicatorStyle, 'plots'>>) => onStyle(withStyleOptions(style, patch));
  const toggle = (what: 'color' | 'type', key: string) => setOpen((o) => (o && o.key === key && o.what === what ? null : { key, what }));

  const shown = rows.filter((row) => match(row.title));
  // A study the chart paints itself has no values and no series, so none of these settings would do anything.
  const series = !isPaintedStudy(spec.kind);
  const line = { width: series && match('Width'), smoothing: series && match('Smoothing effect') };
  const plot = {
    hideWeekends: series && match('Hide weekends'),
    // A painted study has a legend row too.
    nameInLegend: match('Show indicator name in legend'),
    values: series && match('Show indicator values in legend'),
  };
  const marker = { axisLabel: series && match('Axis label'), nameLabel: series && match('Name label'), priceLine: series && match('Price line') };
  const precision = series && match('Precision');
  const input = series && match('Inputs in status line');
  const any = (section: Record<string, boolean>) => Object.values(section).some(Boolean);
  const hasLines = lineRows(rows, style).length > 0;
  const axisLabel = style?.labelsOnScale ?? spec.kind !== 'volume';
  const nothing = shown.length === 0 && !any(line) && !any(plot) && !any(marker) && !precision && !input;

  return (
    <>
      {nothing && <p className="muted-2 ds-hint">No settings on this tab match the search.</p>}
      {any(line) && (
        <div className="ind-section-head">
          <h3 className="ds-section">Line</h3>
          <button type="button" className="ind-section-reset" aria-label="Reset Line" onClick={() => onStyle(resetLine(style))}>
            Reset
          </button>
        </div>
      )}
      {line.width && (
        <Row label="Width" help="style.width">
          <NumField
            label="Width"
            value={commonWidth(rows, style)}
            min={1}
            max={4}
            step={1}
            disabled={!hasLines}
            refusal="Enter a whole number from 1 to 4."
            onCommit={(n) => {
              if (!Number.isInteger(n)) return false;
              onStyle(withWidth(style, rows, n as LineWidthChoice));
            }}
          />
        </Row>
      )}
      {line.smoothing && (
        <Row label="Smoothing effect" help="style.smoothing">
          <span className="ind-segments" role="radiogroup" aria-label="Smoothing effect">
            {([['Smooth', 'smooth'], ['Raw', undefined]] as const).map(([text, value]) => (
              <button key={text} type="button" role="radio" className="ind-segment" aria-checked={style?.smoothing === value} disabled={!hasLines} onClick={() => setOpt({ smoothing: value })}>
                {text}
              </button>
            ))}
          </span>
        </Row>
      )}
      {spec.kind === 'pine' && !result && <p className="muted-2 ds-hint">The plots appear after the script runs.</p>}
      {spec.kind === 'pine' && result && rows.length === 0 && <p className="muted-2 ds-hint">This script has no plots to style.</p>}
      {shown.length > 0 && <h3 className="ds-section">Plots</h3>}
      {shown.map((row) => {
        const r = resolveRow(row, style?.plots?.[row.key]);
        return (
          <div className="ds-row ind-plot" key={row.key} data-plot={row.key}>
            <span className="ind-plot-label">
              <label className="ind-plot-name">
                <input type="checkbox" checked={r.visible} aria-label={row.title} onChange={(e) => setPlot(row.key, { visible: e.target.checked ? undefined : false })} />
                <span>{row.title}</span>
              </label>
              <SettingHelpButton id="style.plot" />
            </span>
            <span className="ds-control ind-plot-controls">
              {row.followsDirection ? (
                <span className="ind-follows">Line color follows color by direction</span>
              ) : (
                <button type="button" className="ind-color" aria-label={`${row.title} colour`} aria-expanded={open?.key === row.key && open.what === 'color'} onClick={() => toggle('color', row.key)}>
                  <span className="dt-chip" style={{ background: r.color }} />
                </button>
              )}
              {!row.hline && !row.paintOnly && (
                <button type="button" className="ind-type" aria-label={`${row.title} plot type`} aria-haspopup="listbox" aria-expanded={open?.key === row.key && open.what === 'type'} onClick={() => toggle('type', row.key)}>
                  {TYPE_LABEL[r.type]} ▾
                </button>
              )}
              {!row.hline && !row.paintOnly && (
                <span className="ind-priceline">
                  <label className="ind-switch">
                    <input type="checkbox" checked={r.priceLine} aria-label={`${row.title} price line`} onChange={(e) => setPlot(row.key, { priceLine: e.target.checked ? true : undefined })} />
                    Price line
                  </label>
                  <SettingHelpButton id="style.priceLine" />
                </span>
              )}
            </span>
            {open?.key === row.key && open.what === 'color' && !row.followsDirection && (
              <PlotStylePopover
                title={row.title}
                color={r.color}
                opacity={r.opacity}
                type={r.type}
                hline={row.hline}
                paintOnly={row.paintOnly}
                width={r.width}
                lineStyle={r.lineStyle}
                onChange={(patch) => setPlot(row.key, patch)}
              />
            )}
            {open?.key === row.key && open.what === 'type' && (
              <div className="ind-pop dt-list" role="listbox" aria-label={`${row.title} plot type`}>
                {PLOT_TYPES.map((t) => (
                  <button
                    key={t.value}
                    type="button"
                    role="option"
                    aria-selected={r.type === t.value}
                    onClick={() => {
                      setPlot(row.key, { plotType: t.value });
                      setOpen(null);
                    }}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        );
      })}
      {any(plot) && <h3 className="ds-section">Plot settings</h3>}
      {plot.hideWeekends && (
        <Row label="Hide weekends" help="style.hideWeekends">
          <Switch label="Hide weekends" checked={style?.hideWeekends === true} onChange={(on) => setOpt({ hideWeekends: on ? true : undefined })} />
        </Row>
      )}
      {plot.nameInLegend && (
        <Row label="Show indicator name in legend" help="style.nameInLegend">
          <Switch label="Show indicator name in legend" checked={style?.nameInLegend !== false} onChange={(on) => setOpt({ nameInLegend: on ? undefined : false })} />
        </Row>
      )}
      {plot.values && (
        <Row label="Show indicator values in legend" help="style.valuesInStatusLine">
          <Switch label="Show indicator values in legend" checked={style?.valuesInStatusLine !== false} onChange={(on) => setOpt({ valuesInStatusLine: on ? undefined : false })} />
        </Row>
      )}
      {any(marker) && <h3 className="ds-section">Price marker</h3>}
      {marker.axisLabel && (
        <Row label="Axis label" help="style.labelsOnScale">
          <Switch label="Axis label" checked={axisLabel} onChange={(on) => setOpt({ labelsOnScale: on })} />
        </Row>
      )}
      {marker.nameLabel && (
        <Row label="Name label" help="style.nameLabel">
          <Switch label="Name label" checked={style?.nameLabel === true} disabled={!axisLabel} onChange={(on) => setOpt({ nameLabel: on ? true : undefined })} />
        </Row>
      )}
      {marker.priceLine && (
        <Row label="Price line" help="style.priceLines">
          <Switch label="Price line" checked={allPriceLines(rows, style)} disabled={priceLineRows(rows).length === 0} onChange={(on) => onStyle(withPriceLines(style, rows, on))} />
        </Row>
      )}
      {precision && <h3 className="ds-section">Output values</h3>}
      {precision && (
        <Row label="Precision" help="style.precision">
          <select aria-label="Precision" value={style?.precision === undefined ? 'default' : String(style.precision)} onChange={(e) => setOpt({ precision: e.target.value === 'default' ? undefined : Number(e.target.value) })}>
            <option value="default">Default</option>
            {Array.from({ length: 9 }, (_, i) => (
              <option key={i} value={i}>
                {i}
              </option>
            ))}
          </select>
        </Row>
      )}
      {input && (
        <>
          <h3 className="ds-section">Input values</h3>
          <div className="ds-row">
            <span className="ds-label">
              Inputs in status line
              <SettingHelpButton id="style.inputsInStatusLine" />
            </span>
            <input type="checkbox" aria-label="Inputs in status line" checked={style?.inputsInStatusLine !== false} onChange={(e) => setOpt({ inputsInStatusLine: e.target.checked ? undefined : false })} />
          </div>
        </>
      )}
    </>
  );
}
