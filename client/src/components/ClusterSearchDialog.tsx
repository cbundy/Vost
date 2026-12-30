import { useEffect, useRef, useState } from 'react';
import {
  canScan,
  CLUSTER_SIDES,
  CLUSTER_TYPES,
  describeQuery,
  detectionOf,
  extendBlocked,
  extendResult,
  extensionTimes,
  fmtHitTime,
  isDefaultQuery,
  largeDeltaDefault,
  MAX_HITS,
  newGroup,
  newRule,
  runScan,
  singleRuleQuery,
  timesWithin,
  type ClusterGroup,
  type ClusterImbalanceRules,
  type ClusterMode,
  type ClusterQuery,
  type ClusterRange,
  type ClusterRule,
  type ScanResult,
} from '../lib/clusterSearch';
import { copyQuery, deletePreset, loadPresets, renamePreset, savePreset, savePresets, type ClusterPreset } from '../lib/clusterSearchPresets';
import { isImbalanceRatio, MAX_IMBALANCE_RATIO, MAX_STACKED_MIN, type FootprintUnit } from '../lib/footprintSettings';
import { belowHistoryCap } from '../lib/historyPaging';
import { browserTimeZone } from '../lib/time';
import { useChart, useChartStore } from '../state/chartContext';
import { useStore } from '../state/store';
import type { Footprinting } from './chart/useFootprint';
import { Modal } from './Modal';
import { NumField } from './NumField';
import { OptionListbox } from './OptionListbox';

/** The chart bars one extension loads. */
const EXTEND_BARS = 500;
/** How often an extension looks whether the trade history has arrived. */
const HISTORY_POLL_MS = 100;

const RANGES = [
  { value: 'visible', label: 'Visible range', note: 'Visible range scans only the bars on screen.' },
  { value: 'loaded', label: 'Loaded range', note: 'Loaded range scans every bar this chart has downloaded, including history scrolled off screen. Extend scan pulls in more.' },
] as const;
const RULE_MODES = [
  { value: 'and', label: 'All rules (AND)' },
  { value: 'or', label: 'Any rule (OR)' },
] as const;
const GROUP_MODES = [
  { value: 'and', label: 'All groups (AND)' },
  { value: 'or', label: 'Any group (OR)' },
] as const;

/** The results and what they were found with, which an extension goes on with. */
interface Results extends ScanResult {
  query: ClusterQuery;
  rowSize: number;
  unit: FootprintUnit;
  detection: ClusterImbalanceRules;
  /** The oldest bar scanned, and whether it was only partly filled then. */
  oldest: number | null;
  partly: boolean;
}

function Segments<T extends string>({ label, options, value, onChange }: { label: string; options: ReadonlyArray<{ value: T; label: string }>; value: T; onChange(value: T): void }) {
  return (
    <span className="cs-segments" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" className="cs-segment" aria-checked={value === o.value} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </span>
  );
}

function Field({ label, value, min, max, step, refusal, accepts, onCommit }: { label: string; value: number; min?: number; max?: number; step?: number; refusal: string; accepts(n: number): boolean; onCommit(n: number): void }) {
  return (
    <span className="cs-field">
      <span aria-hidden="true">{label}</span>
      <NumField
        label={label}
        value={value}
        min={min}
        max={max}
        step={step}
        refusal={refusal}
        onCommit={(n) => {
          if (!accepts(n)) return false;
          onCommit(n);
        }}
      />
    </span>
  );
}

function RuleRow({ rule, onChange, onRemove }: { rule: ClusterRule; onChange(patch: Partial<ClusterRule>): void; onRemove(): void }) {
  const ratio = (
    <Field label="Ratio" value={rule.ratio} refusal={`Enter a number above 1, up to ${MAX_IMBALANCE_RATIO}.`} accepts={isImbalanceRatio} onCommit={(n) => onChange({ ratio: n })} />
  );
  return (
    <div className="cs-rule" role="group" aria-label="Condition">
      <OptionListbox label="Condition type" options={CLUSTER_TYPES} value={rule.type} onChange={(type) => onChange({ type })} />
      <OptionListbox label="Side" options={CLUSTER_SIDES} value={rule.side} onChange={(side) => onChange({ side })} />
      {rule.type === 'volume' && <Field key="volume" label="Min volume" value={rule.minVolume} min={0} refusal="Enter a number of 0 or more." accepts={(n) => n >= 0} onCommit={(minVolume) => onChange({ minVolume })} />}
      {rule.type === 'delta' && <Field key="delta" label="Min delta" value={rule.minDelta} refusal="Enter a number above 0." accepts={(n) => n > 0} onCommit={(minDelta) => onChange({ minDelta })} />}
      {rule.type === 'stacked' && (
        <Field key="stack" label="Min stack" value={rule.minStack} min={1} max={MAX_STACKED_MIN} step={1} refusal="Enter a whole number." accepts={Number.isInteger} onCommit={(minStack) => onChange({ minStack })} />
      )}
      {(rule.type === 'imbalance' || rule.type === 'stacked') && ratio}
      <button type="button" className="ghost icon cs-remove" aria-label="Remove condition" title="Remove condition" onClick={onRemove}>
        ✕
      </button>
    </div>
  );
}

