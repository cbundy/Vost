import { useEffect, useState } from 'react';
import { getTool } from './chart/tools';
import type { DrawingActions } from './chart/useDrawingActions';
import { CommitInput, CommitNumber, FieldRow } from './DrawingSettingFields';
import { ArrowLeftIcon, EyeIcon, EyeOffIcon, LocateIcon, TrashIcon } from './DrawingIcons';
import { drawingLabel } from './drawingObject';
import { LINE_STYLES, cleanLevels, colorHex, lineDash, resolveStyle, showOnPreset, timeframeKind, validateValue, type SettingField } from '../lib/drawingStyle';
import { anchorCountText, anchorRows, groupStyleFields, showOnState, type StrokeFields } from '../lib/objectProperties';
import { fmtPrice } from '../lib/format';
import type { Drawing } from '../lib/drawings';
import { useChart } from '../state/chartContext';
import { useStore } from '../state/store';

type Write = (partial: Record<string, unknown>) => void;

/** The colour as `RRGGBB` text beside its swatch. Text that is not a colour stays in the field, flagged. */
function HexInput({ label, hex, onCommit }: { label: string; hex: string; onCommit(hex: string): void }) {
  const [bad, setBad] = useState(false);
  useEffect(() => setBad(false), [hex]);
  return (
    <span className="ds-num object-hex">
      <span className="object-hex-box">
        <CommitInput type="color" value={hex} aria-label={`${label} swatch`} onCommit={onCommit} />
        <CommitInput
          type="text"
          value={hex.slice(1).toUpperCase()}
          aria-label={label}
          aria-invalid={bad}
          maxLength={7}
          spellCheck={false}
          onDraft={() => setBad(false)}
          onCommit={(raw) => {
            const m = /^#?([0-9a-f]{6})$/i.exec(raw.trim());
            if (!m) return setBad(true);
            onCommit(`#${m[1].toLowerCase()}`);
          }}
        />
      </span>
      {bad && (
        <span className="ds-error" role="alert">
          Enter a colour such as 3B82F6.
        </span>
      )}
    </span>
  );
}

/** The stroke's colour, opacity, line style and width. A field that is not the plain one of its kind keeps its own label. */
function Stroke({ stroke, values, write }: { stroke: StrokeFields; values: Record<string, unknown>; write: Write }) {
  const { color, opacity, lineStyle, width } = stroke;
  const label = (f: SettingField, key: string, plain: string) => (f.key === key ? plain : f.label);
  const set = (f: SettingField, v: unknown) => {
    if (v !== values[f.key]) write({ [f.key]: v });
  };
  return (
    <div className="object-props-section" role="group" aria-label="Stroke">
      <h3 className="object-group">Stroke</h3>
      {(color || opacity) && (
        <div className="ds-row">
          <span className="ds-label">{color ? label(color, 'color', 'Colour') : 'Opacity'}</span>
          <span className="ds-control">
            {color && (
              <HexInput
                label={label(color, 'color', 'Colour')}
                hex={colorHex(values[color.key]) ?? '#3b82f6'}
                onCommit={(hex) => {
                  if (hex !== colorHex(values[color.key])) write({ [color.key]: hex });
                }}
              />
            )}
            {opacity && (
              <span className="object-unit">
                <CommitNumber label="Opacity" value={Math.round((values[opacity.key] as number) * 100)} min={Math.round((opacity.min ?? 0) * 100)} max={Math.round((opacity.max ?? 1) * 100)} step={5} onCommit={(n) => set(opacity, n / 100)} />%
              </span>
            )}
          </span>
        </div>
      )}
      {lineStyle && (
        <div className="ds-row">
          <span className="ds-label">{label(lineStyle, 'lineStyle', 'Style')}</span>
          <span className="object-segmented" role="group" aria-label={label(lineStyle, 'lineStyle', 'Style')}>
            {LINE_STYLES.map((s) => {
              const name = s[0].toUpperCase() + s.slice(1);
              return (
                <button key={s} type="button" aria-label={name} title={name} aria-pressed={values[lineStyle.key] === s} onClick={() => set(lineStyle, s)}>
                  <svg width="28" height="8" viewBox="0 0 28 8" aria-hidden="true">
                    <line x1="1" y1="4" x2="27" y2="4" stroke="currentColor" strokeWidth="2" strokeDasharray={lineDash(s).join(' ')} />
                  </svg>
                </button>
              );
            })}
          </span>
        </div>
      )}
      {width && (
        <div className="ds-row">
          <span className="ds-label">{label(width, 'width', 'Width')}</span>
          <span className="ds-control">
            <span className="object-unit">
              <CommitNumber label={label(width, 'width', 'Width')} value={values[width.key] as number} min={width.min} max={width.max} step={width.step} onCommit={(n) => set(width, n)} />
              px
            </span>
          </span>
        </div>
      )}
    </div>
  );
}

