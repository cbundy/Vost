import { useState } from 'react';
import { INDICATOR_META, type IndicatorSpec } from '../lib/indicatorCompute';
import { TIMEFRAME_KINDS, type TimeframeKind } from '../lib/drawingStyle';
import {
  applyTemplate,
  indicatorShortName,
  indicatorTemplateKey,
  matchesTemplate,
  resetIndicator,
  templateOf,
  type IndicatorTemplate,
} from '../lib/indicatorSettings';
import { declaresTimeframe } from '../lib/pine/declaredTimeframe';
import { pineIndicatorName } from '../lib/pine/title';
import { paramHelpId } from '../lib/settingHelp';
import { useStore } from '../state/store';
import { useChart } from '../state/chartContext';
import type { PineRunState } from '../state/chart';
import { SettingHelpButton } from './HelpPopover';
import { PanelRightIcon, SearchIcon } from './Icons';
import { IndicatorStyleTab } from './IndicatorStyleTab';
import { IndicatorTemplateMenu } from './IndicatorTemplateMenu';
import { Modal } from './Modal';
import { NumField } from './NumField';
import { ParamSelect } from './ParamSelect';
import { PineCalculationSection, PineInputList } from './PineInputControl';

type Tab = 'source' | 'style' | 'visibility';
const TAB_LABEL: Record<Tab, string> = { source: 'Source', style: 'Style', visibility: 'Visibility' };
const TABS: Tab[] = ['source', 'style', 'visibility'];
const KIND_LABEL: Record<TimeframeKind, string> = { seconds: 'Seconds', minutes: 'Minutes', hours: 'Hours', days: 'Days', weeks: 'Weeks', months: 'Months' };
const NO_TEMPLATES: readonly IndicatorTemplate[] = [];
const NO_MATCH = <p className="muted-2 ds-hint">No settings on this tab match the search.</p>;
/** Whether a row with this label passes the settings search. */
type Match = (label: string) => boolean;

/**
 * The settings of one indicator or Pine script. Every edit shows on the chart at once and closing keeps it. Popped out,
 * the dialog floats over the chart, which stays usable.
 */
export function IndicatorSettingsDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const spec = useChart((s) => s.indicators.find((i) => i.id === id));
  const run = useChart((s) => s.pineRuns[id]);
  const updateIndicator = useChart((s) => s.updateIndicator);
  const restoreIndicator = useChart((s) => s.restoreIndicator);
  const pineName = spec ? pineIndicatorName(spec.source ?? '', run?.result?.declaration.title) : '';
  const key = spec ? indicatorTemplateKey(spec.kind, pineName) : '';
  const saved = useStore((s) => (spec ? (s.indicatorDefaults[spec.kind] ?? null) : null));
  const templates = useStore((s) => s.indicatorTemplates[key] ?? NO_TEMPLATES);
  const setIndicatorDefault = useStore((s) => s.setIndicatorDefault);
  const saveTemplate = useStore((s) => s.saveIndicatorTemplate);
  const deleteTemplate = useStore((s) => s.deleteIndicatorTemplate);
  const [tab, setTab] = useState<Tab>('source');
  const [floating, setFloating] = useState(false);
  /** The search text, or null while the field is closed. */
  const [search, setSearch] = useState<string | null>(null);
  // The last template applied or saved here: it names the row when several hold the same settings.
  const [picked, setPicked] = useState<string | null>(null);
  // Remounts the number fields after Reset or a template so they show the new values.
  const [epoch, setEpoch] = useState(0);
  if (!spec) return null;

  const query = (search ?? '').trim().toLowerCase();
  const match: Match = (label) => label.toLowerCase().includes(query);
  const applied = [...templates].sort((a, b) => Number(b.name === picked) - Number(a.name === picked)).find((t) => matchesTemplate(spec, t));
  const replace = (next: IndicatorSpec) => {
    restoreIndicator(id, next);
    setEpoch((e) => e + 1);
  };
  const closeSearch = () => setSearch(null);

  return (
    <Modal
      title={indicatorShortName(spec.kind, pineName)}
      onClose={onClose}
      width={420}
      className="ind-settings"
      floating={floating}
      headActions={
        <>
          <button type="button" className="ghost icon" aria-label="Search settings" title="Search settings" aria-pressed={search !== null} onClick={() => setSearch((q) => (q === null ? '' : null))}>
            <SearchIcon />
          </button>
          <button
            type="button"
            className="ghost icon"
            aria-label={floating ? 'Dock dialog' : 'Pop out'}
            title={floating ? 'Back to a dialog' : 'Pop out: keep using the chart'}
            aria-pressed={floating}
            onClick={() => setFloating((f) => !f)}
          >
            <PanelRightIcon />
          </button>
        </>
      }
    >
      {search !== null && (
        <input
          type="text"
          className="ind-search"
          autoFocus
          value={search}
          placeholder="Search settings"
          aria-label="Search settings"
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Escape') return;
            e.stopPropagation(); // Escape closes the search alone
            closeSearch();
          }}
        />
      )}
      <IndicatorTemplateMenu
        templates={templates}
        applied={applied?.name ?? null}
        onApply={(t) => {
          setPicked(t.name);
          replace(applyTemplate(spec, t));
        }}
        onSave={(name) => {
          setPicked(name);
          saveTemplate(key, templateOf(spec, name));
        }}
        onDelete={(name) => deleteTemplate(key, name)}
        {...(spec.kind !== 'pine' && {
          onUseForNew: () => setIndicatorDefault(spec.kind, { params: spec.params, hideOn: spec.hideOn ?? [], ...(spec.style && { style: spec.style }) }),
        })}
        onReset={() => replace(resetIndicator(spec, saved))}
      />
      <div className="ds-tabs" role="tablist" aria-label="Settings sections">
        {TABS.map((t) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} className={`ds-tab${tab === t ? ' active' : ''}`} onClick={() => setTab(t)}>
            {TAB_LABEL[t]}
          </button>
        ))}
      </div>
      <div className="ds-panel" role="tabpanel" aria-label={TAB_LABEL[tab]} key={`${tab}-${epoch}`}>
        {tab === 'source' && spec.kind !== 'pine' && <BuiltinSource spec={spec} match={match} onParam={(k, n) => updateIndicator(id, { params: { [k]: n } })} />}
        {tab === 'source' && spec.kind === 'pine' && <PineSource id={id} spec={spec} run={run} match={match} />}
        {tab === 'style' && <IndicatorStyleTab spec={spec} run={run} match={match} onStyle={(style) => updateIndicator(id, { style })} />}
        {tab === 'visibility' && <Visibility spec={spec} match={match} onHideOn={(hideOn) => updateIndicator(id, { hideOn })} />}
      </div>
    </Modal>
  );
}