function Conditions({ query, onChange }: { query: ClusterQuery; onChange(query: ClusterQuery): void }) {
  const { groups, mode } = query;
  const setGroups = (next: ClusterGroup[]) => onChange({ ...query, groups: next });
  const setGroup = (id: string, patch: Partial<ClusterGroup>) => setGroups(groups.map((g) => (g.id === id ? { ...g, ...patch } : g)));
  const addRule = (group: ClusterGroup) => setGroup(group.id, { rules: [...group.rules, newRule()] });
  /** A group of its own box, with its toggle: there are others, or it has rules to choose between. */
  const boxed = groups.length > 1 || (groups[0]?.rules.length ?? 0) > 1;
  return (
    <section>
      <div className="cs-head">
        <h3>Conditions</h3>
        {groups.length > 1 && <Segments label="Between groups" options={GROUP_MODES} value={mode} onChange={(next: ClusterMode) => onChange({ ...query, mode: next })} />}
      </div>
      {groups.map((group, i) => (
        <div key={group.id}>
          {i > 0 && <div className="cs-between">{mode.toUpperCase()}</div>}
          <div className={boxed ? 'cs-group' : undefined} role="group" aria-label={`Group ${i + 1}`}>
            {boxed && (
              <div className="cs-group-head">
                <Segments label={`Within group ${i + 1}`} options={RULE_MODES} value={group.mode} onChange={(next: ClusterMode) => setGroup(group.id, { mode: next })} />
                <button type="button" className="cs-push" onClick={() => addRule(group)}>
                  + Condition
                </button>
                <button type="button" className="ghost icon" aria-label="Remove group" title="Remove group" onClick={() => setGroups(groups.filter((g) => g.id !== group.id))}>
                  ✕
                </button>
              </div>
            )}
            {group.rules.map((rule) => (
              <RuleRow
                key={rule.id}
                rule={rule}
                onChange={(patch) => setGroup(group.id, { rules: group.rules.map((r) => (r.id === rule.id ? { ...r, ...patch } : r)) })}
                onRemove={() => {
                  const rules = group.rules.filter((r) => r.id !== rule.id);
                  setGroups(rules.length === 0 ? groups.filter((g) => g.id !== group.id) : groups.map((g) => (g.id === group.id ? { ...g, rules } : g)));
                }}
              />
            ))}
          </div>
        </div>
      ))}
      <div className="cs-add">
        {!boxed && (
          <button type="button" onClick={() => (groups[0] ? addRule(groups[0]) : setGroups([newGroup()]))}>
            + Condition
          </button>
        )}
        <button type="button" onClick={() => setGroups([...groups, newGroup()])}>
          + OR group
        </button>
      </div>
    </section>
  );
}

function Presets({ query, range, onLoad }: { query: ClusterQuery; range: ClusterRange; onLoad(preset: ClusterPreset | null): void }) {
  const [presets, setPresets] = useState(loadPresets);
  const [picked, setPicked] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const keep = (next: ClusterPreset[], pick: string) => {
    const saved = savePresets(next);
    setError(saved.ok ? null : (saved.error ?? 'The presets could not be saved.'));
    setPresets(next);
    setPicked(pick);
    setName(pick);
  };
  const typed = name.trim();
  return (
    <div className="cs-presets" role="group" aria-label="Presets">
      <OptionListbox
        label="Preset"
        options={[{ value: '', label: 'New search' }, ...presets.map((p) => ({ value: p.name, label: p.name }))]}
        value={picked}
        onChange={(value) => {
          setPicked(value);
          setName(value);
          setError(null);
          onLoad(presets.find((p) => p.name === value) ?? null);
        }}
      />
      <input type="text" aria-label="Preset name" placeholder="Preset name" value={name} onChange={(e) => setName(e.target.value)} />
      <button
        type="button"
        disabled={!typed || !canScan(query)}
        onClick={() => {
          const next = savePreset(presets, name, query, range);
          // The name as it was kept: trimmed, and cut when too long.
          keep(next, next.find((p) => typed.startsWith(p.name))?.name ?? '');
        }}
      >
        Save
      </button>
      <button
        type="button"
        disabled={!picked || !typed || typed === picked}
        onClick={() => {
          const next = renamePreset(presets, picked, name);
          if (next === presets) return setError(`A preset named "${typed}" already exists.`);
          keep(next, next[presets.findIndex((p) => p.name === picked)].name);
        }}
      >
        Rename
      </button>
      <button type="button" disabled={!picked} onClick={() => keep(deletePreset(presets, picked), '')}>
        Delete
      </button>
      {error && (
        <span className="ds-error" role="alert">
          {error}
        </span>
      )}
    </div>
  );
}