/** Which timeframe kinds show the drawing. */
function ShowOn({ values, write }: { values: Record<string, unknown>; write: Write }) {
  const timeframe = useChart((s) => s.timeframe);
  const kind = timeframeKind(timeframe);
  const state = showOnState(values, kind);
  const preset = (id: Parameters<typeof showOnPreset>[1]) => {
    const next = showOnPreset(kind, id);
    if (next && Object.entries(next).some(([key, on]) => (values[key] !== false) !== on)) write(next);
  };
  return (
    <div className="object-props-section" role="group" aria-label="Show on">
      <h3 className="object-group">Show on</h3>
      <div className="ds-row">
        <span className="ds-label">All intervals</span>
        {/* Off keeps the chart's own unit only, so the drawing never vanishes from the chart being looked at. */}
        <button type="button" role="switch" className="object-switch" aria-label="All intervals" aria-checked={state.all} disabled={state.all && kind === null} onClick={() => preset(state.all ? 'only' : 'all')}>
          <span />
        </button>
      </div>
      <div className="object-chips">
        {state.chips.map((c) => (
          <button key={c.kind} type="button" className={`chip${c.on ? ' active' : ''}`} aria-pressed={c.on} onClick={() => write({ [c.key]: !c.on })}>
            {c.label}
          </button>
        ))}
      </div>
      <div className="object-presets">
        {state.presets.map((p) => (
          <button key={p.id} type="button" className="ghost" aria-pressed={p.pressed} disabled={p.disabled} onClick={() => preset(p.id)}>
            {p.label}
          </button>
        ))}
      </div>
    </div>
  );
}

/** One drawing's properties: each committed edit is one undo step on the chart. */
export function ObjectProperties({ drawing, actions, onBack, onCloseDrawer }: { drawing: Drawing; actions: DrawingActions; onBack(): void; onCloseDrawer?: () => void }) {
  const userDefault = useStore((s) => s.drawingDefaults[drawing.tool]);
  const tool = getTool(drawing.tool)!;
  const values = resolveStyle(tool.settings ?? [], drawing.style, userDefault).values;
  const { stroke, rest } = groupStyleFields(tool.settings);
  const write: Write = (partial) => actions.setStyleFields(drawing.id, partial);
  const name = drawingLabel(drawing);
  const hidden = drawing.hidden === true;
  const rows = anchorRows(drawing.anchors, tool.paneAnchored === true, fmtPrice);

  return (
    <section className="sidebar-section object-props" style={{ borderBottom: 'none' }} aria-label="Properties">
      <div className="object-props-head">
        <button type="button" className="ghost icon" aria-label="Back to the list" title="Back" onClick={onBack}>
          <ArrowLeftIcon />
        </button>
        <span className="object-props-title">
          <span className="object-props-name">{name}</span>
          <span className="object-feed">{tool.label}</span>
        </span>
        <button type="button" className="ghost icon" aria-label={`${hidden ? 'Show' : 'Hide'} ${name}`} title={hidden ? 'Show' : 'Hide'} onClick={() => actions.toggleHidden(drawing.id)}>
          {hidden ? <EyeOffIcon /> : <EyeIcon />}
        </button>
        <button type="button" className="ghost icon" aria-label={`Delete ${name}`} title="Delete" onClick={() => actions.remove([drawing.id])}>
          <TrashIcon />
        </button>
        <button type="button" className="ghost icon" aria-label={`Locate ${name}`} title="Locate" disabled={tool.paneAnchored} onClick={() => actions.locate(drawing.id)}>
          <LocateIcon />
        </button>
      </div>
      {stroke && <Stroke stroke={stroke} values={values} write={write} />}
      {rest.length > 0 && (
        <div className="object-props-section" role="group" aria-label="Style">
          <h3 className="object-group">{stroke ? 'More style' : 'Style'}</h3>
          {rest.map((f) => (
            <FieldRow
              key={f.key}
              field={f}
              commit="change"
              value={f.kind === 'levels' ? (validateValue(f, values[f.key]) ?? cleanLevels(f.default)) : values[f.key]}
              onChange={(v) => write({ [f.key]: v })}
            />
          ))}
        </div>
      )}
      <div className="object-props-section" role="group" aria-label="Position">
        <h3 className="object-group">Position</h3>
        <div className="object-feed">{anchorCountText(drawing.anchors.length)}</div>
        {rows.map((r) => (
          <div className="ds-row" key={r.label}>
            <span className="ds-label">{r.label}</span>
            <span className="object-point">{r.value}</span>
          </div>
        ))}
      </div>
      <ShowOn values={values} write={write} />
    </section>
  );
}