function BuiltinSource({ spec, match, onParam }: { spec: IndicatorSpec; match: Match; onParam: (key: string, n: number) => void }) {
  const params = INDICATOR_META[spec.kind].params;
  if (params.length === 0) return <p className="muted-2 ds-hint">This indicator has no inputs.</p>;
  const shown = params.filter((p) => match(p.label));
  if (shown.length === 0) return NO_MATCH;
  return (
    <>
      <h3 className="ds-section">Inputs</h3>
      {shown.map((p) => {
        const help = paramHelpId(spec.kind, p.key);
        return (
          <div className="ds-row" key={p.key}>
            <span className="ds-label">
              {p.label}
              {help && <SettingHelpButton id={help} />}
            </span>
            <span className="ds-control">
              {p.choices ? (
                <ParamSelect param={p} value={spec.params[p.key]} onChange={(n) => onParam(p.key, n)} />
              ) : (
                <NumField
                  label={p.label}
                  value={spec.params[p.key] ?? p.default}
                  min={p.min}
                  max={p.max}
                  step={p.step ?? (p.type === 'int' ? 1 : 0.1)}
                  onCommit={(n) => onParam(p.key, n)}
                />
              )}
            </span>
          </div>
        );
      })}
    </>
  );
}

function PineSource({ id, spec, run, match }: { id: string; spec: IndicatorSpec; run: PineRunState | undefined; match: Match }) {
  const updateIndicator = useChart((s) => s.updateIndicator);
  const result = run?.result;
  if (!result) return <p className="muted-2 ds-hint">The inputs appear after the script runs.</p>;
  const calculation = declaresTimeframe(spec.source ?? '');
  if (result.inputs.length === 0 && !calculation) return <p className="muted-2 ds-hint">This script has no inputs.</p>;
  const inputs = result.inputs.filter((i) => match(i.name));
  const showTimeframe = calculation && match('Timeframe');
  const showGaps = calculation && match('Wait for timeframe closes');
  if (inputs.length === 0 && !showTimeframe && !showGaps) return NO_MATCH;
  return (
    <>
      {inputs.length > 0 && (
        <>
          <h3 className="ds-section">Inputs</h3>
          <PineInputList inputs={inputs} valueOf={(inp) => spec.inputs?.[inp.name] ?? inp.defval} onChange={(inp, v) => updateIndicator(id, { inputs: { [inp.name]: v } })} />
        </>
      )}
      {(showTimeframe || showGaps) && (
        <PineCalculationSection
          timeframe={spec.calculation?.timeframe ?? result.calculation?.timeframe ?? ''}
          gaps={spec.calculation?.gaps ?? result.calculation?.gaps ?? true}
          onTimeframe={(timeframe) => updateIndicator(id, { calculation: { timeframe } })}
          onGaps={(gaps) => updateIndicator(id, { calculation: { gaps } })}
          show={{ timeframe: showTimeframe, gaps: showGaps }}
          help
        />
      )}
    </>
  );
}

function Visibility({ spec, match, onHideOn }: { spec: IndicatorSpec; match: Match; onHideOn: (hideOn: TimeframeKind[]) => void }) {
  const hidden = new Set(spec.hideOn ?? []);
  const setHidden = (k: TimeframeKind, hide: boolean) => {
    const next = new Set(hidden);
    if (hide) next.add(k);
    else next.delete(k);
    onHideOn(TIMEFRAME_KINDS.filter((x) => next.has(x)));
  };
  const kinds = TIMEFRAME_KINDS.filter((k) => match(KIND_LABEL[k]));
  if (kinds.length === 0) return NO_MATCH;
  return (
    <>
      <h3 className="ds-section">Show on these timeframes</h3>
      {kinds.map((k) => (
        <div className="ds-row" key={k}>
          <span className="ds-label">
            {KIND_LABEL[k]}
            <SettingHelpButton id={`visibility.${k}`} />
          </span>
          <input type="checkbox" checked={!hidden.has(k)} aria-label={KIND_LABEL[k]} onChange={(e) => setHidden(k, !e.target.checked)} />
        </div>
      ))}
    </>
  );
}
