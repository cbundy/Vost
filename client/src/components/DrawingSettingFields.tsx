/**
 * The controls of one drawing setting, shared by the settings dialog and the Objects panel. The dialog previews every
 * keystroke and drag (`commit="input"`); the panel writes an undo step per finished edit (`commit="change"`: a picker
 * closed, a slider released, a typed value confirmed with Enter or left).
 */
import { useEffect, useRef, useState, type InputHTMLAttributes, type ReactNode } from 'react';
import { LINE_STYLES, MAX_LEVELS, addLevel, colorHex, removeLevel, setLevelValue, type FibLevel, type SettingField } from '../lib/drawingStyle';
import { NumField } from './NumField';

export type CommitMode = 'input' | 'change';

/** An input that holds what is being edited and passes it on only on the browser's `change` event. */
export function CommitInput({ value, onCommit, onDraft, ...props }: Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> & { value: string; onCommit(raw: string): void; onDraft?(raw: string): void }) {
  const ref = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState(value);
  const commit = useRef(onCommit);
  commit.current = onCommit;
  useEffect(() => setDraft(value), [value]);
  useEffect(() => {
    const el = ref.current!;
    // React's onChange is the `input` event; the native `change` is the end of an edit.
    const done = () => commit.current(el.value);
    el.addEventListener('change', done);
    return () => el.removeEventListener('change', done);
  }, []);
  return (
    <input
      {...props}
      ref={ref}
      value={draft}
      onChange={(e) => {
        setDraft(e.target.value);
        onDraft?.(e.target.value);
      }}
    />
  );
}

/** A number written when the edit ends; one out of range or not a number stays in the field, flagged, and is not written. */
export function CommitNumber({ label, value, min, max, step, onCommit }: { label: string; value: number; min?: number; max?: number; step?: number; onCommit(n: number): void }) {
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setError(null), [value]);
  return (
    <span className="ds-num">
      <CommitInput
        type="number"
        value={String(value)}
        min={min}
        max={max}
        step={step ?? 'any'}
        aria-label={label}
        aria-invalid={error != null}
        onDraft={() => setError(null)}
        onCommit={(raw) => {
          const n = raw.trim() === '' ? NaN : Number(raw);
          if (!Number.isFinite(n)) return setError('Enter a finite number.');
          if ((min !== undefined && n < min) || (max !== undefined && n > max)) return setError(`Enter a number from ${min ?? '-∞'} to ${max ?? '∞'}.`);
          if (n !== value) onCommit(n);
        }}
      />
      {error && (
        <span className="ds-error" role="alert">
          {error}
        </span>
      )}
    </span>
  );
}

function ColorInput({ label, value, commit, onChange }: { label: string; value: string; commit: CommitMode; onChange(v: string): void }) {
  return commit === 'input' ? (
    <input type="color" value={value} aria-label={label} onChange={(e) => onChange(e.target.value)} />
  ) : (
    <CommitInput type="color" value={value} aria-label={label} onCommit={onChange} />
  );
}

function NumberInput({ commit, ...props }: { commit: CommitMode; label: string; value: number; min?: number; max?: number; step?: number; onCommit(n: number): void }) {
  return commit === 'input' ? <NumField {...props} /> : <CommitNumber {...props} />;
}

function OpacityInput({ field, value, commit, onChange }: { field: SettingField; value: number; commit: CommitMode; onChange(v: number): void }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const range = { type: 'range', min: field.min ?? 0, max: field.max ?? 1, step: field.step ?? 0.05, 'aria-label': field.label } as const;
  return (
    <>
      {commit === 'input' ? (
        <input {...range} value={value} onChange={(e) => onChange(Number(e.target.value))} />
      ) : (
        <CommitInput {...range} value={String(value)} onDraft={(v) => setDraft(Number(v))} onCommit={(v) => onChange(Number(v))} />
      )}
      <span className="ds-readout">{Math.round((commit === 'input' ? value : draft) * 100)}%</span>
    </>
  );
}

