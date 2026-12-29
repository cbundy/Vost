import { useState } from 'react';
import { ALERT_CONDITIONS, LEGACY_CONDITION_KIND, MAX_NOTE, isLevelCondition, type Alert, type AlertConditionKind, type LegacyAlertCondition } from '../../../../shared/alerts.ts';
import { STATUS_LABEL, alertTab, conditionLabel, deleteAlert, editAlert, fmtLevel, legacyConditionOf, rowSummary } from '../../lib/alerts';
import { fmtTime } from '../../lib/format';
import { useAlerts } from '../../state/alerts';

export const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err));

export const legacyLabel = (c: LegacyAlertCondition): string => conditionLabel(LEGACY_CONDITION_KIND[c]);

/** One alert of the panel's list, with pause or resume, edit and delete. */
export function AlertRow({ alert, timeZone, onError }: { alert: Alert; timeZone: string; onError: (text: string | null) => void }) {
  const [editing, setEditing] = useState(false);
  // The form edits the first condition, when that is a level one.
  const first = alert.conditions[0];
  const editable = isLevelCondition(first);
  const [condition, setCondition] = useState<LegacyAlertCondition | AlertConditionKind>(legacyConditionOf(first.kind) ?? first.kind);
  const [level, setLevel] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const upsert = useAlerts((s) => s.upsert);
  const remove = useAlerts((s) => s.remove);
  const when = (ms: number): string => fmtTime(ms / 1000, { timeZone });

  /** Opens the form on the alert as it is now, not as it was when the row appeared. */
  const edit = (): void => {
    setCondition(legacyConditionOf(first.kind) ?? first.kind);
    setLevel(isLevelCondition(first) ? String(first.level) : '');
    setNote(alert.note);
    setEditing(true);
  };
  /** Runs one call on the alert, with the row's buttons off and its failure shown by the panel. */
  const run = (call: Promise<void>): void => {
    setBusy(true);
    onError(null);
    call.catch((err: unknown) => onError(errorText(err))).finally(() => setBusy(false));
  };
  const save = (): void => {
    const n = Number(level);
    if (level.trim() === '' || !Number.isFinite(n)) return onError('Level must be a number');
    // "Greater than" and "less than" have no short name: leaving `condition` out keeps the kind.
    const legacy = ALERT_CONDITIONS.find((c) => c === condition);
    run(
      editAlert(alert.id, { ...(legacy && { condition: legacy }), level: n, note }).then((a) => {
        upsert(a);
        setEditing(false);
      }),
    );
  };
  const pause = (): void => run(editAlert(alert.id, { status: alert.status === 'paused' ? 'active' : 'paused' }).then(upsert));
  const del = (): void => run(deleteAlert(alert.id).then(() => remove(alert.id)));

  return (
    <li className={`alerts-item ${alert.status}`} data-testid="alert-row">
      <div className="alerts-item-head">
        <b>{alert.symbol}</b>
        <span className="muted-2">{alert.provider}</span>
        <span className="alerts-interval muted-2">{alert.interval}</span>
        <span className={`alerts-status ${alert.status}`}>{STATUS_LABEL[alert.status]}</span>
      </div>
      <div className="alerts-summary">{rowSummary(alert)}</div>
      {alert.note && <div className="alerts-note">{alert.note}</div>}
      <div className="alerts-meta muted-2">Created {when(alert.createdAt)}</div>
      {alertTab(alert) === 'history' && (
        <div className="alerts-meta">
          Fired {alert.fireCount} {alert.fireCount === 1 ? 'time' : 'times'}
          {alert.lastFiredAt != null && `, last ${when(alert.lastFiredAt)}`}
        </div>
      )}
      {alert.triggeredAt != null && (
        <div className="alerts-meta">
          Triggered {when(alert.triggeredAt)}
          {alert.triggerPrice != null ? ` at ${fmtLevel(alert.triggerPrice)}` : ''}
          {' - '}
          {alert.telegram === 'sent' && 'Telegram: sent'}
          {alert.telegram === 'failed' && `Telegram: failed${alert.telegramError ? ` (${alert.telegramError})` : ''}`}
          {(alert.telegram === 'off' || !alert.telegram) && 'Telegram: off'}
        </div>
      )}
      {alert.notify?.webhook && alert.webhook && (
        <div className="alerts-meta">{alert.webhook === 'sent' ? 'Webhook: sent' : `Webhook: failed${alert.webhookError ? ` (${alert.webhookError})` : ''}`}</div>
      )}
      {editing ? (
        <div className="alerts-edit">
          <select aria-label="Condition" value={condition} onChange={(e) => setCondition(e.target.value as LegacyAlertCondition)}>
            {!legacyConditionOf(first.kind) && <option value={first.kind}>{conditionLabel(first.kind)}</option>}
            {ALERT_CONDITIONS.map((c) => (
              <option key={c} value={c}>
                {legacyLabel(c)}
              </option>
            ))}
          </select>
          <input aria-label="Level" type="number" step="any" value={level} onChange={(e) => setLevel(e.target.value)} />
          <input aria-label="Note" type="text" value={note} maxLength={MAX_NOTE} onChange={(e) => setNote(e.target.value)} />
          <button className="primary" disabled={busy} onClick={save}>
            {alert.status === 'active' ? 'Save' : 'Save and re-arm'}
          </button>
          <button disabled={busy} onClick={() => setEditing(false)}>
            Cancel
          </button>
        </div>
      ) : (
        <div className="alerts-actions">
          {alertTab(alert) === 'active' && (
            <button disabled={busy} onClick={pause}>
              {alert.status === 'paused' ? 'Resume' : 'Pause'}
            </button>
          )}
          {editable && (
            <button disabled={busy} onClick={edit}>
              Edit
            </button>
          )}
          <button disabled={busy} onClick={del}>
            Delete
          </button>
        </div>
      )}
    </li>
  );
}
