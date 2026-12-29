import { useState, type FormEvent, type Ref } from 'react';
import { ALERT_CONDITIONS, MAX_NOTE, type LegacyAlertCondition } from '../../../../shared/alerts.ts';
import { createAlert } from '../../lib/alerts';
import { providers } from '../../lib/providers';
import { useAlerts } from '../../state/alerts';
import { errorText, legacyLabel } from './AlertRow';

const serverProviders = () => providers.filter((p) => !p.offline);

/** The create view's form. It starts on the chart's market; the panel gives it a new key when that changes. */
export function CreateAlertForm({
  chartProvider,
  chartSymbol,
  initialLevel,
  levelRef,
  onError,
}: {
  chartProvider: string;
  chartSymbol: string;
  initialLevel?: number;
  levelRef: Ref<HTMLInputElement>;
  onError: (text: string | null) => void;
}) {
  const upsert = useAlerts((s) => s.upsert);
  const showList = useAlerts((s) => s.showList);
  const [provider, setProvider] = useState(chartProvider);
  const [symbol, setSymbol] = useState(chartSymbol);
  const [condition, setCondition] = useState<LegacyAlertCondition>('crossing-up');
  const [level, setLevel] = useState(initialLevel != null ? String(initialLevel) : '');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = (ev: FormEvent): void => {
    ev.preventDefault();
    const n = Number(level);
    if (level.trim() === '' || !Number.isFinite(n)) return onError('Level must be a number');
    setBusy(true);
    onError(null);
    createAlert({ provider, symbol: symbol.trim(), condition, level: n, note })
      .then((a) => {
        upsert(a);
        showList('active');
      })
      .catch((err: unknown) => onError(errorText(err)))
      .finally(() => setBusy(false));
  };

  return (
    <form className="alerts-form" onSubmit={submit}>
      <select aria-label="Provider" value={provider} onChange={(e) => setProvider(e.target.value)}>
        {serverProviders().map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
      <input aria-label="Symbol" type="text" value={symbol} onChange={(e) => setSymbol(e.target.value)} />
      <select aria-label="Condition" value={condition} onChange={(e) => setCondition(e.target.value as LegacyAlertCondition)}>
        {ALERT_CONDITIONS.map((c) => (
          <option key={c} value={c}>
            {legacyLabel(c)}
          </option>
        ))}
      </select>
      <input ref={levelRef} aria-label="Level" type="number" step="any" placeholder="Level" value={level} onChange={(e) => setLevel(e.target.value)} />
      <input aria-label="Note" type="text" placeholder="Note (optional)" maxLength={MAX_NOTE} value={note} onChange={(e) => setNote(e.target.value)} />
      <button className="primary" type="submit" disabled={busy}>
        Add alert
      </button>
    </form>
  );
}