function LevelsEditor({ levels, commit, onChange }: { levels: FibLevel[]; commit: CommitMode; onChange(l: FibLevel[]): void }) {
  const [adding, setAdding] = useState('');
  const [error, setError] = useState<string | null>(null);
  const add = () => {
    const n = adding.trim() === '' ? NaN : Number(adding);
    const next = addLevel(levels, n);
    if (!next) {
      setError(!Number.isFinite(n) ? 'Enter a finite number.' : levels.length >= MAX_LEVELS ? `At most ${MAX_LEVELS} levels.` : levels.some((l) => l.value === n) ? 'That level exists.' : 'Level out of range.');
      return;
    }
    setError(null);
    setAdding('');
    onChange(next);
  };
  return (
    <div className="ds-levels">
      {levels.map((l, i) => (
        <div className="ds-level" key={i}>
          <input type="checkbox" checked={l.on} aria-label={`Level ${l.value} on`} onChange={(e) => onChange(levels.map((x, j) => (j === i ? { ...x, on: e.target.checked } : x)))} />
          <NumberInput commit={commit} label={`Level ${i + 1} value`} value={l.value} step={0.001} onCommit={(n) => { const next = setLevelValue(levels, i, n); if (next) onChange(next); }} />
          <ColorInput commit={commit} label={`Level ${l.value} colour`} value={colorHex(l.color) ?? '#3b82f6'} onChange={(color) => onChange(levels.map((x, j) => (j === i ? { ...x, color } : x)))} />
          <button type="button" className="ghost icon" aria-label={`Remove level ${l.value}`} title="Remove level" onClick={() => onChange(removeLevel(levels, i))}>
            ✕
          </button>
        </div>
      ))}
      <div className="ds-level">
        <input type="number" step="any" value={adding} placeholder="New level" aria-label="New level value" onChange={(e) => setAdding(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), add())} />
        <button type="button" onClick={add}>
          Add level
        </button>
        {error && (
          <span className="ds-error" role="alert">
            {error}
          </span>
        )}
      </div>
    </div>
  );
}

export function FieldRow({ field, value, onChange, commit = 'input' }: { field: SettingField; value: unknown; onChange(v: unknown): void; commit?: CommitMode }): ReactNode {
  let control: ReactNode;
  switch (field.kind) {
    case 'color':
      control = <ColorInput commit={commit} label={field.label} value={colorHex(value) ?? '#3b82f6'} onChange={onChange} />;
      break;
    case 'opacity':
      control = <OpacityInput field={field} value={value as number} commit={commit} onChange={onChange} />;
      break;
    case 'width':
    case 'number':
      control = <NumberInput commit={commit} label={field.label} value={value as number} min={field.min} max={field.max} step={field.step} onCommit={onChange} />;
      break;
    case 'lineStyle':
      control = (
        <select value={value as string} aria-label={field.label} onChange={(e) => onChange(e.target.value)}>
          {LINE_STYLES.map((s) => (
            <option key={s} value={s}>
              {s[0].toUpperCase() + s.slice(1)}
            </option>
          ))}
        </select>
      );
      break;
    case 'choice':
      control = (
        <select value={value as string} aria-label={field.label} onChange={(e) => onChange(e.target.value)}>
          {(field.options ?? []).map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      );
      break;
    case 'boolean':
      control = <input type="checkbox" checked={value === true} aria-label={field.label} onChange={(e) => onChange(e.target.checked)} />;
      break;
    case 'levels':
      return (
        <div className="ds-row ds-wide" key={field.key}>
          <div className="ds-label">{field.label}</div>
          <LevelsEditor levels={value as FibLevel[]} commit={commit} onChange={onChange} />
        </div>
      );
  }
  return (
    <div className="ds-row" key={field.key}>
      <span className="ds-label">{field.label}</span>
      <span className="ds-control">{control}</span>
    </div>
  );
}
