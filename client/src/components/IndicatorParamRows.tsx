import { colorParamHex, paramValue, shownParams, type IndicatorParamSpec, type IndicatorSpec } from '../lib/indicatorCompute';
import { paramHelpId, sectionHelpId } from '../lib/settingHelp';
import { SettingHelpButton } from './HelpPopover';
import { NumField } from './NumField';
import { ParamListbox } from './ParamListbox';
import { ParamSelect } from './ParamSelect';

type OnParam = (key: string, value: number) => void;

/** The switch of a bool param or the swatch of a color one, the same in the dialog and the side panel. */
function ToggleOrColor({ param, value, onChange }: { param: IndicatorParamSpec; value: number; onChange: (value: number) => void }) {
  if (param.type === 'bool') {
    return <button type="button" role="switch" className="switch" aria-checked={value === 1} aria-label={param.label} onClick={() => onChange(value === 1 ? 0 : 1)} />;
  }
  return <input type="color" className="ind-swatch" aria-label={param.label} value={colorParamHex(value)} onChange={(e) => onChange(parseInt(e.target.value.slice(1), 16))} />;
}

/** The settings dialog's Source rows of a built-in indicator, under their sections; `match` is the settings search. */
export function IndicatorParamRows({ spec, match, onParam }: { spec: IndicatorSpec; match: (label: string) => boolean; onParam: OnParam }) {
  const rows = shownParams(spec.kind, spec.params).filter((p) => match(p.label));
  const sections = [...new Set(rows.map((p) => p.section ?? 'Inputs'))];
  return (
    <>
      {sections.map((section) => {
        const sectionHelp = sectionHelpId(spec.kind, section);
        return (
          <div key={section}>
            <h3 className="ds-section ind-param-section">
              {section}
              {sectionHelp && <SettingHelpButton id={sectionHelp} />}
            </h3>
            {rows
              .filter((p) => (p.section ?? 'Inputs') === section)
              .map((p) => {
                const help = paramHelpId(spec.kind, p.key);
                const value = paramValue(p, spec.params);
                return (
                  <div className="ds-row" key={p.key}>
                    <span className="ds-label">
                      {p.label}
                      {help && <SettingHelpButton id={help} />}
                    </span>
                    <span className="ds-control">
                      {p.type === 'bool' || p.type === 'color' ? (
                        <ToggleOrColor param={p} value={value} onChange={(n) => onParam(p.key, n)} />
                      ) : p.choices ? (
                        <ParamListbox param={p} value={value} onChange={(n) => onParam(p.key, n)} />
                      ) : (
                        <NumField label={p.label} value={value} min={p.min} max={p.max} step={p.step ?? (p.type === 'int' ? 1 : 0.1)} onCommit={(n) => onParam(p.key, n)} />
                      )}
                    </span>
                  </div>
                );
              })}
          </div>
        );
      })}
    </>
  );
}

/** The side panel row's inline params. */
export function IndicatorInlineParams({ spec, onParam }: { spec: IndicatorSpec; onParam: OnParam }) {
  return (
    <div className="indicator-params">
      {shownParams(spec.kind, spec.params).map((p) => {
        const value = paramValue(p, spec.params);
        const onChange = (n: number) => onParam(p.key, n);
        // A label around a switch would press it twice over: its name is on the control itself.
        const Field = p.type === 'bool' ? 'span' : 'label';
        return (
          <Field className="param-field" key={p.key}>
            {p.label}
            {p.type === 'bool' || p.type === 'color' ? (
              <ToggleOrColor param={p} value={value} onChange={onChange} />
            ) : p.choices ? (
              <ParamSelect param={p} value={value} onChange={onChange} />
            ) : (
              <input
                type="number"
                value={value}
                min={p.min}
                max={p.max}
                step={p.step ?? (p.type === 'int' ? 1 : 0.1)}
                onChange={(ev) => {
                  const v = Number(ev.target.value);
                  if (Number.isFinite(v)) onChange(v);
                }}
              />
            )}
          </Field>
        );
      })}
    </div>
  );
}