/**
 * Searches the footprint for cells that meet the user's conditions, lists them, rings them on the chart and, on request,
 * reaches further back. Another market or timeframe, and closing, end the scan and clear what was found.
 */
export function ClusterSearchDialog({
  footprint,
  visibleRange,
  reveal,
  formatPrice,
  onClose,
}: {
  footprint: Pick<Footprinting, 'scanSource' | 'reachHistory' | 'setHits'>;
  visibleRange(): { from: number; to: number } | null;
  reveal(time: number): void;
  formatPrice(price: number): string;
  onClose(): void;
}) {
  const store = useChartStore();
  const market = useChart((s) => `${s.providerId}|${s.symbol}|${s.timeframe}|${s.activeDatasetId}`);
  const fixed = useChart((s) => s.activeDatasetId != null || s.chartRange != null || s.replay != null);
  const historyStart = useChart((s) => s.historyStart);
  const barCount = useChart((s) => s.candles.length);
  const oldestCandle = useChart((s) => s.candles[0]?.time ?? null);
  const timeZone = useStore((s) => s.timeZone) ?? browserTimeZone();

  const [query, setQuery] = useState<ClusterQuery>(() => singleRuleQuery());
  const [range, setRange] = useState<ClusterRange>('loaded');
  const [presetsOpen, setPresetsOpen] = useState(false);
  const [results, setResults] = useState<Results | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const running = useRef<AbortController | null>(null);

  const { setHits } = footprint;
  const hits = results?.hits ?? null;
  useEffect(() => setHits(hits), [setHits, hits]);
  const cancel = () => {
    running.current?.abort();
    running.current = null;
    setBusy(false);
  };
  useEffect(() => {
    return () => {
      running.current?.abort();
      running.current = null;
      setBusy(false);
      setResults(null);
      setProblem(null);
      setHits(null);
    };
  }, [market, setHits]);

  /** Runs `work` as the one scan in progress, until it ends or is cancelled. */
  const scanning = async (work: (signal: AbortSignal) => Promise<void>) => {
    cancel();
    const abort = new AbortController();
    running.current = abort;
    setBusy(true);
    setProblem(null);
    try {
      await work(abort.signal);
    } finally {
      if (running.current === abort) {
        running.current = null;
        setBusy(false);
      }
    }
  };

  const scanTimes = async (times: number[], on: Pick<Results, 'query' | 'rowSize' | 'unit' | 'detection'>, signal: AbortSignal) => {
    const model = footprint.scanSource()?.model;
    if (!model) return null;
    const coveredFrom = footprint.scanSource()!.coveredFrom;
    const found = await runScan({ times, barAt: (time) => model.bar(time, on.rowSize, on.unit), ...on }, { signal });
    const oldest = times[0] ?? null;
    return found && { ...found, oldest, partly: oldest !== null && (coveredFrom === null || coveredFrom > oldest * 1000) };
  };

  const scan = () =>
    scanning(async (signal) => {
      const source = footprint.scanSource();
      if (!source || source.rowSize === null) return setProblem('No trades have arrived to scan yet.');
      const all = source.model.times();
      const times = range === 'visible' ? timesWithin(all, visibleRange()) : all;
      const on = { query: copyQuery(query), rowSize: source.rowSize, unit: source.settings.unit, detection: detectionOf(source.settings) };
      const found = await scanTimes(times, on, signal);
      if (found && !signal.aborted) setResults({ ...on, ...found });
    });

  const extend = (before: Results) =>
    scanning(async (signal) => {
      const loaded = await store.getState().loadOlder(EXTEND_BARS, { run: true });
      if (signal.aborted) return;
      if (loaded === 'error') return setProblem('Older bars could not be loaded.');
      const oldest = store.getState().candles[0]?.time;
      if (oldest === undefined) return;
      footprint.reachHistory(oldest);
      for (;;) {
        const history = footprint.scanSource()?.history;
        if (history && history.status !== 'loading') break;
        await new Promise((resolve) => setTimeout(resolve, HISTORY_POLL_MS));
        if (signal.aborted) return;
      }
      const source = footprint.scanSource()!;
      if (source.history?.status === 'partial') setProblem(source.history.reason);
      const times = extensionTimes(source.model.times(), before.oldest, before.partly);
      const found = await scanTimes(times, before, signal);
      if (!found || signal.aborted) return;
      const again = before.oldest !== null && times.includes(before.oldest) ? before.oldest : null;
      setResults({
        ...before,
        ...extendResult(before, found, again),
        ...(found.oldest !== null && { oldest: found.oldest, partly: found.partly }),
      });
    });

  const source = footprint.scanSource();
  const blocked = busy
    ? 'A scan is running.'
    : extendBlocked({
        fixed,
        historyStart,
        atCap: !belowHistoryCap(barCount),
        oldestCandle,
        footprintBars: source?.model.times().length ?? 0,
        history: source?.history ?? null,
      });
  const largeDelta = () => {
    const now = footprint.scanSource();
    if (!now || now.rowSize === null) return null;
    return largeDeltaDefault(now.model.times().map((t) => now.model.bar(t, now.rowSize!, now.settings.unit)!));
  };
  const tryOne: ReadonlyArray<readonly [string, () => void]> = [
    ['Stacked buy imbalances', () => setQuery(singleRuleQuery({ side: 'buy' }))],
    ['Stacked sell imbalances', () => setQuery(singleRuleQuery({ side: 'sell' }))],
    ['Unfinished auctions', () => setQuery(singleRuleQuery({ type: 'auction' }))],
    [
      'Large delta cells',
      () => {
        const minDelta = largeDelta();
        if (minDelta === null) return setProblem('No trades have arrived to size a large delta by.');
        setProblem(null);
        setQuery(singleRuleQuery({ type: 'delta', minDelta }));
      },
    ],
  ];

  return (
    <Modal title="Cluster search" onClose={onClose} width={760} className="ind-settings cs-dialog">
      {isDefaultQuery(query) && (
        <section>
          <h3>Try one</h3>
          <div className="cs-add">
            {tryOne.map(([label, apply]) => (
              <button key={label} type="button" onClick={apply}>
                {label}
              </button>
            ))}
          </div>
        </section>
      )}
      <Conditions query={query} onChange={setQuery} />
      <p className="cs-sentence">{describeQuery(query, range)}</p>
      <div className="cs-bar">
        <Segments<ClusterRange> label="Range" options={RANGES} value={range} onChange={setRange} />
        <span className="cs-push" />
        <button type="button" aria-expanded={presetsOpen} onClick={() => setPresetsOpen((o) => !o)}>
          Presets <span aria-hidden="true">{presetsOpen ? '▴' : '▾'}</span>
        </button>
        {busy && (
          <button type="button" onClick={cancel}>
            Cancel
          </button>
        )}
        <button type="button" className="primary" disabled={busy || !canScan(query)} onClick={() => void scan()}>
          {busy ? 'Scanning...' : 'Scan'}
        </button>
      </div>
      <p className="cs-note">{RANGES.find((r) => r.value === range)!.note}</p>
      {presetsOpen && (
        <Presets
          query={query}
          range={range}
          onLoad={(preset) => {
            setQuery(preset ? copyQuery(preset.query) : singleRuleQuery());
            setRange(preset?.range ?? 'loaded');
          }}
        />
      )}
      {problem && (
        <p className="cs-note" role="status">
          {problem}
        </p>
      )}
      {results && (
        <section aria-label="Results">
          <div className="cs-head">
            <h3>Results</h3>
            <span className="cs-note">Scanned {results.scanned === 1 ? '1 bar' : `${results.scanned} bars`}</span>
            <span className="cs-push" />
            <button type="button" disabled={blocked !== null} title={blocked ?? undefined} onClick={() => void extend(results)}>
              Extend scan ({EXTEND_BARS} bars)
            </button>
            <button
              type="button"
              onClick={() => {
                cancel();
                setResults(null);
                setProblem(null);
              }}
            >
              Clear
            </button>
          </div>
          {results.hits.length === 0 ? (
            <p className="cs-note">No cells matched in {results.scanned === 1 ? '1 bar' : `${results.scanned} bars`}.</p>
          ) : (
            <ul className="cs-results">
              {results.hits.map((hit) => (
                <li key={`${hit.time}:${hit.price}`}>
                  <button type="button" className="cs-hit" onClick={() => reveal(hit.time)}>
                    <span>{fmtHitTime(hit.time, timeZone)}</span>
                    <strong>{formatPrice(hit.price)}</strong>
                    <span className="cs-rule-name" title={hit.label}>
                      {hit.label}
                    </span>
                    <span aria-hidden="true">›</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {results.capped && <p className="cs-note">First {MAX_HITS} hits shown.</p>}
          {blocked && <p className="cs-note">{blocked}</p>}
        </section>
      )}
    </Modal>
  );
}
